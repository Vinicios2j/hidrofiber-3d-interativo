/**
 * Estado da demonstração de logística: reducer puro + persistência local de dados fictícios.
 * CPFs completos e assinaturas ficam só em memória (removidos ao salvar).
 */
import type { NotificationType } from './notifications.ts';
import { seedCpfs, seedState } from './seed.ts';
import type { Address, LogisticsState, NotificationLog, Occurrence, OccurrenceKind, Order, Receipt, Route, StopState } from './types.ts';
import { OCCURRENCE_LABEL } from './types.ts';
import { cepProblem, cpfProblem, maskCpf, normalizeName, normalizePhoneE164, onlyDigits, phoneProblem, UFS } from './validation.ts';

export const STORAGE_KEY = 'hf-logistica-demo-v1';

export interface OrderInput {
  product: string;
  quantity: number;
  seller: string;
  customerName: string;
  phone: string;
  cpf: string;
  cep: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  uf: string;
}
export type OrderField = keyof OrderInput;

export function validateOrder(i: OrderInput): Partial<Record<OrderField, string>> {
  const e: Partial<Record<OrderField, string>> = {};
  if (!i.product) e.product = 'Escolha o produto.';
  if (!Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 20) e.quantity = 'Quantidade entre 1 e 20.';
  if (!i.seller) e.seller = 'Escolha o vendedor responsável.';
  if (normalizeName(i.customerName).split(' ').filter(Boolean).length < 2) e.customerName = 'Informe nome e sobrenome.';
  const ph = phoneProblem(i.phone);
  if (ph) e.phone = ph;
  const cpf = cpfProblem(i.cpf);
  if (cpf) e.cpf = cpf;
  const cep = cepProblem(i.cep);
  if (cep) e.cep = cep;
  if (i.street.trim().length < 3) e.street = 'Informe a rua.';
  if (!i.number.trim()) e.number = 'Informe o número (ou S/N).';
  if (i.district.trim().length < 2) e.district = 'Informe o bairro.';
  if (i.city.trim().length < 2) e.city = 'Informe a cidade.';
  if (!UFS.includes(i.uf)) e.uf = 'Escolha a UF.';
  return e;
}

export interface ReceiptInput {
  receiverName: string;
  cpf: string;
  relation: 'titular' | 'terceiro';
  authorizedBy: string;
  authorizationMeans: string;
  notes: string;
  hasSignature: boolean;
  /** o motorista revisou e aceitou as divergências apontadas */
  reviewAcknowledged: boolean;
}

export interface ReceiptCheck {
  errors: Partial<Record<'receiverName' | 'cpf' | 'authorizedBy' | 'authorizationMeans' | 'signature' | 'review', string>>;
  /** divergências em relação ao cadastro: exigem revisão, não indicam fraude */
  divergences: string[];
}

/** Regras do comprovante. Nunca conclui titularidade ou autenticidade — só compara com o cadastro do pedido. */
export function checkReceipt(input: ReceiptInput, order: Order, cpfOnFile: string | undefined): ReceiptCheck {
  const errors: ReceiptCheck['errors'] = {};
  const divergences: string[] = [];
  if (normalizeName(input.receiverName).split(' ').filter(Boolean).length < 2) errors.receiverName = 'Informe nome e sobrenome do recebedor.';
  const cpfErr = cpfProblem(input.cpf);
  if (cpfErr) errors.cpf = cpfErr;
  if (!input.hasSignature) errors.signature = 'A assinatura é obrigatória.';
  if (input.relation === 'terceiro') {
    if (input.authorizedBy.trim().length < 3) errors.authorizedBy = 'Informe quem autorizou o recebimento.';
    if (input.authorizationMeans.trim().length < 3) errors.authorizationMeans = 'Descreva como a autorização foi dada.';
  } else if (!errors.receiverName && !errors.cpf) {
    if (normalizeName(input.receiverName) !== normalizeName(order.customer.name)) divergences.push('Nome do recebedor diferente do nome no pedido.');
    if (!cpfOnFile) divergences.push('CPF do cadastro não está disponível nesta sessão (mantido só em memória).');
    else if (onlyDigits(cpfOnFile) !== onlyDigits(input.cpf)) divergences.push('CPF informado diferente do CPF no pedido.');
    if (divergences.length && !input.reviewAcknowledged) errors.review = 'Há divergências com o cadastro: revise antes de concluir.';
  }
  return { errors, divergences };
}

export type LogisticsAction =
  | { type: 'order/create'; input: OrderInput; id: string; at: string; externalTest?: boolean; externalConsent?: boolean }
  | { type: 'order/confirm'; orderId: string; seller: string; at: string }
  | { type: 'route/create'; id: string; date: string; driver: string; vehicle: string; orderIds: string[]; at: string }
  | { type: 'route/move'; from: number; to: number }
  | { type: 'route/window'; orderId: string; window: string }
  | { type: 'route/confirm'; at: string }
  | { type: 'route/discard'; at: string }
  | { type: 'route/start'; at: string }
  | { type: 'route/next'; at: string }
  | { type: 'route/archive'; at: string }
  | { type: 'stop/navigate'; orderId: string; at: string; simulated: boolean; provider?: string }
  | { type: 'stop/arrive'; orderId: string; at: string; location: StopState['location'] }
  | { type: 'stop/delay'; orderId: string; at: string }
  | { type: 'stop/contact'; orderId: string; at: string; channel: 'ligação' | 'WhatsApp'; simulated: boolean }
  | { type: 'stop/occurrence'; occurrence: Occurrence }
  | { type: 'stop/complete'; receipt: Receipt; signature: string; cpfFull: string }
  | { type: 'notify/log'; entry: NotificationLog }
  | { type: 'notify/update'; id: string; patch: Partial<NotificationLog> }
  | { type: 'demo/reset' }
  | { type: 'state/replace'; state: LogisticsState };

let evSeq = 0;
const ev = (at: string, text: string, orderId?: string) => ({ id: `ev-${Date.parse(at) || 0}-${++evSeq}`, at, text, orderId });
const withEvent = (s: LogisticsState, at: string, text: string, orderId?: string): LogisticsState => ({ ...s, events: [ev(at, text, orderId), ...s.events].slice(0, 300) });
const setOrder = (s: LogisticsState, id: string, patch: Partial<Order>): LogisticsState => ({ ...s, orders: s.orders.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
const setStop = (r: Route, id: string, patch: Partial<StopState>): Route => ({ ...r, stops: { ...r.stops, [id]: { ...r.stops[id], ...patch } } });
const code = (s: LogisticsState, id: string) => s.orders.find((o) => o.id === id)?.code ?? id;

/** Índice da próxima parada sem desfecho a partir de `from`, ou -1. */
export function nextPendingIndex(r: Route, from = 0): number {
  for (let i = from; i < r.orderIds.length; i++) if (!r.stops[r.orderIds[i]]?.outcome) return i;
  for (let i = 0; i < from; i++) if (!r.stops[r.orderIds[i]]?.outcome) return i;
  return -1;
}

export function logisticsReducer(s: LogisticsState, a: LogisticsAction): LogisticsState {
  switch (a.type) {
    case 'order/create': {
      const i = a.input;
      const address: Address = { cep: onlyDigits(i.cep), street: i.street.trim(), number: i.number.trim(), complement: i.complement.trim(), district: i.district.trim(), city: i.city.trim(), uf: i.uf, demo: false };
      const order: Order = {
        id: a.id,
        code: `PED-${s.seq}`,
        createdAt: a.at,
        product: i.product,
        quantity: i.quantity,
        seller: i.seller,
        customer: { name: i.customerName.trim().replace(/\s+/g, ' '), phone: normalizePhoneE164(i.phone) ?? '', cpfMasked: maskCpf(i.cpf) },
        address,
        status: 'aguardando',
        addressReviewed: false,
        window: '',
        demo: false,
      };
      return withEvent({ ...s, seq: s.seq + 1, orders: [order, ...s.orders], cpfs: { ...s.cpfs, [a.id]: onlyDigits(i.cpf) } }, a.at, `Pedido ${order.code} cadastrado — aguardando confirmação do vendedor.`, a.id);
    }
    case 'order/confirm': {
      const o = s.orders.find((x) => x.id === a.orderId);
      if (!o || o.status !== 'aguardando') return s;
      return withEvent(setOrder(s, a.orderId, { status: 'confirmado', seller: a.seller, confirmedAt: a.at, addressReviewed: true }), a.at, `${a.seller} assumiu e confirmou a venda ${o.code} (endereço revisado).`, a.orderId);
    }
    case 'route/create': {
      if (s.route && s.route.status !== 'concluida') return s;
      const ids = a.orderIds.filter((id) => s.orders.find((o) => o.id === id)?.status === 'confirmado');
      if (!ids.length) return s;
      const route: Route = { id: a.id, date: a.date, driver: a.driver, vehicle: a.vehicle, orderIds: ids, status: 'rascunho', current: 0, stops: Object.fromEntries(ids.map((id) => [id, {}])) };
      return withEvent({ ...s, route }, a.at, `Roteiro de ${a.date} criado em rascunho com ${ids.length} parada(s).`);
    }
    case 'route/move': {
      const r = s.route;
      if (!r || r.status !== 'rascunho' || a.from === a.to || a.to < 0 || a.to >= r.orderIds.length || a.from < 0 || a.from >= r.orderIds.length) return s;
      const ids = [...r.orderIds];
      const [m] = ids.splice(a.from, 1);
      ids.splice(a.to, 0, m);
      return { ...s, route: { ...r, orderIds: ids } };
    }
    case 'route/window':
      if (!s.route || s.route.status === 'concluida') return s;
      return setOrder(s, a.orderId, { window: a.window.slice(0, 40) });
    case 'route/confirm': {
      const r = s.route;
      if (!r || r.status !== 'rascunho') return s;
      let n: LogisticsState = { ...s, route: { ...r, status: 'confirmada' } };
      for (const id of r.orderIds) n = setOrder(n, id, { status: 'expedicao' });
      return withEvent(n, a.at, `Roteiro confirmado: ${r.orderIds.map((id) => code(s, id)).join(' → ')} · ${r.driver} · ${r.vehicle}.`);
    }
    case 'route/discard': {
      const r = s.route;
      if (!r || r.status !== 'rascunho') return s;
      return withEvent({ ...s, route: null }, a.at, 'Rascunho de roteiro descartado.');
    }
    case 'route/start': {
      const r = s.route;
      if (!r || r.status !== 'confirmada') return s;
      let n: LogisticsState = { ...s, route: { ...r, status: 'em_andamento', startedAt: a.at, current: 0 } };
      for (const id of r.orderIds) n = setOrder(n, id, { status: 'em_rota' });
      return withEvent(n, a.at, `${r.driver} começou a rota (${r.orderIds.length} paradas).`);
    }
    case 'route/next': {
      const r = s.route;
      if (!r || r.status !== 'em_andamento') return s;
      const cur = r.orderIds[r.current];
      if (cur && !r.stops[cur]?.outcome) return s; // a parada atual precisa de desfecho
      const next = nextPendingIndex(r, r.current + 1);
      if (next === -1) return withEvent({ ...s, route: { ...r, status: 'concluida', finishedAt: a.at } }, a.at, 'Rota concluída: todas as paradas têm desfecho.');
      return withEvent({ ...s, route: { ...r, current: next } }, a.at, `Próxima entrega: ${code(s, r.orderIds[next])}.`, r.orderIds[next]);
    }
    case 'route/archive':
      if (!s.route || s.route.status !== 'concluida') return s;
      return withEvent({ ...s, route: null }, a.at, 'Roteiro concluído arquivado; expedição liberada para um novo roteiro.');
    case 'stop/navigate': {
      const r = s.route;
      if (!r || r.status !== 'em_andamento') return s;
      return withEvent({ ...s, route: setStop(r, a.orderId, { navigatedAt: a.at }) }, a.at, `${a.simulated ? 'Navegação simulada' : `Navegação aberta (${a.provider ?? 'waze'})`} para ${code(s, a.orderId)}.`, a.orderId);
    }
    case 'stop/arrive': {
      const r = s.route;
      if (!r || r.status !== 'em_andamento') return s;
      const loc = a.location ? ` (localização ±${Math.round(a.location.accuracy)} m registrada com permissão)` : '';
      return withEvent({ ...s, route: setStop(r, a.orderId, { arrivedAt: a.at, location: a.location }) }, a.at, `Chegada registrada em ${code(s, a.orderId)}${loc}.`, a.orderId);
    }
    case 'stop/delay': {
      const r = s.route;
      if (!r || r.status !== 'em_andamento') return s;
      return withEvent({ ...s, route: setStop(r, a.orderId, { delayedAt: a.at }) }, a.at, `Atraso informado em ${code(s, a.orderId)}.`, a.orderId);
    }
    case 'stop/contact':
      return withEvent(s, a.at, `${a.channel === 'ligação' ? 'Ligação' : 'WhatsApp'} para o cliente de ${code(s, a.orderId)}${a.simulated ? ' (simulado — demonstração)' : ''}.`, a.orderId);
    case 'stop/occurrence': {
      const o = a.occurrence;
      let n: LogisticsState = { ...s, occurrences: [o, ...s.occurrences] };
      const text = `Ocorrência em ${code(s, o.orderId)}: ${OCCURRENCE_LABEL[o.kind]}${o.note ? ` — ${o.note}` : ''}.`;
      if (o.kind !== 'observacao' && n.route) {
        n = setOrder(n, o.orderId, { status: 'ocorrencia' });
        n = { ...n, route: setStop(n.route!, o.orderId, { outcome: 'ocorrencia' }) };
      }
      return withEvent(n, o.at, text, o.orderId);
    }
    case 'stop/complete': {
      const rc = a.receipt;
      if (!s.route || s.route.stops[rc.orderId]?.outcome) return s;
      let n = setOrder(s, rc.orderId, { status: 'entregue' });
      n = { ...n, receipts: [rc, ...n.receipts], signatures: { ...n.signatures, [rc.id]: a.signature }, route: setStop(n.route!, rc.orderId, { outcome: 'entregue' }) };
      void a.cpfFull; // o CPF do recebedor não é guardado: só a versão mascarada no comprovante
      return withEvent(n, rc.at, `Entrega ${rc.orderCode} concluída — recebido por ${rc.relation === 'titular' ? 'titular' : 'terceiro autorizado'}; comprovante ${rc.id.slice(0, 8)}.`, rc.orderId);
    }
    case 'notify/log':
      return { ...s, notifications: [a.entry, ...s.notifications].slice(0, 300) };
    case 'notify/update':
      return { ...s, notifications: s.notifications.map((n) => (n.id === a.id ? { ...n, ...a.patch } : n)) };
    case 'demo/reset':
      return seedState();
    case 'state/replace':
      return a.state;
  }
}

/** Dados que podem ir para o armazenamento local: sem CPF completo e sem assinatura. */
export function serialize(s: LogisticsState): string {
  const safe = { ...s, cpfs: {}, signatures: {} };
  return JSON.stringify(safe);
}

export function deserialize(raw: string | null): LogisticsState | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as LogisticsState;
    if (p?.version !== 1 || !Array.isArray(p.orders)) return null;
    // CPFs fictícios do seed voltam do código; os digitados pelo usuário não sobrevivem ao recarregamento
    const seeds = seedCpfs();
    const cpfs = Object.fromEntries(p.orders.filter((o) => seeds[o.id]).map((o) => [o.id, seeds[o.id]]));
    return { ...p, cpfs, signatures: {} };
  } catch {
    return null;
  }
}

export function loadState(storage: Pick<Storage, 'getItem'> | undefined): LogisticsState {
  try {
    return deserialize(storage?.getItem(STORAGE_KEY) ?? null) ?? seedState();
  } catch {
    return seedState();
  }
}

export interface DashboardCounts {
  pendentes: number;
  emRota: number;
  concluidas: number;
  ocorrencias: number;
  total: number;
  routeProgress: number;
}

export function dashboard(s: LogisticsState): DashboardCounts {
  const c = { pendentes: 0, emRota: 0, concluidas: 0, ocorrencias: 0 };
  for (const o of s.orders) {
    if (o.status === 'em_rota') c.emRota++;
    else if (o.status === 'entregue') c.concluidas++;
    else if (o.status === 'ocorrencia') c.ocorrencias++;
    else c.pendentes++;
  }
  const r = s.route;
  const done = r ? r.orderIds.filter((id) => r.stops[id]?.outcome).length : 0;
  return { ...c, total: s.orders.length, routeProgress: r && r.orderIds.length ? done / r.orderIds.length : 0 };
}

/** Chave de duplicidade de notificação (mesmo pedido + tipo não é reenviado automaticamente). */
export const notificationKey = (type: NotificationType, orderId: string) => `${type}:${orderId}`;

export function alreadyNotified(s: LogisticsState, type: NotificationType, orderId: string): boolean {
  return s.notifications.some((n) => n.type === type && n.orderId === orderId && n.status !== 'falhou' && n.status !== 'bloqueado' && n.status !== 'duplicado');
}

export type { OccurrenceKind };
