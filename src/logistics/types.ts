import type { NotificationType } from './notifications.ts';
import type { AddressLike } from './validation.ts';

export type OrderStatus = 'aguardando' | 'confirmado' | 'expedicao' | 'em_rota' | 'entregue' | 'ocorrencia';

export const STATUS_LABEL: Record<OrderStatus, string> = {
  aguardando: 'Aguardando confirmação',
  confirmado: 'Confirmado',
  expedicao: 'Em expedição',
  em_rota: 'Em rota',
  entregue: 'Entregue',
  ocorrencia: 'Ocorrência',
};

export interface Address extends AddressLike {
  complement: string;
  /** endereço inventado para a demonstração: não abre navegação real */
  demo: boolean;
}

export interface Order {
  id: string;
  code: string;
  createdAt: string;
  product: string;
  quantity: number;
  seller: string | null;
  customer: { name: string; phone: string; cpfMasked: string };
  address: Address;
  status: OrderStatus;
  confirmedAt?: string;
  addressReviewed: boolean;
  /** janela de entrega informada manualmente pela expedição (não é ETA calculado) */
  window: string;
  demo: boolean;
  /** pedido de TESTE REAL autorizado (só administrador marca): libera Waze/ligação/WhatsApp reais */
  externalOk?: boolean;
}

export type RouteStatus = 'rascunho' | 'confirmada' | 'em_andamento' | 'concluida';

export interface StopState {
  navigatedAt?: string;
  arrivedAt?: string;
  location?: { lat: number; lng: number; accuracy: number } | null;
  delayedAt?: string;
  outcome?: 'entregue' | 'ocorrencia';
}

export interface Route {
  id: string;
  date: string;
  driver: string;
  vehicle: string;
  orderIds: string[];
  status: RouteStatus;
  /** índice da parada atual na lista ordenada */
  current: number;
  startedAt?: string;
  finishedAt?: string;
  stops: Record<string, StopState>;
}

export type OccurrenceKind = 'cliente_ausente' | 'endereco_incorreto' | 'entrega_recusada' | 'reagendamento' | 'observacao';
export const OCCURRENCE_LABEL: Record<OccurrenceKind, string> = {
  cliente_ausente: 'Cliente ausente',
  endereco_incorreto: 'Endereço incorreto',
  entrega_recusada: 'Entrega recusada',
  reagendamento: 'Reagendamento',
  observacao: 'Observação',
};

export interface Occurrence {
  id: string;
  orderId: string;
  kind: OccurrenceKind;
  note: string;
  at: string;
}

export interface Receipt {
  id: string;
  orderId: string;
  orderCode: string;
  product: string;
  quantity: number;
  driver: string;
  vehicle: string;
  receiverName: string;
  receiverCpfMasked: string;
  relation: 'titular' | 'terceiro';
  authorization?: { authorizedBy: string; means: string };
  /** divergências revisadas e aceitas pelo motorista (titular) */
  reviewNotes: string[];
  notes: string;
  at: string;
  location?: { lat: number; lng: number; accuracy: number } | null;
  status: 'entregue';
}

export interface LogEvent {
  id: string;
  at: string;
  orderId?: string;
  text: string;
}

export type NotificationStatus = 'simulado' | 'na_fila' | 'enviando' | 'enviado' | 'aceito' | 'entregue' | 'lido' | 'incerto' | 'falhou' | 'bloqueado' | 'duplicado';
export interface NotificationLog {
  id: string;
  at: string;
  orderId: string;
  type: NotificationType;
  to: string;
  channel: 'local' | 'whatsapp-backend';
  status: NotificationStatus;
  detail?: string;
  remoteId?: string;
}

export interface LogisticsState {
  version: 1;
  seq: number;
  orders: Order[];
  route: Route | null;
  occurrences: Occurrence[];
  receipts: Receipt[];
  events: LogEvent[];
  notifications: NotificationLog[];
  /** CPFs completos — só em memória, nunca persistidos */
  cpfs: Record<string, string>;
  /** assinaturas (PNG data URL) — só em memória */
  signatures: Record<string, string>;
}
