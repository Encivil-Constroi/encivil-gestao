# Reforma da oficina: custos coesos e precisos (opção A)

> 2026-12-21. Aprovado pelo responsável do projeto na conversa ("opção A, implementar hoje").
> Migration `20261221120000_frota_oficina_reforma.sql`. Plano da semana: `docs/plans/2026-12-18-oficina-e-custos.md`.

## Porquê
O bloco "Custos da oficina" (21/12) somava só o que o mecânico escrevia à mão: valor opcional, sem comprovativo,
oficina em texto livre, peças do armazém sem ligação à viatura e faturas da oficina sem ligação a nada. A direção
quer números em que se possa confiar, sem complicar a vida ao mecânico.

## Regras decididas
- **O mecânico é fixo: não há custo-hora.** Na oficina própria só as peças têm custo.
- Cada euro tem uma origem que se confere:
  - **Peças do armazém**: escolhidas na manutenção; saída de stock para a viatura (subtipo `VIATURA`, sem obra), com
    o custo do artigo no momento. Nada se escreve à mão.
  - **Serviço externo**: oficina da lista, valor da fatura por trabalho, nº e foto da fatura (opcionais).
  - **Faturas** (módulo Faturas): nova classificação **Viatura**, com a viatura. Não entra nos custos da obra; na Frota
    aparece como conferência ("X € em faturas classificadas para viaturas"), não somada, para não contar duas vezes.
- Tudo o que o mecânico grava numa passagem pela oficina é **uma transação** (`frota_registar_passagem`): se faltar
  stock de uma peça, nada fica gravado.
- O mecânico não ganha acesso ao Armazém: vê só os artigos com stock (`frota_pecas_disponiveis`) e a saída é feita pela
  função da Frota, que usa o mesmo núcleo de stock (`_registar_movimento_stock`: lock, sem negativo, histórico).

## Abordagens consideradas
| | O quê | Porque não / porque sim |
|---|---|---|
| **A (escolhida)** | A manutenção é o centro; peças do armazém com custo automático; fatura fotografada; destino Viatura nas Faturas | Simples para o mecânico (um ecrã) e cada valor tem origem |
| B | A fatura é o centro; a manutenção só puxa o valor | Custo só aparece dias depois, depende de quem classifica faturas |
| C | Só arrumar: lista de oficinas e foto opcional | Continua tudo digitado; peças do armazém continuam sem viatura |

## Compatibilidade (site antes da migration)
- Sem `frota_oficinas` o formulário fica como antes (texto livre, uma chamada por linha).
- Sem as colunas novas, o histórico e o bloco de custos funcionam (campos opcionais).
- O destino Viatura só aparece nas Faturas quando as linhas trazem `veiculo_id`.

## Fora do âmbito (fica para 04/01)
- Custo total na ficha da viatura e na ficha impressa (oficina + combustível, € por km).
- Custo da oficina nos custos da obra (depende da decisão da direção).
- Corrigir peças já tiradas: faz-se no Armazém com uma entrada de acerto (movimentos nunca se apagam).
