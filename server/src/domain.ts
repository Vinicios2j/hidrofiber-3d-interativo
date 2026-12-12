/**
 * Domínio de logística no servidor (fonte de verdade).
 * Cada comando roda numa transação que grava o estado, o evento de negócio e, quando cabe, a linha do outbox
 * da notificação. O despachante do outbox transforma essas linhas em mensagens da fila (idempotente).
 */
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { renderTemplate, type NotificationType } from '../../src/logistics/notifications.ts';
import { DRIVERS, seedCpfs, seedOrders, VEHICLES } from '../../src/logistics/seed.ts';
import { checkReceipt, validateOrder, type OrderInput } from '../../src/logistics/store.ts';
import type { LogEvent, NotificationLog, Occurrence, OccurrenceKind, Order, OrderStatus, Receipt, Route } from '../../src/logistics/types.ts';
import { OCCURRENCE_LABEL } from '../../src/logistics/types.ts';
import { maskCpf, normalizePhoneE164, onlyDigits } from '../../src/logistics/validation.ts';
import { nextCounter, tx, type Db } from './db.ts';
import type { MessageQueue } from './queue.ts';
import { txWithQueue } from './queue.ts';
import type { Secrets } from './secure.ts';

export type Role = 'admin' | 'expedicao' | 'motorista';
export interface Actor {
  id: string;
  name: string;
  role: Role;
  driverId: string | null;
}

export class DomainError extends Error {
  readonly status: number;
  readonly fields?: Record<string, string>;
  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}
const bad = (m: string, fields?: Record<string, string>) => new DomainError(400, m, fields);
const forbidden = (m = 'sem permissão para esta ação') => new DomainError(403, m);
const notFound = (m = 'não encontrado') => new DomainError(404, m);
const conflict = (m: string) => new DomainError(409, m);

export interface RouteView extends Route {
  driverId: string;
  vehicleId: string;
}
export interface Snapshot {
  orders: (Order & { externalOk: boolean })[];
  route: RouteView | null;
  routes: RouteView[];
  occurrences: Occurrence[];
  receipts: (Receipt & { signatureAvailable: boolean })[];
  events: LogEvent[];
  notifications: NotificationLog[];
  drivers: { id: string; name: string }[];
  vehicles: { id: string; label: string }[];
  version: number;
}

const OCC: OccurrenceKind[] = ['cliente_ausente', 'endereco_incorreto', 'entrega_recusada', 'reagendamento', 'observacao'];
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const MAX_SIGNATURE = 400_000;

type Row = Record<string, unknown>;

export class Logistics extends EventEmitter {
  private readonly db: Db;
  private readonly secrets: Secrets;
  private readonly queue: MessageQueue;
  private readonly now: () => number;
  private readonly company: string;
  private version = 1;

  constructor(o: { db: Db; secrets: Secrets; queue: MessageQueue; now?: () => number; company?: string }) {
    super();
    this.db = o.db;
    this.secrets = o.secrets;
    this.queue = o.queue;
    this.now = o.now ?? Date.now;
    this.company = o.company ?? 'Hidro Fiber (demonstração)';
    if (!(this.db.prepare('SELECT COUNT(*) n FROM drivers').get() as { n: number }).n) this.seed();
    this.dispatchOutbox();
  }

  private iso() {
    return new Date(this.now()).toISOString();
  }

  // ---------------- seed (dados fictícios, marcados demo=1) ----------------
  seed(): void {
    tx(this.db, () => {
      const at = this.iso();
      DRIVERS.forEach((name, i) => this.db.prepare('INSERT OR IGNORE INTO drivers (id, name, demo) VALUES (?, ?, 1)').run(`drv-${i + 1}`, name));
      VEHICLES.forEach((label, i) => this.db.prepare('INSERT OR IGNORE INTO vehicles (id, label, demo) VALUES (?, ?, 1)').run(`veh-${i + 1}`, label));
      const cpfs = seedCpfs();
      for (const o of seedOrders()) {
        const cid = `cust-${o.id}`;
        this.db
          .prepare('INSERT INTO customers (id, name, phone, cpf_hmac, cpf_masked, demo, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)')
          .run(cid, o.customer.name, o.customer.phone, this.secrets.hmac(cpfs[o.id]), o.customer.cpfMasked, o.createdAt);
        const a = o.address;
        this.db
          .prepare(
            `INSERT INTO orders (id, code, customer_id, product, quantity, seller, status, cep, street, number, complement, district, city, uf,
              address_demo, address_reviewed, delivery_window, demo, external_ok, created_at, confirmed_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1, 0, ?, ?, ?)`,
          )
          .run(o.id, o.code, cid, o.product, o.quantity, o.seller, o.status, a.cep, a.street, a.number, a.complement, a.district, a.city, a.uf, o.addressReviewed ? 1 : 0, o.window, o.createdAt, o.confirmedAt ?? null, at);
      }
      this.db.prepare('INSERT INTO counters (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = MAX(value, excluded.value)').run('order', 1005);
      this.event(null, 'sistema', 'seed', 'Dados fictícios de demonstração carregados.');
    });
  }

  /** Restaura os dados fictícios. Pedidos reais de teste (demo=0) e o histórico de mensagens são mantidos. */
  resetDemo(actor: Actor): void {
    if (actor.role !== 'admin') throw forbidden();
    tx(this.db, () => {
      const demoRoutes = (this.db.prepare(`SELECT id FROM routes r WHERE NOT EXISTS (SELECT 1 FROM route_stops s JOIN orders o ON o.id = s.order_id WHERE s.route_id = r.id AND o.demo = 0)`).all() as Row[]).map((r) => r.id as string);
      for (const id of demoRoutes) this.db.prepare('DELETE FROM routes WHERE id = ?').run(id);
      this.db.exec(`DELETE FROM route_stops WHERE order_id IN (SELECT id FROM orders WHERE demo = 1)`);
      this.db.exec(`DELETE FROM receipts WHERE order_id IN (SELECT id FROM orders WHERE demo = 1)`);
      this.db.exec(`DELETE FROM occurrences WHERE order_id IN (SELECT id FROM orders WHERE demo = 1)`);
      this.db.exec(`DELETE FROM events WHERE order_id IN (SELECT id FROM orders WHERE demo = 1) OR order_id IS NULL`);
      this.db.exec(`DELETE FROM orders WHERE demo = 1`);
      this.db.exec(`DELETE FROM customers WHERE demo = 1`);
      this.seed();
      this.event(null, actor.name, 'reset', 'Dados de demonstração restaurados.');
    });
    this.changed();
  }

  // ---------------- infraestrutura ----------------
  private event(orderId: string | null, actor: string, kind: string, text: string) {
    this.db.prepare('INSERT INTO events (at, order_id, actor, kind, text) VALUES (?, ?, ?, ?, ?)').run(this.iso(), orderId, actor, kind, text);
  }
  private outbox(type: NotificationType, orderId: string, extra: Record<string, unknown> = {}) {
    this.db.prepare('INSERT INTO outbox (topic, payload, created_at) VALUES (?, ?, ?)').run('notify', JSON.stringify({ type, orderId, ...extra }), this.iso());
  }
  private changed() {
    this.version++;
    this.emit('changed', this.version);
    this.dispatchOutbox();
  }
  private run<T>(fn: () => T): T {
    const r = tx(this.db, fn);
    this.changed();
    return r;
  }

  /** Outbox → fila. Idempotente: a chave de duplicidade da fila impede mensagens repetidas. */
  dispatchOutbox(): number {
    const rows = this.db.prepare('SELECT * FROM outbox WHERE processed_at IS NULL ORDER BY id LIMIT 200').all() as Row[];
    if (!rows.length) return 0;
    txWithQueue(this.db, this.queue, () => {
      for (const r of rows) {
        let err: string | null = null;
        try {
          const p = JSON.parse(r.payload as string) as { type: NotificationType; orderId: string };
          this.notify(p.type, p.orderId);
        } catch (e) {
          err = (e as Error).message;
        }
        this.db.prepare('UPDATE outbox SET processed_at = ?, error = ? WHERE id = ?').run(this.iso(), err, r.id as number);
      }
    });
    this.emit('changed', ++this.version);
    return rows.length;
  }

  private notify(type: NotificationType, orderId: string) {
    const s = this.queue.getSettings();
    if (!s.enabled[type]) return;
    const o = this.orderRow(orderId);
    if (!o) return;
    const route = this.db
      .prepare(`SELECT d.name FROM route_stops s JOIN routes r ON r.id = s.route_id JOIN drivers d ON d.id = r.driver_id WHERE s.order_id = ? ORDER BY r.created_at DESC LIMIT 1`)
      .get(orderId) as Row | undefined;
    const text = renderTemplate(s.templates[type], {
      cliente: String(o.customer_name).split(' ')[0],
      pedido: String(o.code),
      produto: String(o.product),
      previsao: String(o.delivery_window ?? ''),
      motorista: String(route?.name ?? ''),
      empresa: this.company,
    }).slice(0, 1500);
    this.queue.enqueue({
      key: `${type}:${orderId}:${o.phone}`,
      kind: type,
      orderId,
      orderCode: String(o.code),
      to: String(o.phone),
      text,
      block: o.demo ? 'Pedido fictício de demonstração: nunca recebe mensagem real.' : !o.external_ok ? 'Pedido sem autorização de teste real.' : null,
    });
  }

  // ---------------- leitura ----------------
  private orderRow(id: string): Row | undefined {
    return this.db.prepare('SELECT o.*, c.name customer_name, c.phone, c.cpf_masked, c.cpf_hmac FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = ?').get(id) as Row | undefined;
  }
  private toOrder(r: Row): Order & { externalOk: boolean } {
    return {
      id: r.id as string,
      code: r.code as string,
      createdAt: r.created_at as string,
      product: r.product as string,
      quantity: r.quantity as number,
      seller: (r.seller as string) ?? null,
      customer: { name: r.customer_name as string, phone: r.phone as string, cpfMasked: r.cpf_masked as string },
      address: { cep: r.cep as string, street: r.street as string, number: r.number as string, complement: r.complement as string, district: r.district as string, city: r.city as string, uf: r.uf as string, demo: !!r.address_demo },
      status: r.status as OrderStatus,
      confirmedAt: (r.confirmed_at as string) ?? undefined,
      addressReviewed: !!r.address_reviewed,
      window: (r.delivery_window as string) ?? '',
      demo: !!r.demo,
      externalOk: !!r.external_ok,
    };
  }
  private routeView(r: Row): RouteView {
    const stops = this.db.prepare('SELECT * FROM route_stops WHERE route_id = ? ORDER BY position').all(r.id as string) as Row[];
    const d = this.db.prepare('SELECT name FROM drivers WHERE id = ?').get(r.driver_id as string) as Row;
    const v = this.db.prepare('SELECT label FROM vehicles WHERE id = ?').get(r.vehicle_id as string) as Row;
    return {
      id: r.id as string,
      date: r.route_date as string,
      driver: d?.name as string,
      vehicle: v?.label as string,
      driverId: r.driver_id as string,
      vehicleId: r.vehicle_id as string,
      orderIds: stops.map((s) => s.order_id as string),
      status: r.status === 'arquivada' ? 'concluida' : (r.status as Route['status']),
      current: r.current_index as number,
      startedAt: (r.started_at as string) ?? undefined,
      finishedAt: (r.finished_at as string) ?? undefined,
      stops: Object.fromEntries(
        stops.map((s) => [
          s.order_id as string,
          {
            navigatedAt: (s.navigated_at as string) ?? undefined,
            arrivedAt: (s.arrived_at as string) ?? undefined,
            delayedAt: (s.delayed_at as string) ?? undefined,
            location: s.lat != null ? { lat: s.lat as number, lng: s.lng as number, accuracy: s.accuracy as number } : null,
            outcome: (s.outcome as 'entregue' | 'ocorrencia') ?? undefined,
          },
        ]),
      ),
    };
  }

  snapshot(actor: Actor): Snapshot {
    const routeRows = this.db.prepare("SELECT * FROM routes WHERE status != 'arquivada' ORDER BY created_at DESC").all() as Row[];
    let routes = routeRows.map((r) => this.routeView(r));
    let orders = (this.db.prepare('SELECT o.*, c.name customer_name, c.phone, c.cpf_masked FROM orders o JOIN customers c ON c.id = o.customer_id ORDER BY o.created_at DESC, o.code DESC LIMIT 500').all() as Row[]).map((r) =>
      this.toOrder(r),
    );
    if (actor.role === 'motorista') {
      routes = routes.filter((r) => r.driverId === actor.driverId);
      const mine = new Set(routes.flatMap((r) => r.orderIds));
      orders = orders.filter((o) => mine.has(o.id));
    }
    const ids = new Set(orders.map((o) => o.id));
    const occurrences = (this.db.prepare('SELECT * FROM occurrences ORDER BY at DESC LIMIT 300').all() as Row[])
      .filter((r) => ids.has(r.order_id as string))
      .map((r) => ({ id: r.id as string, orderId: r.order_id as string, kind: r.kind as OccurrenceKind, note: r.note as string, at: r.at as string }));
    const receipts = (this.db.prepare('SELECT * FROM receipts ORDER BY at DESC LIMIT 300').all() as Row[]).filter((r) => ids.has(r.order_id as string)).map((r) => this.toReceipt(r));
    const events = (this.db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT 300').all() as Row[])
      .filter((r) => actor.role !== 'motorista' || (r.order_id && ids.has(r.order_id as string)))
      .map((r) => ({ id: `ev-${r.id}`, at: r.at as string, orderId: (r.order_id as string) ?? undefined, text: r.text as string }));
    const notifications: NotificationLog[] =
      actor.role === 'motorista'
        ? []
        : this.queue
            .list(300)
            .filter((m) => m.kind !== 'teste' && m.orderId)
            .map((m) => ({
              id: m.id,
              at: m.createdAt,
              orderId: m.orderId!,
              type: m.kind as NotificationType,
              to: m.to,
              channel: 'whatsapp-backend',
              status: m.status as NotificationLog['status'],
              detail: m.error ?? (m.mode === 'real' ? 'modo real' : 'modo demonstração do backend'),
              remoteId: m.id,
            }));
    const drivers = (this.db.prepare('SELECT id, name FROM drivers ORDER BY name').all() as Row[]).map((r) => ({ id: r.id as string, name: r.name as string }));
    const vehicles = (this.db.prepare('SELECT id, label FROM vehicles ORDER BY label').all() as Row[]).map((r) => ({ id: r.id as string, label: r.label as string }));
    const active = actor.role === 'motorista' ? null : (routes[0] ?? null);
    return { orders, route: active, routes, occurrences, receipts, events, notifications, drivers, vehicles, version: this.version };
  }

  private toReceipt(r: Row): Receipt & { signatureAvailable: boolean } {
    const o = this.orderRow(r.order_id as string)!;
    return {
      id: r.id as string,
      orderId: r.order_id as string,
      orderCode: o.code as string,
      product: o.product as string,
      quantity: o.quantity as number,
      driver: r.driver_name as string,
      vehicle: r.vehicle_label as string,
      receiverName: r.receiver_name as string,
      receiverCpfMasked: r.receiver_cpf_masked as string,
      relation: r.relation as 'titular' | 'terceiro',
      authorization: r.relation === 'terceiro' ? { authorizedBy: r.authorized_by as string, means: r.authorization_means as string } : undefined,
      reviewNotes: JSON.parse(r.review_notes as string) as string[],
      notes: r.notes as string,
      at: r.at as string,
      location: r.lat != null ? { lat: r.lat as number, lng: r.lng as number, accuracy: r.accuracy as number } : null,
      status: 'entregue',
      signatureAvailable: !!r.signature_enc,
    };
  }

  /** Assinatura decifrada (data URL). Só administração/expedição ou o motorista da rota. */
  signature(actor: Actor, receiptId: string): string {
    const r = this.db.prepare('SELECT * FROM receipts WHERE id = ?').get(receiptId) as Row | undefined;
    if (!r) throw notFound('comprovante não encontrado');
    if (actor.role === 'motorista') {
      const route = this.db.prepare('SELECT driver_id FROM routes WHERE id = ?').get(r.route_id as string) as Row | undefined;
      if (route?.driver_id !== actor.driverId) throw forbidden();
    }
    if (!r.signature_enc) throw new DomainError(410, 'assinatura removida pela política de retenção');
    return this.secrets.decrypt(Buffer.from(r.signature_enc as Uint8Array)).toString('utf8');
  }

  /** Política de retenção: apaga assinaturas mais antigas que `days`. */
  purgeSignatures(days: number): number {
    const cutoff = new Date(this.now() - days * 86400_000).toISOString();
    const r = this.db.prepare('UPDATE receipts SET signature_enc = NULL, signature_purged_at = ? WHERE signature_enc IS NOT NULL AND at < ?').run(this.iso(), cutoff);
    return Number(r.changes);
  }

  // ---------------- comandos: vendas ----------------
  createOrder(actor: Actor, body: Record<string, unknown>): Order {
    if (actor.role === 'motorista') throw forbidden();
    const input: OrderInput = {
      product: str(body.product, 120),
      quantity: Number(body.quantity),
      seller: str(body.seller, 80),
      customerName: str(body.customerName, 120),
      phone: str(body.phone, 30),
      cpf: str(body.cpf, 20),
      cep: str(body.cep, 12),
      street: str(body.street, 120),
      number: str(body.number, 20),
      complement: str(body.complement, 80),
      district: str(body.district, 80),
      city: str(body.city, 80),
      uf: str(body.uf, 2),
    };
    const errors = validateOrder(input);
    if (Object.keys(errors).length) throw bad('Dados do pedido inválidos.', errors as Record<string, string>);
    const externalOk = body.externalTest === true;
    if (externalOk && actor.role !== 'admin') throw forbidden('Só o administrador marca pedido de teste real.');
    if (externalOk && body.externalConsent !== true) throw bad('Confirme que tem autorização do titular do telefone e do endereço para o teste real.');
    // id do cliente (UUID) torna a criação idempotente: reenviar a mesma requisição não duplica o pedido
    const given = str(body.id, 36);
    const id = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(given) ? given.toLowerCase() : randomUUID();
    const existing = this.orderRow(id);
    if (existing) return this.toOrder(existing);
    const at = this.iso();
    return this.run(() => {
      const seq = nextCounter(this.db, 'order', 1005);
      const code = `PED-${seq}`;
      const cid = randomUUID();
      const cpf = onlyDigits(input.cpf);
      this.db
        .prepare('INSERT INTO customers (id, name, phone, cpf_hmac, cpf_masked, demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(cid, input.customerName.replace(/\s+/g, ' '), normalizePhoneE164(input.phone) ?? '', this.secrets.hmac(cpf), maskCpf(cpf), externalOk ? 0 : 1, at);
      this.db
        .prepare(
          `INSERT INTO orders (id, code, customer_id, product, quantity, seller, status, cep, street, number, complement, district, city, uf,
            address_demo, address_reviewed, delivery_window, demo, external_ok, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'aguardando', ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?, ?, ?, ?)`,
        )
        .run(id, code, cid, input.product, input.quantity, input.seller, onlyDigits(input.cep), input.street, input.number, input.complement, input.district, input.city, input.uf,
          externalOk ? 0 : 1, externalOk ? 0 : 1, externalOk ? 1 : 0, actor.id, at, at);
      this.event(id, actor.name, 'order.created', `Pedido ${code} cadastrado${externalOk ? ' (teste real autorizado)' : ''} — aguardando confirmação do vendedor.`);
      return this.toOrder(this.orderRow(id)!);
    });
  }

  confirmOrder(actor: Actor, orderId: string, body: Record<string, unknown>): void {
    if (actor.role === 'motorista') throw forbidden();
    const seller = str(body.seller, 80);
    if (!seller) throw bad('Escolha o vendedor que assume.');
    if (body.addressReviewed !== true || body.saleConfirmed !== true) throw bad('Confirme a revisão do endereço e a venda.');
    this.run(() => {
      const o = this.orderRow(orderId);
      if (!o) throw notFound('pedido não encontrado');
      if (o.status !== 'aguardando') throw conflict('Este pedido já foi confirmado.');
      this.db.prepare("UPDATE orders SET status = 'confirmado', seller = ?, confirmed_at = ?, address_reviewed = 1, updated_at = ? WHERE id = ?").run(seller, this.iso(), this.iso(), orderId);
      this.event(orderId, actor.name, 'order.confirmed', `${seller} assumiu e confirmou a venda ${o.code} (endereço revisado).`);
      this.outbox('pedido_confirmado', orderId);
    });
  }

  // ---------------- comandos: expedição ----------------
  createRoute(actor: Actor, body: Record<string, unknown>): RouteView {
    if (actor.role === 'motorista') throw forbidden();
    const date = str(body.date, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad('Data inválida.');
    const driverId = str(body.driverId, 40);
    const vehicleId = str(body.vehicleId, 40);
    if (!this.db.prepare('SELECT 1 FROM drivers WHERE id = ?').get(driverId)) throw bad('Motorista inválido.');
    if (!this.db.prepare('SELECT 1 FROM vehicles WHERE id = ?').get(vehicleId)) throw bad('Veículo inválido.');
    const ids = Array.isArray(body.orderIds) ? body.orderIds.map((x) => str(x, 64)).filter(Boolean) : [];
    if (!ids.length || ids.length > 30 || new Set(ids).size !== ids.length) throw bad('Lista de paradas inválida.');
    const windows = (body.windows && typeof body.windows === 'object' ? body.windows : {}) as Record<string, unknown>;
    if (body.reviewed !== true) throw bad('Revise a ordem, o motorista, o veículo e as janelas antes de confirmar.');
    const id = randomUUID();
    return this.run(() => {
      for (const oid of ids) {
        const o = this.orderRow(oid);
        if (!o) throw bad(`Pedido ${oid} não existe.`);
        if (o.status !== 'confirmado') throw conflict(`O pedido ${o.code} não está confirmado (ou já está em outro roteiro).`);
      }
      const at = this.iso();
      this.db.prepare("INSERT INTO routes (id, route_date, driver_id, vehicle_id, status, current_index, created_at) VALUES (?, ?, ?, ?, 'confirmada', 0, ?)").run(id, date, driverId, vehicleId, at);
      ids.forEach((oid, i) => {
        this.db.prepare('INSERT INTO route_stops (route_id, order_id, position) VALUES (?, ?, ?)').run(id, oid, i);
        this.db.prepare("UPDATE orders SET status = 'expedicao', delivery_window = ?, updated_at = ? WHERE id = ?").run(str(windows[oid], 40), at, oid);
      });
      const codes = ids.map((oid) => this.orderRow(oid)!.code).join(' → ');
      const r = this.routeView(this.db.prepare('SELECT * FROM routes WHERE id = ?').get(id) as Row);
      this.event(null, actor.name, 'route.confirmed', `Roteiro de ${date} confirmado: ${codes} · ${r.driver} · ${r.vehicle}.`);
      return r;
    });
  }

  private routeFor(actor: Actor, routeId: string): Row {
    const r = this.db.prepare('SELECT * FROM routes WHERE id = ?').get(routeId) as Row | undefined;
    if (!r) throw notFound('rota não encontrada');
    if (actor.role === 'expedicao') throw forbidden('Ações de rota são do motorista (ou do administrador).');
    if (actor.role === 'motorista' && r.driver_id !== actor.driverId) throw forbidden('Esta rota não está atribuída a você.');
    return r;
  }
  private stopFor(actor: Actor, routeId: string, orderId: string): { r: Row; s: Row; o: Row } {
    const r = this.routeFor(actor, routeId);
    if (r.status !== 'em_andamento') throw conflict('A rota não está em andamento.');
    const s = this.db.prepare('SELECT * FROM route_stops WHERE route_id = ? AND order_id = ?').get(routeId, orderId) as Row | undefined;
    if (!s) throw notFound('parada não encontrada nesta rota');
    return { r, s, o: this.orderRow(orderId)! };
  }

  startRoute(actor: Actor, routeId: string): void {
    this.run(() => {
      const r = this.routeFor(actor, routeId);
      if (r.status !== 'confirmada') throw conflict('A rota já foi iniciada ou concluída.');
      const at = this.iso();
      const stops = this.db.prepare('SELECT order_id FROM route_stops WHERE route_id = ? ORDER BY position').all(routeId) as Row[];
      this.db.prepare("UPDATE routes SET status = 'em_andamento', started_at = ?, current_index = 0, version = version + 1 WHERE id = ?").run(at, routeId);
      for (const s of stops) {
        this.db.prepare("UPDATE orders SET status = 'em_rota', updated_at = ? WHERE id = ?").run(at, s.order_id as string);
        this.outbox('saiu_para_entrega', s.order_id as string);
      }
      if (stops[0]) this.outbox('previsao_chegada', stops[0].order_id as string);
      this.event(null, actor.name, 'route.started', `${actor.name} começou a rota (${stops.length} paradas).`);
    });
  }

  nextStop(actor: Actor, routeId: string): void {
    this.run(() => {
      const r = this.routeFor(actor, routeId);
      if (r.status !== 'em_andamento') throw conflict('A rota não está em andamento.');
      const v = this.routeView(r);
      const cur = v.orderIds[v.current];
      if (cur && !v.stops[cur]?.outcome) throw conflict('Registre a entrega ou uma ocorrência antes de seguir.');
      let next = -1;
      for (let i = 1; i <= v.orderIds.length; i++) {
        const k = (v.current + i) % v.orderIds.length;
        if (!v.stops[v.orderIds[k]]?.outcome) {
          next = k;
          break;
        }
      }
      if (next === -1) {
        this.db.prepare("UPDATE routes SET status = 'concluida', finished_at = ?, version = version + 1 WHERE id = ?").run(this.iso(), routeId);
        this.event(null, actor.name, 'route.finished', 'Rota concluída: todas as paradas têm desfecho.');
        return;
      }
      this.db.prepare('UPDATE routes SET current_index = ?, version = version + 1 WHERE id = ?').run(next, routeId);
      const oid = v.orderIds[next];
      this.event(oid, actor.name, 'route.next', `Próxima entrega: ${this.orderRow(oid)!.code}.`);
      this.outbox('previsao_chegada', oid);
    });
  }

  archiveRoute(actor: Actor, routeId: string): void {
    if (actor.role === 'motorista') throw forbidden();
    this.run(() => {
      const r = this.db.prepare('SELECT * FROM routes WHERE id = ?').get(routeId) as Row | undefined;
      if (!r) throw notFound('rota não encontrada');
      if (r.status !== 'concluida') throw conflict('Só rotas concluídas podem ser arquivadas.');
      this.db.prepare("UPDATE routes SET status = 'arquivada', version = version + 1 WHERE id = ?").run(routeId);
      this.event(null, actor.name, 'route.archived', 'Roteiro concluído arquivado; expedição liberada para um novo roteiro.');
    });
  }

  // ---------------- comandos: motorista ----------------
  navigate(actor: Actor, routeId: string, orderId: string, body: Record<string, unknown>): void {
    const provider = str(body.provider, 20) || 'waze';
    const simulated = body.simulated !== false;
    this.run(() => {
      const { o } = this.stopFor(actor, routeId, orderId);
      if (!simulated && (o.demo || !o.external_ok)) throw forbidden('Endereço fictício ou sem autorização de teste: só navegação simulada.');
      this.db.prepare('UPDATE route_stops SET navigated_at = ? WHERE route_id = ? AND order_id = ?').run(this.iso(), routeId, orderId);
      this.event(orderId, actor.name, 'stop.navigate', `${simulated ? 'Navegação simulada' : `Navegação aberta (${provider})`} para ${o.code}.`);
      this.outbox('motorista_a_caminho', orderId);
    });
  }

  arrive(actor: Actor, routeId: string, orderId: string, body: Record<string, unknown>): void {
    const loc = body.location as Record<string, unknown> | null | undefined;
    let location: { lat: number; lng: number; accuracy: number } | null = null;
    if (loc && typeof loc === 'object') {
      const lat = Number(loc.lat), lng = Number(loc.lng), accuracy = Number(loc.accuracy);
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && accuracy >= 0 && accuracy < 100000)) throw bad('Localização inválida.');
      location = { lat, lng, accuracy };
    }
    this.run(() => {
      const { o, s } = this.stopFor(actor, routeId, orderId);
      if (s.outcome) throw conflict('Esta parada já tem desfecho.');
      this.db
        .prepare('UPDATE route_stops SET arrived_at = ?, lat = ?, lng = ?, accuracy = ? WHERE route_id = ? AND order_id = ?')
        .run(this.iso(), location?.lat ?? null, location?.lng ?? null, location?.accuracy ?? null, routeId, orderId);
      this.event(orderId, actor.name, 'stop.arrived', `Chegada registrada em ${o.code}${location ? ` (localização ±${Math.round(location.accuracy)} m registrada com permissão)` : ''}.`);
      this.outbox('motorista_chegou', orderId);
    });
  }

  delay(actor: Actor, routeId: string, orderId: string): void {
    this.run(() => {
      const { o } = this.stopFor(actor, routeId, orderId);
      this.db.prepare('UPDATE route_stops SET delayed_at = ? WHERE route_id = ? AND order_id = ?').run(this.iso(), routeId, orderId);
      this.event(orderId, actor.name, 'stop.delay', `Atraso informado em ${o.code}.`);
      this.outbox('atraso_entrega', orderId);
    });
  }

  contact(actor: Actor, routeId: string, orderId: string, body: Record<string, unknown>): void {
    const channel = body.channel === 'whatsapp' ? 'WhatsApp' : 'Ligação';
    const simulated = body.simulated !== false;
    this.run(() => {
      const { o } = this.stopFor(actor, routeId, orderId);
      if (!simulated && (o.demo || !o.external_ok)) throw forbidden('Telefone fictício ou sem autorização de teste: contato só simulado.');
      this.event(orderId, actor.name, 'stop.contact', `${channel} para o cliente de ${o.code}${simulated ? ' (simulado — demonstração)' : ' (pedido de teste autorizado)'}.`);
    });
  }

  occurrence(actor: Actor, routeId: string, orderId: string, body: Record<string, unknown>): void {
    const kind = str(body.kind, 30) as OccurrenceKind;
    if (!OCC.includes(kind)) throw bad('Tipo de ocorrência inválido.');
    const note = str(body.note, 500);
    if ((kind === 'observacao' || kind === 'reagendamento') && !note) throw bad('Descreva a observação ou o reagendamento.');
    this.run(() => {
      const { o, s } = this.stopFor(actor, routeId, orderId);
      if (s.outcome && kind !== 'observacao') throw conflict('Esta parada já tem desfecho.');
      const at = this.iso();
      this.db.prepare('INSERT INTO occurrences (id, order_id, kind, note, created_by, at) VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), orderId, kind, note, actor.id, at);
      if (kind !== 'observacao') {
        this.db.prepare("UPDATE orders SET status = 'ocorrencia', updated_at = ? WHERE id = ?").run(at, orderId);
        this.db.prepare("UPDATE route_stops SET outcome = 'ocorrencia' WHERE route_id = ? AND order_id = ?").run(routeId, orderId);
      }
      this.event(orderId, actor.name, 'stop.occurrence', `Ocorrência em ${o.code}: ${OCCURRENCE_LABEL[kind]}${note ? ` — ${note}` : ''}.`);
    });
  }

  /** Conclui a entrega com comprovante. Valida tudo de novo no servidor; nunca afirma identidade oficial. */
  complete(actor: Actor, routeId: string, orderId: string, body: Record<string, unknown>): { receipt: Receipt; divergences: string[] } {
    const signature = typeof body.signature === 'string' ? body.signature : '';
    const hasSignature = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(signature) && signature.length > 200 && signature.length < MAX_SIGNATURE;
    const relation = body.relation === 'terceiro' ? 'terceiro' : 'titular';
    const input = {
      receiverName: str(body.receiverName, 120),
      cpf: str(body.cpf, 20),
      relation: relation as 'titular' | 'terceiro',
      authorizedBy: str(body.authorizedBy, 120),
      authorizationMeans: str(body.authorizationMeans, 200),
      notes: str(body.notes, 500),
      hasSignature,
      reviewAcknowledged: body.reviewAcknowledged === true,
    };
    if (body.confirmed !== true) throw bad('Confirme que o recebedor conferiu os dados e assinou.');
    return this.run(() => {
      const { r, s, o } = this.stopFor(actor, routeId, orderId);
      if (s.outcome) throw conflict('Esta parada já tem desfecho.');
      if (!s.arrived_at) throw conflict('Registre a chegada antes de concluir.');
      const order = this.toOrder(o);
      // compara pelo HMAC: o servidor não guarda o CPF completo do cliente
      const same = this.secrets.hmac(onlyDigits(input.cpf)) === o.cpf_hmac;
      const check = checkReceipt(input, order, same ? onlyDigits(input.cpf) : '00000000000');
      if (Object.keys(check.errors).length) throw new DomainError(400, 'Comprovante incompleto ou com divergências.', { ...check.errors, divergences: check.divergences.join(' | ') } as Record<string, string>);
      const rv = this.routeView(r);
      const id = randomUUID();
      const at = this.iso();
      const loc = rv.stops[orderId]?.location ?? null;
      this.db
        .prepare(
          `INSERT INTO receipts (id, order_id, route_id, receiver_name, receiver_cpf_masked, relation, authorized_by, authorization_means, review_notes, notes,
            driver_name, vehicle_label, lat, lng, accuracy, signature_enc, created_by, at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, orderId, routeId, input.receiverName, maskCpf(input.cpf), relation, relation === 'terceiro' ? input.authorizedBy : null, relation === 'terceiro' ? input.authorizationMeans : null,
          JSON.stringify(relation === 'titular' ? check.divergences : []), input.notes, rv.driver, rv.vehicle, loc?.lat ?? null, loc?.lng ?? null, loc?.accuracy ?? null,
          this.secrets.encrypt(Buffer.from(signature, 'utf8')), actor.id, at);
      this.db.prepare("UPDATE orders SET status = 'entregue', updated_at = ? WHERE id = ?").run(at, orderId);
      this.db.prepare("UPDATE route_stops SET outcome = 'entregue' WHERE route_id = ? AND order_id = ?").run(routeId, orderId);
      this.event(orderId, actor.name, 'stop.completed', `Entrega ${o.code} concluída — recebido por ${relation === 'titular' ? 'titular' : 'terceiro autorizado'}; comprovante ${id.slice(0, 8)}.`);
      this.outbox('entrega_concluida', orderId);
      const receipt = this.toReceipt(this.db.prepare('SELECT * FROM receipts WHERE id = ?').get(id) as Row);
      return { receipt, divergences: check.divergences };
    });
  }
}
