/**
 * Fila de mensagens WhatsApp persistida no SQLite.
 *
 * Estados: na_fila → enviando → aceito (servidor do WhatsApp recebeu) → entregue (chegou no aparelho) → lido.
 * Também: simulado (modo demonstração), bloqueado (fora da lista autorizada / pedido fictício), falhou,
 * incerto (pode ter saído: timeout, erro depois de entregar ao WhatsApp, ou reinício no meio do envio).
 *
 * Garantias:
 * - chave de duplicidade única no banco (inclui o modo): a mesma notificação nunca é criada duas vezes;
 * - o modo de uma mensagem é fixado na criação: nada simulado vira envio real (nem por reenvio);
 * - "incerto" nunca é reenviado sozinho: o operador confirma no celular antes;
 * - novas tentativas só quando o driver garante que nada saiu (erro "definitivo"), com recuo exponencial.
 */
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { DEFAULT_TEMPLATES, NOTIFICATION_TYPES, type NotificationType } from '../../src/logistics/notifications.ts';
import { kvGet, kvSet, tx, type Db } from './db.ts';

export type Mode = 'demo' | 'real';
export type MsgStatus = 'na_fila' | 'enviando' | 'aceito' | 'entregue' | 'lido' | 'simulado' | 'falhou' | 'bloqueado' | 'incerto';

export interface Settings {
  mode: Mode;
  realEnabledAt: string | null;
  enabled: Record<NotificationType, boolean>;
  templates: Record<NotificationType, string>;
  /** números autorizados para envio real (55+DDD+número) */
  allowlist: string[];
  /** quando o operador declarou ter consentimento de cada número */
  consent: Record<string, string>;
  autoConnect: boolean;
}

export const defaultSettings = (): Settings => ({
  mode: 'demo',
  realEnabledAt: null,
  enabled: Object.fromEntries(NOTIFICATION_TYPES.map((t) => [t, true])) as Record<NotificationType, boolean>,
  templates: { ...DEFAULT_TEMPLATES },
  allowlist: [],
  consent: {},
  autoConnect: false,
});

export interface Message {
  id: string;
  key: string;
  kind: NotificationType | 'teste';
  orderId: string | null;
  orderCode: string | null;
  to: string;
  text: string;
  mode: Mode;
  status: MsgStatus;
  attempts: number;
  error: string | null;
  remoteId: string | null;
  ack: number | null;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  nextAttemptAt: string | null;
  version: number;
}

/** Erro do driver em que se sabe que NADA foi entregue ao WhatsApp (pode tentar de novo). */
export class DefiniteSendError extends Error {}

export interface Sender {
  ready(): boolean;
  resolveChat(n: string): Promise<string | null>;
  sendText(chatId: string, text: string): Promise<{ id: string }>;
}

export interface QueueOptions {
  db: Db;
  sender: Sender;
  minIntervalMs?: number;
  jitterMs?: number;
  maxAttempts?: number;
  retryBaseMs?: number;
  sendTimeoutMs?: number;
  now?: () => number;
}

export const maskNumber = (n: string) => (n.length > 6 ? `+${n.slice(0, 4)}•••••${n.slice(-2)}` : '•••');

const FIELDS: [keyof Message, string][] = [
  ['id', 'id'], ['key', 'dedupe_key'], ['kind', 'kind'], ['orderId', 'order_id'], ['orderCode', 'order_code'], ['to', 'to_number'], ['text', 'text'],
  ['mode', 'mode'], ['status', 'status'], ['attempts', 'attempts'], ['error', 'error'], ['remoteId', 'remote_id'], ['ack', 'ack'],
  ['createdAt', 'created_at'], ['updatedAt', 'updated_at'], ['sentAt', 'sent_at'], ['deliveredAt', 'delivered_at'], ['readAt', 'read_at'],
  ['nextAttemptAt', 'next_attempt_at'], ['version', 'version'],
];
const COL = Object.fromEntries(FIELDS) as Record<keyof Message, string>;
const rowToMsg = (r: Record<string, unknown>): Message => Object.fromEntries(FIELDS.map(([k, c]) => [k, r[c] ?? null])) as unknown as Message;

const withTimeout = <T>(p: Promise<T>, ms: number, what: string) =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`tempo esgotado (${what})`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });

export class MessageQueue extends EventEmitter {
  private readonly db: Db;
  private readonly o: QueueOptions;
  private busy = false;
  private again = false;
  private lastRealSend = 0;
  private timer: NodeJS.Timeout | null = null;
  private readonly now: () => number;
  private closed = false;
  private pending = new Set<string>();

  constructor(o: QueueOptions) {
    super();
    this.o = o;
    this.db = o.db;
    this.now = o.now ?? Date.now;
    // recuperação após reinício: o que estava "enviando" pode ter saído — nunca reenvia sozinho
    this.db
      .prepare("UPDATE messages SET status = 'incerto', error = ?, updated_at = ?, version = version + 1 WHERE status = 'enviando'")
      .run('O servidor reiniciou durante o envio: confira no celular antes de reenviar.', this.iso());
  }

  private iso(t = this.now()) {
    return new Date(t).toISOString();
  }

  // ---------- configurações ----------
  getSettings(): Settings {
    const s = kvGet<Partial<Settings>>(this.db, 'whatsapp.settings') ?? {};
    const d = defaultSettings();
    return { ...d, ...s, enabled: { ...d.enabled, ...s.enabled }, templates: { ...d.templates, ...s.templates }, consent: { ...s.consent } };
  }
  updateSettings(patch: Partial<Settings>): Settings {
    const next = { ...this.getSettings(), ...patch };
    kvSet(this.db, 'whatsapp.settings', next);
    this.emit('settings', next);
    this.kick();
    return next;
  }

  // ---------- leitura ----------
  get(id: string): Message | undefined {
    const r = this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? rowToMsg(r) : undefined;
  }
  list(limit = 200, orderIds?: string[]): Message[] {
    const rows = this.db.prepare('SELECT * FROM messages ORDER BY created_at DESC, rowid DESC LIMIT ?').all(limit) as Record<string, unknown>[];
    const all = rows.map((r) => this.view(rowToMsg(r)));
    return orderIds ? all.filter((m) => m.orderId && orderIds.includes(m.orderId)) : all;
  }
  view(m: Message): Message {
    return { ...m, to: maskNumber(m.to) };
  }

  private patch(id: string, p: Partial<Message>): Message {
    const keys = Object.keys(p) as (keyof Message)[];
    const sets = keys.map((k) => `${COL[k]} = ?`).join(', ');
    this.db
      .prepare(`UPDATE messages SET ${sets}${sets ? ', ' : ''}updated_at = ?, version = version + 1 WHERE id = ?`)
      .run(...keys.map((k) => p[k] as never), this.iso(), id);
    const m = this.get(id)!;
    this.emit('message', this.view(m));
    return m;
  }

  /**
   * Cria a mensagem (idempotente pela chave). Seguro dentro da transação do chamador:
   * só publica e agenda o envio em `afterCommit()`.
   */
  enqueue(input: { key: string; kind: Message['kind']; orderId: string | null; orderCode: string | null; to: string; text: string; block?: string | null }): { duplicate: boolean; message: Message } {
    const s = this.getSettings();
    const key = `${s.mode}:${input.key}`;
    const existing = this.db.prepare('SELECT * FROM messages WHERE dedupe_key = ?').get(key) as Record<string, unknown> | undefined;
    if (existing) return { duplicate: true, message: this.view(rowToMsg(existing)) };
    const iso = this.iso();
    let status: MsgStatus = 'na_fila';
    let error: string | null = null;
    if (s.mode === 'real' && input.block) {
      status = 'bloqueado';
      error = input.block;
    } else if (s.mode === 'real' && !s.allowlist.includes(input.to)) {
      status = 'bloqueado';
      error = 'Número fora da lista de números autorizados para testes.';
    }
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO messages (id, dedupe_key, kind, order_id, order_code, to_number, text, mode, status, attempts, error, created_at, updated_at, version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1)`,
      )
      .run(id, key, input.kind, input.orderId, input.orderCode, input.to, input.text, s.mode, status, error, iso, iso);
    this.pending.add(id);
    return { duplicate: false, message: this.view(this.get(id)!) };
  }
  /** publica as mensagens criadas e acorda o worker (depois do COMMIT) */
  afterCommit(): void {
    for (const id of this.pending) {
      const m = this.get(id);
      if (m) this.emit('message', this.view(m));
    }
    this.pending.clear();
    this.kick();
  }
  afterRollback(): void {
    this.pending.clear();
  }

  /**
   * Reenvio manual. Mantém o modo original (uma simulação continua simulação).
   * "incerto" só com `confirmNotDelivered` (o operador conferiu no celular que não chegou).
   */
  resend(id: string, opts: { confirmNotDelivered?: boolean } = {}): { ok: true; message: Message } | { ok: false; error: string } {
    const m = this.get(id);
    if (!m) return { ok: false, error: 'mensagem não encontrada' };
    if (!['falhou', 'bloqueado', 'incerto'].includes(m.status)) return { ok: false, error: 'só mensagens que falharam, foram bloqueadas ou ficaram incertas podem ser reenviadas' };
    if (m.status === 'incerto' && !opts.confirmNotDelivered)
      return { ok: false, error: 'Envio incerto: confira no celular se a mensagem chegou e confirme que NÃO chegou antes de reenviar.' };
    const s = this.getSettings();
    if (m.mode === 'real') {
      if (s.mode !== 'real') return { ok: false, error: 'Mensagem do modo real: ative o modo real para reenviar.' };
      if (!s.allowlist.includes(m.to)) return { ok: true, message: this.view(this.patch(id, { status: 'bloqueado', error: 'Número fora da lista de números autorizados para testes.' })) };
    }
    const r = this.patch(id, { status: 'na_fila', attempts: 0, error: null, nextAttemptAt: null });
    this.kick();
    return { ok: true, message: this.view(r) };
  }
  /** o operador confirmou no celular que a mensagem incerta chegou */
  markDelivered(id: string): Message | null {
    const m = this.get(id);
    if (!m || m.status !== 'incerto') return null;
    return this.view(this.patch(id, { status: 'aceito', error: 'Confirmado manualmente pelo operador.', sentAt: m.sentAt ?? this.iso() }));
  }

  /** ACK do WhatsApp: 1 servidor, 2 aparelho, 3 lido, 4 reproduzido, -1 erro. Só avança. */
  onAck(remoteId: string, ack: number): void {
    const r = this.db.prepare('SELECT * FROM messages WHERE remote_id = ?').get(remoteId) as Record<string, unknown> | undefined;
    if (!r) return;
    const m = rowToMsg(r);
    const iso = this.iso();
    if (ack < 0) {
      if (m.status === 'aceito') this.patch(m.id, { status: 'falhou', ack, error: 'O WhatsApp informou erro na entrega (ACK -1).' });
      return;
    }
    if ((m.ack ?? 0) >= ack) return;
    if (ack >= 3) this.patch(m.id, { status: 'lido', ack, readAt: iso, deliveredAt: m.deliveredAt ?? iso });
    else if (ack === 2) this.patch(m.id, { status: 'entregue', ack, deliveredAt: iso });
    else this.patch(m.id, { ack });
  }

  // ---------- worker ----------
  kick(): void {
    if (this.closed) return;
    if (this.busy) {
      this.again = true;
      return;
    }
    this.schedule(0);
  }

  private schedule(ms: number) {
    if (this.closed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.process();
    }, Math.max(0, ms));
  }

  private nextPending(now: number): { m?: Message; wakeAt?: number } {
    const rows = this.db.prepare("SELECT * FROM messages WHERE status = 'na_fila' ORDER BY created_at, rowid").all() as Record<string, unknown>[];
    let wakeAt: number | undefined;
    for (const r of rows) {
      const m = rowToMsg(r);
      const t = m.nextAttemptAt ? Date.parse(m.nextAttemptAt) : 0;
      if (t <= now) return { m };
      wakeAt = wakeAt === undefined ? t : Math.min(wakeAt, t);
    }
    return { wakeAt };
  }

  private async process(): Promise<void> {
    if (this.busy || this.closed) return;
    this.busy = true;
    this.again = false;
    try {
      for (;;) {
        if (this.closed) break;
        const now = this.now();
        const { m, wakeAt } = this.nextPending(now);
        if (!m) {
          if (wakeAt !== undefined) this.schedule(wakeAt - now);
          break;
        }
        if (m.mode === 'demo') {
          this.patch(m.id, { status: 'simulado', sentAt: this.iso(now), attempts: m.attempts + 1, error: null });
          continue;
        }
        const s = this.getSettings();
        if (s.mode !== 'real') {
          this.patch(m.id, { status: 'falhou', error: 'O modo real foi desativado antes do envio. Reenvie depois de reativar, se quiser.' });
          continue;
        }
        if (!s.allowlist.includes(m.to)) {
          this.patch(m.id, { status: 'bloqueado', error: 'Número removido da lista autorizada antes do envio.' });
          continue;
        }
        if (!this.o.sender.ready()) break; // espera a conexão; o 'ready' do WhatsApp chama kick()
        const wait = this.lastRealSend + (this.o.minIntervalMs ?? 5000) + Math.random() * (this.o.jitterMs ?? 2000) - now;
        if (this.lastRealSend && wait > 0) {
          this.schedule(wait);
          break;
        }
        await this.sendOne(m);
      }
    } finally {
      this.busy = false;
      if (this.again && !this.timer) this.schedule(0);
    }
  }

  private async sendOne(m: Message) {
    const attempt = m.attempts + 1;
    this.patch(m.id, { status: 'enviando', attempts: attempt, error: null });
    const max = this.o.maxAttempts ?? 3;
    const retryOrFail = (why: string) => {
      if (attempt < max) {
        const delay = (this.o.retryBaseMs ?? 5000) * 2 ** (attempt - 1);
        this.patch(m.id, { status: 'na_fila', error: `Tentativa ${attempt} não enviada: ${why}`, nextAttemptAt: this.iso(this.now() + delay) });
      } else this.patch(m.id, { status: 'falhou', error: `Não enviada após ${attempt} tentativas: ${why}` });
    };
    // 1) verificar o número: nada sai do aparelho nesta fase, então pode tentar de novo
    let chat: string | null;
    try {
      chat = await withTimeout(this.o.sender.resolveChat(m.to), this.o.sendTimeoutMs ?? 30000, 'verificar número');
    } catch (e) {
      this.lastRealSend = this.now();
      return retryOrFail((e as Error).message);
    }
    if (!chat) {
      this.patch(m.id, { status: 'falhou', error: 'Este número não tem WhatsApp.' });
      return;
    }
    // 2) enviar: daqui em diante só repete se o driver garante que nada saiu
    try {
      const r = await withTimeout(this.o.sender.sendText(chat, m.text), this.o.sendTimeoutMs ?? 30000, 'enviar');
      this.lastRealSend = this.now();
      this.patch(m.id, { status: 'aceito', remoteId: r.id, sentAt: this.iso(), ack: 1, error: null, nextAttemptAt: null });
    } catch (e) {
      this.lastRealSend = this.now();
      if (e instanceof DefiniteSendError) return retryOrFail(e.message);
      this.patch(m.id, { status: 'incerto', error: `Resultado incerto (${(e as Error).message}): confira no celular antes de reenviar.` });
    }
  }

  /** espera a fila ficar ociosa (testes) */
  async idle(timeoutMs = 5000): Promise<void> {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      if (!this.busy && !this.timer) return;
      await new Promise((r) => setTimeout(r, 5));
    }
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

/** Mensagens criadas dentro de `fn` só são publicadas depois do COMMIT. */
export function txWithQueue<T>(db: Db, q: MessageQueue, fn: () => T): T {
  try {
    const r = tx(db, fn);
    q.afterCommit();
    return r;
  } catch (e) {
    q.afterRollback();
    throw e;
  }
}
