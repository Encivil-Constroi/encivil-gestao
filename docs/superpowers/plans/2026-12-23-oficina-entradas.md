# Oficina — entradas/saídas, dias parados e custo na obra · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, pedido do utilizador: "aplique tudo hoje"). Steps use checkbox (`- [ ]`) syntax.

**Goal:** registar cada passagem pela oficina própria (entrada, motivo, obra de origem, saída), mostrar os dias parados e somar o custo da oficina ao custeio da obra.

**Architecture:** uma migration (`20261223090000_frota_oficina_entradas.sql`) com tabela + triggers + 4 RPCs e a redefinição de `_custos_consolidados_por_obra_impl`; serviços/hooks da Frota com recuo quando a RPC não existe; UI em `OficinaEVencer`, `CustosOficina`, `CustosViatura` e `CustosObraPage`.

**Tech Stack:** Postgres/Supabase (plpgsql, RLS), React + TS strict, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-12-23-oficina-entradas-design.md`

## Global Constraints
- Texto de UI e erros em pt-PT; datas pelo dia de Lisboa (`public._hoje_pt()` no SQL, `hojeLisboa` no front).
- Migration idempotente, `SET lock_timeout = '5s'`, GRANT/REVOKE explícitos, RLS, termina com `-- ROLLBACK`.
- Site antes da migration: RPC inexistente (`PGRST202`/`42883`) ou tabela inexistente ⇒ comportamento de hoje.
- Sem novas importações entre módulos de `features/` (custos lê só o campo novo da RPC que já usa).

## Review Focus
- Viatura que entra e sai no mesmo dia ⇒ 1 dia; entrada aberta conta até hoje; período corta as pontas.
- Devolução "para oficina" ⇒ entrada com obra da devolução e motivo por indicar (não "Outro").
- Duas entradas abertas para a mesma viatura nunca (índice único parcial; `ON CONFLICT DO NOTHING`).
- Manutenção de viatura livre sem entrada ⇒ não vai a obra nenhuma; viatura entregue à obra nesse dia ⇒ vai.
- `mecanico`/`leitura` não escrevem na tabela diretamente; `motorista` não lê.

---

### Task 1: Migration + teste de BD
**Files:** Create `supabase/migrations/20261223090000_frota_oficina_entradas.sql`, `supabase/tests/frota-oficina-entradas.test.mjs`

**Produces (SQL):**
- Tabela `frota_oficina_entradas(id, veiculo_id, entrada date, saida date, motivo text NULL CHECK IN ('AVARIA','REVISAO','ACIDENTE','OUTRO'), nota text ≤500, obra_id, devolucao_id, criado_por, criado_em, fechado_por, fechado_em)`; índice único `(veiculo_id) WHERE saida IS NULL`; `veiculo_manutencoes.entrada_id`.
- Trigger `AFTER UPDATE OF estado_operacional ON comb_veiculos` → abre/fecha; trigger `BEFORE INSERT ON veiculo_manutencoes` → liga `entrada_id`.
- `frota_entrar_oficina(p_veiculo_id uuid, p_motivo text, p_nota text) → jsonb` (entrada criada).
- `frota_atualizar_entrada_oficina(p_id uuid, p_motivo text, p_nota text) → jsonb`.
- `frota_oficina_em_curso() → TABLE(id, veiculo_id, entrada, motivo, nota, obra_nome, trabalhos int, dias int)`.
- `frota_paragens_oficina(p_desde date, p_ate date, p_veiculo_id uuid DEFAULT NULL) → jsonb {dias, entradas, por_viatura[{veiculo_id,nome,identificacao,entradas,dias}], por_motivo[{motivo,entradas,dias}]}`.
- `_frota_obra_imputada(p_veiculo_id uuid, p_data date, p_entrada_id uuid) → uuid`; `_custos_consolidados_por_obra_impl` devolve também `oficina` e soma-o ao `total`.

- [ ] Testes (falham antes): entrar com motivo; devolução para oficina abre com obra e motivo NULL; tirar fecha com hoje; não abre duas; manutenção liga à entrada; paragens (mesmo dia = 1, aberta até hoje, corte do período); motorista sem leitura, leitura sem escrita; custo da obra inclui oficina da viatura vinda da obra, exclui viatura livre; migração cria entrada para viatura já em oficina.
- [ ] `npm test -- supabase/tests/frota-oficina-entradas.test.mjs` → PASS; também `seguranca-guardas`, `frota*`, `custos*`.

### Task 2: Serviços, hooks e lib (Frota)
**Files:** `src/features/frota/db.ts`, `services/manutencaoService.ts`, `hooks/useManutencao.ts`, `lib/manutencao.ts`; testes em `src/__tests__/features/frota/`.
**Produces:** `MOTIVOS_OFICINA`, `rotuloMotivo(m: string|null)`, `textoDiasOficina(dias: number)`; `listarOficinaEmCurso(): Promise<EntradaOficina[]|null>`, `entrarOficina({veiculoId, motivo, nota})` (recua para `definir_estado_viatura`), `atualizarEntradaOficina({id, motivo, nota})`, `paragensOficina(desde, ate, veiculoId?) : Promise<ParagensOficina|null>`; hooks `useOficinaEmCurso`, `useEntrarOficina`, `useAtualizarEntradaOficina`, `useParagensOficina` (cacheKeys `frota-oficina-*`, invalidam `frota-*`); `folhasCustosOficina(c, periodo, paragens?)` com folha "Dias na oficina".
- [ ] Testes de serviço (recuo sem RPC) e lib → PASS.

### Task 3: UI Frota
**Files:** `components/manutencao/OficinaEVencer.tsx` (+ diálogo "Pôr em oficina" com motivo e nota), `CustosOficina.tsx` (dias parados + Excel), `CustosViatura.tsx` (dias na oficina 12 meses).
- [ ] "Na oficina": "há N dias", motivo (ou seletor "Motivo por indicar"), nota, "veio da obra X", "N trabalhos registados"; botões "Registar o que foi feito" e "Tirar da oficina".
- [ ] Testes de componente → PASS.

### Task 4: Custo da obra
**Files:** `src/features/custos/services/custosService.ts`, `components/CustosObraPage.tsx`, `components/DashboardRentabilidade.tsx`; teste em `src/__tests__/features/custos/`.
- [ ] `CustoConsolidado.oficina` (= `r.oficina ?? 0`); cartão "Oficina (viaturas)" sem orçamento; Excel e gráfico incluem-no.

### Task 5: Docs, verificação, commit
- [ ] `docs/18-frota.md`, plano da semana; `npm run typecheck`, `npm run lint`, `npm test`, `FUSO_TESTES=America/Sao_Paulo npm test`, `npm run build`; commit `feat(frota): …` e push (pedido do utilizador).
