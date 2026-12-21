export type MovementType = 'entrada' | 'saida' | 'ajuste';

export type ProductCategory =
  | 'cimento'
  | 'areia-brita'
  | 'tijolo-bloco'
  | 'tinta'
  | 'tubagem'
  | 'ferragem'
  | 'ferramenta'
  | 'madeira'
  | 'outro';

export type Unit = 'saco' | 'unidade' | 'kg' | 'litro' | 'caixa' | 'metro' | 'm2' | 'm3';

export type StockStatus = 'normal' | 'baixo' | 'sem-stock';

export interface Product {
  id: string;
  code: string;
  name: string;
  category: ProductCategory;
  unit: Unit;
  currentStock: number;
  minStock: number;
  unitCost: number;
  status: StockStatus;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Movement {
  id: string;
  productId: string;
  productName: string;
  type: MovementType;
  quantity: number;
  unit: Unit;
  responsible: string;
  destination?: string;
  obraId?: string;
  notes?: string;
  date: Date;
  previousStock: number;
  newStock: number;
}

export type LowStockItem = Pick<Product, 'id' | 'name' | 'unit' | 'currentStock' | 'minStock' | 'status'>;

export type ToolCategory =
  | 'manual'
  | 'eletrica'
  | 'medicao'
  | 'seguranca'
  | 'outro';

export type ToolStatus = 'disponivel' | 'emprestada' | 'manutencao' | 'inativa';

export interface Tool {
  id: string;
  code: string;
  name: string;
  category: ToolCategory;
  serialNumber?: string;
  estimatedValue?: number;
  status: ToolStatus;
  notes?: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type LoanStatus = 'ativo' | 'devolvido';
export type ReturnCondition = 'bom_estado' | 'danificada' | 'perdida';

export interface ToolLoan {
  id: string;
  toolId: string;
  toolName: string;
  toolCode: string;
  employeeName: string;
  employeeDocument?: string;
  destination?: string;
  obraId?: string;
  loanDate: Date;
  expectedReturnDate?: Date;
  returnDate?: Date;
  status: LoanStatus;
  deliveryCondition?: string;
  returnCondition?: ReturnCondition;
  notes?: string;
  returnNotes?: string;
  deliveredBy: string;
  receivedBy?: string;
  deliverySignature?: string;
  returnSignature?: string;
  deliveredBySignature?: string;
  receivedBySignature?: string;
}

export interface DashboardStats {
  totalProducts: number;
  todayEntries: number;
  todayExits: number;
  lowStockProducts: number;
  recentMovements: Movement[];
  lowStockItems: LowStockItem[];
}

/* ─── Obras + Subempreiteiros (Fase 1) ─────────────────────────── */

export type ObraStatus = 'planeada' | 'ativa' | 'suspensa' | 'concluida';

export interface Obra {
  id: string;
  name: string;
  client?: string;
  location?: string;
  status: ObraStatus;
  budget?: number;
  notes?: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
  // F5 — Geofence
  geofenceTipo?: 'RAIO' | 'POLIGONO';
  geofenceCentroLat?: number;
  geofenceCentroLon?: number;
  geofenceRaioM?: number;
}

export type ContractType = 'global' | 'unitario';
export type ContractStatus = 'rascunho' | 'validado';
export type EstadoPagamento = 'por_pagar' | 'pago' | 'em_atraso';

export interface LiberacaoRetencao {
  id: string;
  subcontractorId: string;
  obraId?: string;
  valor: number;
  dataLiberacao: string;
  motivo: 'conclusao_obra' | 'periodo_garantia' | 'acordo_parcial' | 'outro';
  observacoes?: string;
  registadoPor?: string;
  createdAt: Date;
}

export interface SubcontractItem {
  id: string;
  subcontractorId: string;
  description: string;
  unit: string;
  unitPrice: number;
  plannedQuantity: number;
  isExtra: boolean;
}

export interface Subcontractor {
  id: string;
  obraId: string;
  obraName?: string;
  name: string;
  contact?: string;
  type: ContractType;
  globalValue?: number;   // usado quando type === 'global'
  conditions?: string;
  status: ContractStatus;
  createdAt: Date;
  updatedAt: Date;
  validatedAt?: Date;
  items?: SubcontractItem[];
  /** Valor total acordado: globalValue (global) ou soma dos artigos (unitário). */
  agreedValue: number;
  /** Percentagem retida de cada auto validado (0–100). */
  retencaoPercentagem: number;
  /** false = arquivada (soft delete). */
  active: boolean;
}

/* ─── Combustível ──────────────────────────────────────────────── */

export type VehicleType = 'viatura' | 'maquina' | 'gerador' | 'outro';
export type FuelType = 'gasoleo' | 'gasolina' | 'adblue' | 'eletrico' | 'outro';
export type CounterUnit = 'km' | 'horas';

export interface Vehicle {
  id: string;
  code: string;
  name: string;
  type: VehicleType;
  identification?: string;
  fuelType: FuelType;
  counterUnit: CounterUnit;
  active: boolean;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
  // Manutenção preventiva (F1)
  proximaRevisaoKm?: number;
  proximaRevisaoData?: Date;
  intervaloRevisaoKm?: number;
  intervaloRevisaoMeses?: number;
  dataFimSeguro?: Date;
  dataProximaIpo?: Date;
  // Bomba POLO2 — tempo máximo de ativação do Shelly (segundos). Default: 180.
  pumpMaxSeconds: number;
}

export interface FuelEntry {
  id: string;
  vehicleId: string;
  vehicleName?: string;
  vehicleCode?: string;
  counterUnit?: CounterUnit;
  obraId?: string;
  obraName?: string;
  date: Date;
  liters: number;
  totalCost: number;
  counter?: number;
  location?: string;
  responsible: string;
  notes?: string;
  createdAt: Date;
  /** Preço por litro derivado (custo / litros). */
  pricePerLiter: number;
  /** Foto do medidor/talão enviada pelo motorista (URL público). */
  photoUrl?: string;
  /** Pedido que gerou este registo (ausente nos registos manuais). */
  pedidoId?: string;
}

/* ─── Colaboradores (Fase 0) ────────────────────────────────────── */

export interface Colaborador {
  id: string;
  nome: string;
  numeroMecan: string;
  nif?: string;
  cargo: string;
  obraId?: string;
  obraNome?: string;
  userId?: string;
  ativo: boolean;
  notas?: string;
  telemovel?: string;
  email?: string;
  fotoPath?: string;
  setor?: string;
  createdAt: Date;
}

/* ─── Alertas de Manutenção (Fase 1) ───────────────────────────── */

export type AlertaSeveridade = 'ATENCAO' | 'URGENTE';
export type AlertaEstado = 'ATIVO' | 'RECONHECIDO' | 'RESOLVIDO';
export type AlertaTipo =
  | 'REVISAO_KM'
  | 'REVISAO_DATA'
  | 'SEGURO'
  | 'IPO'
  | 'SUPLEMENTAR'
  | 'VALIDADE_DOC'
  | 'EPI_VALIDADE'
  | 'FORMACAO_VALIDADE'
  | 'FROTA_ITEM';

export interface RegraAlerta {
  id: string;
  tipo: AlertaTipo;
  entidadeAlvo: string;
  entidadeId?: string;
  campoRef: string;
  limiarAtencao?: number;
  limiarUrgente?: number;
  destinatarios: string[];
  canais: string[];
  ativa: boolean;
  criadaEm: Date;
}

export interface Alerta {
  id: string;
  regraId: string;
  entidadeId: string;
  estado: AlertaEstado;
  severidade: AlertaSeveridade;
  valorAtual?: number;
  valorLimiar?: number;
  criadoEm: Date;
  atualizadoEm: Date;
  reconhecidoPor?: string;
  reconhecidoEm?: Date;
  resolvidoPor?: string;
  resolvidoEm?: Date;
  // campos da view alertas_detalhados
  regraTipo?: AlertaTipo;
  entidadeAlvo?: string;
  entidadeNome?: string;
  entidadeDetalhe?: string;
}

/* ─── Autos de medição ──────────────────────────────────────────── */

export type MeasurementStatus = 'rascunho' | 'validado';

export interface MeasurementLine {
  id: string;
  autoId: string;
  itemId?: string;        // artigo do contrato (unitário); vazio se for extra
  description: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  isExtra: boolean;
}

export interface Measurement {
  id: string;
  subcontractorId: string;
  number: number;
  date: Date;
  periodPercentage?: number;   // usado no tipo global
  periodValue: number;         // valor bruto executado neste auto
  notes?: string;
  status: MeasurementStatus;
  createdAt: Date;
  validatedAt?: Date;
  lines?: MeasurementLine[];
  // Campos de retenção e pagamento (preenchidos após validação)
  retencaoPercentagem: number;
  valorRetido: number;         // periodValue × retencaoPercentagem / 100
  valorLiquido: number;        // periodValue − valorRetido
  estadoPagamento: EstadoPagamento;
  dataPagamento?: Date;
  referenciaPagamento?: string;
}

/* ─── Horários e Faltas (Fase 2) ────────────────────────────────── */

export interface Horario {
  id: string;
  designacao: string;
  periodoDiarioH: number;
  periodoSemanalH: number;
  intervaloMin?: number;
  intervaloInicio?: string;
  intervaloFim?: string;
  diasSemana: number[];
  horaEntrada: string;
  horaSaida: string;
  toleranciaEntradaMin: number;
  ativo: boolean;
  validoDe?: string;
  validoAte?: string;
  createdAt: Date;
}

export interface HorarioColaborador {
  colaboradorId: string;
  colaboradorNome?: string;
  horarioId: string;
  horarioDesignacao?: string;
  validoDe: string;
  validoAte?: string;
}

export interface Feriado {
  data: string;
  tipo: 'FERIADO' | 'PONTE' | 'EXCECAO_EMPRESA';
  designacao: string;
  ambito: 'nacional' | 'municipal' | 'empresa';
}
// Alias para compat. com o service
export type FeriadoExcecao = Feriado;

export interface TipoFalta {
  id: string;
  designacao: string;
  justificada: boolean | null;
  descontavel: boolean;
  ativo: boolean;
}

export interface CustoHoraColaborador {
  colaboradorId: string;
  custoNormal: number;
  custoSupl: number;
  validoDe: string;
  validoAte?: string;
}

export interface ResumoAssiduidade {
  colaboradorId: string;
  colaboradorNome?: string;
  data: string;
  obraId?: string;
  horasPrevistas?: number;
  horasEfetivas?: number;
  desvio?: number;
  horasSuplPropostas?: number;
  horasSuplValidadas?: number;
  validadoPor?: string;
  validadoEm?: Date;
}

export type FaltaEstado = 'COMUNICADA' | 'COM_COMPROVATIVO' | 'JUSTIFICADA' | 'INJUSTIFICADA';
export type FaltaPeriodo = 'DIA' | 'MANHA' | 'TARDE' | 'HORAS';
// Aliases para manter compatibilidade com os services F2
export type EstadoFalta = FaltaEstado;
export type PeriodoFalta = FaltaPeriodo;

export interface Falta {
  id: string;
  colaboradorId: string;
  colaboradorNome?: string;
  dataInicio: string;
  dataFim: string;
  periodo?: FaltaPeriodo;
  tipoFaltaId?: string;
  tipoFaltaDesignacao?: string;
  estado: FaltaEstado;
  justificacaoTexto?: string;
  dadoSaude: boolean;
  previsivel: boolean;
  comunicadaEm: Date;
  prazoProvaAte?: string;
  decididaPor?: string;
  decididaEm?: Date;
}

// ── Fase 3 — Picagens ──────────────────────────────────────────────────────

export type TipoPicagem = 'ENTRADA' | 'SAIDA' | 'PAUSA_INI' | 'PAUSA_FIM';
export type ResultadoPicagem = 'PENDENTE_VALIDACAO' | 'AUTORIZADA' | 'RECUSADA';
export type OrigemPicagem = 'ONLINE' | 'OFFLINE' | 'RETROATIVA';

export interface Picagem {
  id: string;
  colaboradorId: string;
  colaboradorNome?: string;
  obraId: string;
  obraNome?: string;
  tipo: TipoPicagem;
  timestampDispositivo: Date;
  timestampServidor: Date;
  desvioRelogioS?: number;
  resultado: ResultadoPicagem;
  origem: OrigemPicagem;
  horaOriginalProposta?: Date;
  horaFinalValidada?: Date;
  justificacao?: string;
  validadaPor?: string;
  validadaEm?: Date;
  // F5 — Geolocalização
  precisaoM?: number;
  distanciaGeofenceM?: number;
  mockLocationDetetada?: boolean;
}

// ── Fase 4 — EPIs e Formações ─────────────────────────────────────────────────

export interface TipoEpi {
  id: string;
  designacao: string;
  validadeDias?: number;
  obrigatorio: boolean;
}

export interface AtribuicaoEpi {
  id: string;
  colaboradorId: string;
  colaboradorNome?: string;
  tipoEpiId: string;
  tipoEpiDesignacao?: string;
  dataEntrega: string;
  dataValidade?: string;
  devolvido: boolean;
  dataDevolucao?: string;
  regraAlertaId?: string;
}

export interface TipoFormacao {
  id: string;
  designacao: string;
  validadeAnos?: number;
  obrigatoria: boolean;
}

export interface FormacaoColaborador {
  id: string;
  colaboradorId: string;
  colaboradorNome?: string;
  tipoId: string;
  tipoDesignacao?: string;
  dataConclusao: string;
  dataValidade?: string;
  certificadoKey?: string;
  entidade?: string;
  regraAlertaId?: string;
}

// ── Fase 6 — Faturas de Fornecedor ────────────────────────────────────────────

export type EstadoFatura   = 'RECEBIDA' | 'EXTRAIDA' | 'CLASSIFICADA' | 'LANCADA';
export type DestinoLinha   = 'ARMAZEM'  | 'OBRA'     | 'SERVICO'      | 'VIATURA' | 'DESCONHECIDO';

export interface LinhaFatura {
  id: string;
  faturaId: string;
  descricao: string;
  descricaoNorm?: string;
  quantidade?: number;
  unidade?: string;
  precoUnitario?: number;
  totalLinha?: number;
  destino: DestinoLinha;
  artigoId?: string;
  artigoNome?: string;
  confianca?: number;   // 0–1; ≥ 0.8 = auto-classificado com confiança
  lancado: boolean;
  movimentoId?: string;
  veiculoId?: string;   // destino VIATURA (custo da oficina dessa viatura)
}

export interface FaturaFornecedor {
  id: string;
  numeroFatura?: string;
  fornecedor: string;
  dataFatura?: Date;
  dataRecepcao: Date;
  totalFatura?: number;
  nifFornecedor?: string;
  baseTributavel?: number;
  valorIva?: number;
  estado: EstadoFatura;
  ficheiroPatch?: string;   // path no storage (para URL assinada)
  ficheiroUrl?: string;     // URL assinada temporária (não persistida)
  suportaViatura?: boolean; // BD com o destino VIATURA (20261221120000)
  obraId?: string;
  obraNome?: string;
  observacoes?: string;
  linhas?: LinhaFatura[];
  extraidoEm?: Date;
  classificadoEm?: Date;
  lancadoEm?: Date;
  criadoPor?: string;
  createdAt: Date;
  updatedAt: Date;
}
