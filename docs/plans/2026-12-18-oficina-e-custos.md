# Plano — Oficina (Frota) e Custos · 18/12/2026 a 24/12/2026

> Escrito em 2026-12-18. Turnos de 4 h, de segunda a sexta. Recesso de 25/12 a 03/01; regresso a 04/01/2027.
> Cada dia fecha com um resumo enviado à direção: o que foi feito, o que foi validado e o commit.

## Ponto de partida (levantamento de 18/12)

| O que existe | O que falta |
|---|---|
| Cada manutenção grava `custo` e `oficina` (texto livre) em `veiculo_manutencoes` | Não há totais por viatura nem por mês. O custo só aparece somado na lista do histórico filtrado |
| O histórico de manutenção exporta Excel | A Visão geral da Frota não mostra nenhum valor em € |
| A entrega da viatura regista a obra (`veiculo_entregas.obra_id`) | O custo de oficina **não entra** nos custos da obra (`custos_consolidados_por_obra` soma materiais, combustível, mão de obra, fornecedores e subempreiteiros) |
| A ficha da viatura tem a linha do tempo (manutenções e abastecimentos) | Falta o custo total da viatura: oficina + combustível, e o custo por km/hora |

## Decisões a confirmar com a direção (antes de 22/12)

1. "Registos de oficina" quer dizer custos de manutenção por viatura e por obra? Ou há outro registo em falta, por exemplo peças, horas do mecânico ou entradas e saídas da oficina?
2. O custo de uma manutenção deve contar para a obra onde a viatura estava entregue nesse dia? Uma viatura livre ou na oficina fica sem obra, como "custo geral da frota".

## Entregas por dia

| Dia | Entrega | Como se valida |
|---|---|---|
| **Sex 18/12** | Levantamento de Frota e Custos, este plano e as 2 perguntas à direção | Plano enviado |
| **Seg 21/12** ✅ | **Manhã — custos da oficina na Frota** (commit `9efa38a`): RPC de resumo (total do período, por viatura e por tipo de intervenção), bloco em € na Visão geral com filtro por período, "hoje" da Frota pelo dia de Lisboa. Migration `20261221090000` **aplicada**.<br>**Tarde — reforma da oficina** (commit `5732e42`, ver secção abaixo): lista de oficinas, nº e foto da fatura, peças do armazém com saída de stock e custo automático, destino **Viatura** nas Faturas, custos = serviço externo + peças. Migration `20261221120000` **por aplicar** | Testes de BD (PGlite): 8 + 16 (papéis, período vazio = 0, sem corte nas 1000 linhas, stock nunca negativo, transação tudo-ou-nada). Suite completa 3849 testes ✅, fuso do Brasil 2364 ✅, typecheck, lint, build e Edge Functions ✅. CI verde nos 2 commits. Site publicado |
| **Ter 22/12** ✅ | **Validar a reforma com uso real e fechar falhas:** migration `20261221120000` **aplicada**; percorrer os 4 fluxos (oficina própria com peça → stock desce; oficina externa com nº e foto da fatura; linha de fatura classificada como Viatura; valores na Visão geral). Corrigir o que aparecer. **Custo total na ficha da viatura** ✅: bloco "Custos da oficina" (últimos 12 meses, serviço externo + peças) e ficha impressa com o custo de cada manutenção já com as peças | Fluxos na app: 2 testados com dados reais ✅ (oficina externa com fatura, oficina própria). Código: 10 testes novos; suite 3859 ✅, fuso do Brasil 2374 ✅, typecheck, lint e build ✅ |
| **Ter 22/12 (tarde)** ✅ | **Pente fino da Frota** (adiantado de 23/12): (1) oficina própria sem peças mostra "Sem custo (oficina própria)" em vez de "—"; (2) página **Oficinas** em Configuração (acrescentar, renomear, desativar; a própria não se desativa; alterações só pela função); (3) **Exportar Excel** dos custos na Visão geral; (4) **custo total da viatura** na ficha e na ficha impressa: oficina + combustível e **custo por km/hora**; (5) **faturas classificadas para a viatura** na ficha, para conferir. Migration `20261222090000` **por aplicar** | Teste de BD novo (12 casos: papéis, oficina própria, leituras do período, faturas da viatura). Suite 3892 ✅, fuso do Brasil 2397 ✅, typecheck, lint e build ✅ |
| **Qua 23/12** ✅ | `20261222090000` aplicada a 22/12 à noite. **Controlo da oficina própria** (decisão do utilizador: só uso interno; a oficina como negócio fica para depois): **entradas e saídas da oficina** com motivo, nota e obra de origem (também pela devolução "para oficina"); "há N dias" e "Registar o que foi feito" na vista do mecânico; **dias parados** na Visão geral, na ficha e no Excel; **custo da oficina na obra** (categoria "Oficina (viaturas)": obra de onde a viatura veio para a oficina). Migration `20261223090000` **por aplicar** | Teste de BD novo (14 casos: entrar/sair, devolução para oficina, permissões, dias parados, custo na obra, migration idempotente) |
| **Qui 24/12** | Fecho: documentação (`docs/18-frota.md`, custos), corrida completa também no fuso do Brasil, publicação e entrega das migrations do dia 23 com a ordem de aplicação e o que testar. Resumo da semana à direção | CI verde no GitHub e resumo da semana |
| **Seg 04/01** | Aplicar as migrations em falta, recolher feedback das equipas e corrigir. Próximos candidatos: o que ficar de 23/12; mão de obra repartida quando há 2 obras no mesmo dia; backup automático da BD | — |

Se a resposta à decisão 1 trouxer outro "registo de oficina", ele entra no lugar de 23/12 e o custo completo na ficha passa para 04/01.

## Reformulação (21/12, à tarde)

A direção quer custos em que se possa confiar. Feito no mesmo dia (opção A, `docs/superpowers/specs/2026-12-21-oficina-custos-design.md`).
Cada euro passa a ter origem que se confere:

| Origem do custo | Como entra | Onde se confere |
|---|---|---|
| Oficina própria | Sem custo de mão de obra (mecânico fixo, sem custo-hora) | Nota no formulário |
| Oficina externa | Valor do serviço + nº da fatura + foto | Detalhe da manutenção ("Ver foto") |
| Peças do armazém | Saída de stock (subtipo *Para viatura (oficina)*) com o custo do artigo | Histórico do armazém e da manutenção |
| Faturas de fornecedor | Linha classificada com destino **Viatura** | Visão geral da Frota, linha de conferência |

Tudo numa transação: se uma peça falhar (por exemplo, sem stock), nada fica gravado. Os nomes de oficina antigos
(texto livre) entram na lista ao aplicar a migration. O site novo funciona com a BD antiga (mantém o formulário anterior).

Limites conhecidos: as peças gravadas não se editam (corrige-se com uma entrada de acerto no armazém); artigos sem custo
unitário contam 0 € (o formulário avisa).

## Ponto de situação (atualizado a 23/12)

| Item | Estado |
|---|---|
| Custos da oficina na Visão geral | ✅ publicado e migration aplicada |
| Reforma da oficina (oficinas, fatura, peças, destino Viatura) | ✅ publicada e migration aplicada (22/12) · ⏳ fluxos com uso real |
| Custo total na ficha da viatura (e ficha impressa) | ✅ 22/12 — oficina + combustível, custo por km/hora, faturas da viatura · ⏳ migration `20261222090000` por aplicar |
| Oficina própria "Sem custo", página Oficinas, Excel dos custos | ✅ 22/12 · ⏳ mesma migration |
| Migration `20261222090000` (custos por viatura, oficinas) | ✅ aplicada a 22/12 |
| Entradas/saídas da oficina, dias parados | ✅ 23/12 · ⏳ migration `20261223090000` por aplicar |
| Oficina nos custos da obra | ✅ 23/12 (decidido pelo utilizador: obra de onde a viatura veio) · ⏳ mesma migration |
| Decisões 1 e 2 da direção | decisão 2 tomada pelo utilizador a 23/12; a confirmar com o Antonio |
| Aviso de avaria pelo condutor (telemóvel) | ⏳ 04/01 (mexe nas permissões do motorista) |

## Regras que se mantêm

- Migrations entregues em ficheiro e aplicadas à mão no SQL Editor: primeiro o site, depois as migrations.
- Nada se testa com dados de produção. Os testes de BD correm em PGlite.
- Cada entrega leva testes que falham sem a alteração, e o CI tem de ficar verde antes de se dizer "feito".

## Modelo do resumo diário

```
Resumo DD/MM — Mickael
Feito: …
Validado: testes (n.º), typecheck/lint/build, CI do commit abc1234
Publicado: sim/não (e o que falta aplicar)
Amanhã: …
Bloqueios / preciso de: …
```

## Resumos enviados

**Resumo 21/12 — Mickael**
- Feito: custos da oficina na Visão geral da Frota (total, por viatura, por tipo, por período). Reforma da oficina:
  lista de oficinas, nº e foto da fatura, peças do armazém com saída de stock e custo automático, destino Viatura
  nas Faturas.
- Validado: 3849 testes (24 novos de BD), também no fuso do Brasil; typecheck/lint/build; CI verde em `9efa38a` e `5732e42`.
- Publicado: sim. Falta aplicar a migration `20261221120000_frota_oficina_reforma.sql`.
- Amanhã: validar a reforma com uso real e pôr o custo total (serviço + peças) na ficha da viatura.
- Bloqueios / preciso de: resposta às decisões 1 e 2 (registos de oficina; custo da oficina na obra).

**Resumo 22/12 (fim do dia) — Mickael**
- Feito: custo total de cada viatura (oficina + combustível, custo por km) na ficha e na impressão; gestão das
  oficinas; Excel dos custos da oficina; "Sem custo" na oficina própria.
- Validado: 3892 testes, também no fuso do Brasil; typecheck/lint/build; 2 fluxos da oficina testados com dados reais.
- Publicado: sim. Falta aplicar a migration `20261222090000_frota_custos_viatura.sql`.
- Amanhã: conferir na app com dados reais; custo da oficina na obra (se aprovado).
- Bloqueios / preciso de: resposta à decisão 2.

**Resumo 22/12 (manhã) — Mickael**
- Feito: custo da oficina na ficha de cada viatura (últimos 12 meses, serviço externo + peças) e na ficha impressa.
  Migration da reforma aplicada.
- Validado: 3859 testes (10 novos), também no fuso do Brasil; typecheck/lint/build; CI do commit do dia.
- Publicado: sim.
- Amanhã: percorrer os fluxos da oficina com uso real; custo da oficina na obra (se aprovado) ou custo completo da viatura.
- Bloqueios / preciso de: resposta à decisão 2 (custo da oficina na obra).
