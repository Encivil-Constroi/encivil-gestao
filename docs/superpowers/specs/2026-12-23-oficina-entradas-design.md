# Oficina própria — entradas e saídas, dias parados e custo na obra (2026-12-23)

## Intenção
Fechar o controlo **interno** da oficina própria (sem serviços a terceiros). Hoje "estar na oficina" é só um
interruptor (`definir_estado_viatura`): não se sabe desde quando, porquê, nem quantos dias cada viatura esteve parada,
e o custo da oficina não chega à obra. Pedido do utilizador: "aplique tudo hoje… deixar premium", com simplicidade.

## Objetivos
1. **Entrada/saída registadas**: cada passagem pela oficina guarda data de entrada, motivo (Avaria · Revisão ·
   Acidente · Outro, ou "por indicar"), nota curta, obra de origem e data de saída.
2. **Dias parados**: por viatura e por motivo, no período (Visão geral, ficha da viatura, Excel).
3. **Custo da oficina na obra**: nova categoria "Oficina (viaturas)" no custeio da obra.

Fora: clientes externos/faturação (fora do plano), aviso de avaria pelo condutor (04/01), custo-hora do mecânico.

## Abordagens consideradas
- **A. Trigger na mudança de estado da viatura (escolhida).** Um trigger em `comb_veiculos.estado_operacional`
  abre a entrada quando passa a `OFICINA` e fecha-a quando sai. Apanha todos os caminhos (botão, devolução "para
  oficina", site antigo) sem reescrever `devolver_viatura` nem `definir_estado_viatura`.
- B. Reescrever as RPCs de devolução e de estado: mais código copiado, maior risco de regressão.
- C. Só UI (calcular a partir da linha do tempo): não há dados de entrada/saída para calcular.

## Desenho (decisões tomadas por mim, a confirmar na leitura)
- Tabela `frota_oficina_entradas` (só leitura direta; escrita por trigger/RPC). Uma entrada aberta por viatura.
- **Motivo**: `frota_entrar_oficina(veiculo, motivo, nota)` passa o motivo ao trigger (`set_config` local).
  A devolução "para oficina" e o site antigo abrem a entrada com motivo **por indicar**, nota = observações da
  devolução e obra = obra da devolução; o mecânico indica o motivo depois (`frota_atualizar_entrada_oficina`).
- **Ligação das manutenções**: trigger `BEFORE INSERT` em `veiculo_manutencoes` liga à entrada que cobre a data.
- **Dias**: contagem inclusiva de dias de calendário dentro do período (entrou e saiu no mesmo dia = 1 dia); a
  aberta conta até hoje (Lisboa).
- **Obra de uma manutenção** (`_frota_obra_imputada`): a obra de onde a viatura veio para a oficina (entrada) ou,
  sem entrada, a obra da entrega em aberto nesse dia. Viatura livre = custo geral da frota (não vai a obra nenhuma).
  Custo = serviço externo + peças. As peças já não contam em "Materiais" (o movimento de stock não tem obra).
- Viaturas que já estão na oficina ao aplicar a migration ganham uma entrada (data da última devolução "para
  oficina" ou o dia da migration).
- Compatibilidade: site antes da migration ⇒ RPCs novas inexistentes ⇒ ecrãs como hoje.
