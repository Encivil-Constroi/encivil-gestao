# 18 — Módulo Frota

> 2026-10-02. Um só item "Frota" no menu (`/frota`). Migration
> `20261002000000_frota_completa.sql`. Plano: `docs/plans/2026-10-02-frota-completa.md`.
> Viaturas **e máquinas** (horas em vez de km) no mesmo módulo.

## Separadores

| Separador | Para quê |
|---|---|
| **Visão geral** | Total · Livres · Em uso · Oficina (clicáveis), alertas, **custos da oficina**, "quem tem o quê", últimas entregas e manutenções |
| **Viaturas e máquinas** | Lista com matrícula, modelo, **estado**, **colaborador alocado**, obra, leitura e pastilhas de revisão/seguro/IPO; filtros Todos / Livres / Em uso / Oficina, Viaturas / Máquinas, obra e pesquisa |
| **Entregas** | Entregar e devolver viaturas; histórico com detalhe e comparação entrega × devolução |
| **Manutenção** | Em oficina e a vencer · Histórico rigoroso de toda a frota · Ficha de revisão (checklist) |
| **Configuração** | Ficha-modelo da revisão (itens e intervalos) e notificações (admin) |

## Estado de cada viatura

**Livre → Em uso** (entrega) **→ Livre** (devolução) e **Livre ↔ Oficina**. Uma viatura
em uso não vai para a oficina nem se arquiva; uma na oficina não se entrega; uma em uso
mostra quem a tem. O estado acompanha sozinho a atribuição do condutor.

## Entrega e devolução

Condutor (da base de colaboradores), obra (opcional, só obras em execução), data,
km ou horas (nunca abaixo do último registado), combustível (Reserva · ¼ · ½ · ¾ · Cheio),
AdBlue, óleo, líquido de refrigeração, pneus, limpeza, inventário de segurança
(colete, triângulo, documentos/seguro, macaco e chave de rodas), **mapa de danos** em 5
vistas (toque para marcar), observações. A devolução segue a mesma lógica, mostra a
entrega ao lado, separa os danos novos e permite enviar a viatura direto para a oficina.

## Registo e ficha da viatura

Marca, modelo, tipo, matrícula (única), km/horas atuais (estado à chegada), última
revisão (data e leitura), **seguro e IPO com data e foto** (consulta rápida, ecrã inteiro,
para mostrar à GNR). A ficha compara o estado à chegada com o atual e tem a **linha do
tempo desde o registo**: entregas, devoluções, manutenções (e correções), checklists e
abastecimentos, com quem fez cada um.

## Manutenção (gerida pelo mecânico chefe)

Registar: viatura por matrícula (puxa a última revisão e a leitura atual), data, km/horas,
**tipo da lista do catálogo ou "outro"**, custo, oficina, observações.
Desde 2026-12-21 (reforma da oficina, `docs/superpowers/specs/2026-12-21-oficina-custos-design.md`): **oficina da lista**
(com "Oficina própria" interna e "+ Nova oficina"), **nº e foto da fatura** numa oficina externa, e **peças do armazém**
(saem do stock para a viatura, com o custo do artigo). O mecânico é fixo: não há custo-hora. Tudo numa só transação
(`frota_registar_passagem`). Custo de uma intervenção = serviço externo + peças. **Editar** corrige
o registo e guarda antes/depois e quem corrigiu. O histórico filtra por viatura, período e
tipo; abre o que foi feito nesse dia, com o utilizador; exporta Excel. Uma revisão
periódica atualiza sozinha a "última revisão" da viatura.

## Custos da oficina (2026-12-21)

Bloco na Visão geral com o custo das manutenções (serviço externo + peças do armazém) no período (este mês, mês anterior, este ano, últimos 12 meses):
total, número de intervenções, quantas não têm custo indicado (o total real pode ser maior), custo por viatura (liga
à ficha) e por tipo do catálogo (trabalho avulso = "Outros trabalhos"). Somado no servidor pela RPC
`frota_custos_oficina(desde, ate)` (migration `20261221090000_frota_custos_oficina.sql`): sem corte de 1000 linhas.
Vê quem vê o histórico (todos menos o motorista). Sem a migration aplicada, o bloco não aparece e o resto funciona.
Com `20261221120000`: divide serviços externos e peças, não marca como "sem custo" um trabalho da oficina própria sem
peças, e mostra para conferência o total das linhas de faturas classificadas como **Viatura** (não somado).
As datas dos períodos e o "hoje" da Frota contam sempre pelo dia de Lisboa (`hojeIso` → `hojeLisboa`).

O botão **Exportar Excel** do bloco gera 3 folhas (Resumo, Por viatura, Por tipo) do período escolhido (`folhasCustosOficina`).

**Na ficha da viatura** (2026-12-22): bloco "Custos dos últimos 12 meses" (`CustosViatura`, RPC `frota_custo_viatura`,
migration `20261222090000_frota_custos_viatura.sql`): total = oficina (serviço externo + peças) + combustível
(`comb_abastecimentos.custo_total`), **custo por km** (ou por hora nas máquinas) = total ÷ (leitura final − leitura no
início do período; leituras de abastecimentos, manutenções, checklists, entregas e do registo) e as **faturas de
fornecedor classificadas para a viatura**, só para conferir (podem ser as mesmas despesas já registadas na manutenção,
por isso não se somam). Sem a migration, a ficha mostra só a oficina (pelo histórico). A ficha impressa mostra o mesmo
resumo e o custo de cada manutenção já com as peças.

**Oficina própria sem custo:** o trabalho do mecânico fixo aparece como "Sem custo (oficina própria)" (histórico,
detalhe do dia, ficha impressa) e conta 0 € no Excel, em vez de "—" (que parecia um valor esquecido).
`frota_historico_manutencoes` traz `oficina_interna` e o nome **atual** da oficina.

## Entradas e saídas da oficina (2026-12-23)

Migration `20261223090000_frota_oficina_entradas.sql` (desenho: `docs/superpowers/specs/2026-12-23-oficina-entradas-design.md`).
Cada passagem pela oficina fica em `frota_oficina_entradas`: **entrada, motivo** (Avaria · Revisão · Acidente · Outro, ou
"por indicar"), **nota**, **obra de origem** e **saída**. Abre e fecha sozinha (trigger no estado da viatura), venha a
mudança do botão, da devolução "para oficina" (obra e observações da devolução; motivo por indicar) ou do site antigo.
- **Pôr na oficina** (Manutenção e ficha) pede o motivo e uma nota opcional (`frota_entrar_oficina`).
- **Na oficina**: há quantos dias, desde quando, motivo (ou seletor para o indicar, `frota_atualizar_entrada_oficina`),
  "veio da obra X", nota e nº de trabalhos registados; "Registar o que foi feito" abre o registo da viatura. Ordenado
  pela que está parada há mais tempo (`frota_oficina_em_curso`).
- As manutenções ligam-se sozinhas à entrada que cobre a sua data (`veiculo_manutencoes.entrada_id`).
- **Dias parados** (`frota_paragens_oficina`): dias de calendário contando entrada e saída (entrou e saiu no mesmo dia =
  1); a aberta conta até hoje. Na Visão geral (linha dos dias, por motivo e a mais parada, e folha "Dias na oficina" no
  Excel) e na ficha (dias na oficina nos 12 meses).
- **Custo da oficina na obra**: o custeio da obra (`custos_consolidados_por_obra`, e por isso o painel das obras) soma a
  categoria **"Oficina (viaturas)"** = serviço externo + peças das manutenções imputadas à obra (`_frota_obra_imputada`:
  a obra de onde a viatura veio para a oficina; sem entrada, a da entrega aberta nesse dia; viatura livre = custo geral
  da frota). Sem orçamento próprio. As peças não contam em "Materiais" (o movimento de stock não tem obra).
- Viaturas já na oficina quando a migration é aplicada ganham uma entrada (última devolução "para oficina" ou o dia da
  migration, com a nota "Já estava na oficina antes deste registo.").

## Oficinas (`/frota/oficinas`, em Configuração)

Acrescentar, renomear e desativar oficinas (a desativada sai do registo mas fica no histórico; a "Oficina própria" não
se desativa). Alterar só pela RPC `frota_atualizar_oficina` (sem UPDATE direto: ninguém marca uma oficina externa como
interna para esconder custos). Quem escreve na Frota edita; os outros consultam.

## Permissões

Escrevem na Frota: admin, gestor e mecânico (registar viaturas também o armazém, como antes).
Leitura: todos menos o motorista. O mecânico continua isolado na Frota.

## Notas

- Fotos do seguro/IPO: bucket `frota-docs` (URL público não adivinhável, como as outras fotos).
- Tipos de veículo: viatura, máquina, gerador, outro (a restrição da base de dados
  `ck_veiculo_tipo` não aceita carrinha/camião; acrescentar exige uma migration).
- Endereços antigos redirecionam (`/frota/viatura/:id/manutencao` → registo de manutenção).

## Publicação

1. SQL Editor: `supabase/migrations/20261002000000_frota_completa.sql`.
2. Site: push para `main` (sem Edge Functions novas). **Aplicar a migration antes do push:** a
   lista da frota passa a usar colunas e funções novas.

## Estado atual (2026-11-12)

**Rotas** (`src/app/routes.tsx`): `/frota` (Visão geral), `/frota/viaturas`, `/frota/entregas`, `/frota/manutencao`, `/frota/configuracao`;
`/frota/viatura/nova|:id|:id/editar|:id/configurar|:id/checklist|:id/imprimir`, `/frota/entregar`, `/frota/devolver`,
`/frota/manutencao/nova|:id/editar`, `/frota/catalogo`, `/frota/notificacoes` (só admin, `RoleGuard`).

**Quem escreve:** `pode_escrever('frota')` = admin, gestor, mecânico (`20260929030000_fase9_frota.sql`, vigente; espelho `MATRIZ_ESCRITA`).
O mecânico fica isolado na Frota; o motorista não vê a Frota.

**Edge Function:** `send-push-frota` (push dos alertas da frota só a `frota_alerta_destinatarios`; chamada pelo pg_cron com o cabeçalho `x-frota-secret` (segredo gerado na BD)).

**Relação com o Abastecimento:** viaturas e QR vivem aqui; o consumo abre a Análise filtrada (`docs/15-abastecimento-v2.md`).
A viatura atribuída ao colaborador (conta ligada) pré-preenche o pedido de combustível.

**UI (2026-11):** cabeçalho `PageHeader`, `SeparadoresNav`, chips `FiltroChips` com contagem e datas por extenso (`docs/06-ux-ui.md`).
Prazos de revisão/seguro/IPO calculados em `src/app/lib/prazoFrota.ts`.

**Testes:** `supabase/tests/frota.test.mjs`, `frota-completa.test.mjs`, `frota-custos-oficina.test.mjs`, `frota-oficina-reforma.test.mjs`, `frota-custos-viatura.test.mjs`, `frota-oficina-entradas.test.mjs`; `src/__tests__/features/frota/`.
