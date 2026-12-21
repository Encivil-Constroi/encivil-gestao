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
| **Seg 21/12** ✅ | **Custos da oficina na Frota:** RPC de resumo (total do período, por viatura e por tipo de intervenção). Bloco em € na Visão geral e filtro por período. Migration com GRANT, RLS e bloco ROLLBACK. O site continua a funcionar sem a migration aplicada | Teste de BD (PGlite): papéis, período vazio = 0, ausência de corte nas 1000 linhas. Typecheck, lint, testes e build |
| **Ter 22/12** | **Oficina nos custos da obra** (se a decisão 2 for "sim"): nova categoria "Frota / oficina" em `custos_consolidados_por_obra` e no ecrã de custos da obra, incluída no Excel | Teste de BD: manutenção numa viatura entregue à obra conta, viatura livre não conta, datas nos limites |
| **Qua 23/12** | **Custo da viatura na ficha:** oficina + combustível no período, custo por km/hora e últimos 12 meses. Incluído na ficha impressa | Testes de serviço e de página. App aberta: ficha de uma viatura com e sem custos |
| **Qui 24/12** | Fecho: documentação (`docs/18-frota.md` e custos), corrida completa também no fuso do Brasil, publicação do site e entrega das migrations, com a ordem de aplicação e o que testar | CI verde no GitHub e resumo da semana |
| **Seg 04/01** | Aplicar as migrations (se ainda não estiverem aplicadas), recolher feedback e corrigir. Próximos candidatos: mão de obra repartida quando há 2 obras no mesmo dia; backup automático da BD | — |

Se a resposta à decisão 1 trouxer outro "registo de oficina", ele entra no lugar de 23/12 e o custo na ficha passa para 04/01.

## Reformulação (21/12, à tarde)

A direção quer custos em que se possa confiar. Feito no mesmo dia (opção A, `docs/superpowers/specs/2026-12-21-oficina-custos-design.md`):
lista de oficinas, nº e foto da fatura, peças do armazém com custo automático, destino **Viatura** nas Faturas e custos
= serviço externo + peças. Sem custo-hora (mecânico fixo). Os dias 22 a 24 ficam para validar com uso real, corrigir e
adiantar o custo total na ficha da viatura; o custo da oficina na obra continua à espera da decisão 2.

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
