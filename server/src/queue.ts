/**
 * Fila de mensagens com controle de duplicidade, lista de números autorizados, intervalo mínimo
 * entre envios reais, novas tentativas com recuo e histórico persistido.
 */
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { DEFAULT_TEMPLATES, NOTIFICATION_TYPES, type NotificationType } from '../../src/logistics/notifications.ts';
import { JsonFile } from './persist.ts';

export type Mode = 'demo' | 'real';
export type MsgStatus = 'na_fila' | 'enviando' | 'enviado' | 'simulado' | 'falhou' | 'bloqueado';

export interface Settings {
  mode: Mode;
  realEnabledAt: string | null;
  enabled: Record<NotificationType, boolean>;
  templates: Record<NotificationType, string>;
  /** números autorizados para envio real (55+DDD+número) */
  allowlist: string[];
  /** reconectar sozinho ao reiniciar, se houver sessão salva */
  autoConnect: boolean;
}

export const defaultSettings = (): Settings => ({
  mode: 'demo',
  realEnabledAt: null,
  enabled: Object.fromEntries(NOTIFICATION_TYPES.map((t) => [t, true])) as Record<NotificationType, boolean>,
  templates: { ...DEFAULT_TEMPLATES },
  allowlist: [],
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
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  nextAttemptAt: string | null;
  remoteId: string | null;
  /** cresce a cada mudança: o cliente descarta atualizações fora de ordem */
  version: number;
}

export interface Sender {
  ready(): boolean;
  resolveChat(n: string): Promise<string | null>;
  sendText(chatId: string, text: string): Promise<{ id: string }>;
}

export interface QueueOptions {
  dataDir: string;
  sender: Sender;
  minIntervalMs?: number;
  jitterMs?: number;
  maxAttempts?: number;
  retryBaseMs?: number;
  now?: () => number;
}

const ACTIVE: MsgStatus[] = ['na_fila', 'enviando', 'enviado', 'simulado'];

export const maskNumber = (n: string) => (n.length > 6 ? `+${n.slice(0, 4)}•••••${n.slice(-2)}` : '•••');

export class MessageQueue extends EventEmitter {
  private messages: Message[];
  private settings: Settings;
  private readonly msgFile: JsonFile<Message[]>;
  private readonly setFile: JsonFile<Settings>;
  private busy = false;
  private lastRealSend = 0;
  private timer: NodeJS.Timeout | null = null;
  private readonly now: () => number;
  private closed = false;

  private readonly o: QueueOptions;
  constructor(o: QueueOptions) {
    super();
    this.o = o;
    this.now = o.now ?? Date.now;
    this.msgFile = new JsonFile(`${o.dataDir}/messages.json`, () => []);
    this.setFile = new JsonFile(`${o.dataDir}/settings.json`, defaultSettings);
    this.settings = { ...defaultSettings(), ...this.setFile.read() };
    // mensagens interrompidas no meio do envio voltam para a fila
    this.messages = this.msgFile.read().map((m) => (m.status === 'enviando' ? { ...m, status: 'na_fila' as const } : m));
  }

  getSettings(): Settings {
    return structuredClone(this.settings);
  }
  updateSettings(patch: Partial<Settings>): Settings {
    this.settings = { ...this.settings, ...patch };
    this.setFile.write(this.settings);
    this.emit('settings', this.getSettings());
    this.kick();
    return this.getSettings();
  }

  list(limit = 200): Message[] {
    return this.messages.slice(0, limit).map((m) => ({ ...m, to: maskNumber(m.to) }));
  }
  get(id: string): Message | undefined {
    return this.messages.find((m) => m.id === id);
  }
  public view(m: Message): Message {
    return { ...m, to: maskNumber(m.to) };
  }

  private save() {
    this.messages = this.messages.slice(0, 1000);
    this.msgFile.write(this.messages);
  }
  private touch(m: Message, patch: Partial<Message>) {
    Object.assign(m, patch, { updatedAt: new Date(this.now()).toISOString(), version: (m.version ?? 0) + 1 });
    this.save();
    this.emit('message', this.view(m));
  }

  enqueue(input: { key: string; kind: Message['kind']; orderId: string | null; orderCode: string | null; to: string; text: string }): { duplicate: boolean; message: Message } {
    // o modo faz parte da chave: uma mensagem simulada nunca impede (nem vira) um envio real
    input = { ...input, key: `${this.settings.mode}:${input.key}` };
    const dup = this.messages.find((m) => m.key === input.key && ACTIVE.includes(m.status));
    if (dup) return { duplicate: true, message: this.view(dup) };
    const iso = new Date(this.now()).toISOString();
    const m: Message = { id: randomUUID(), ...input, mode: this.settings.mode, status: 'na_fila', attempts: 0, error: null, createdAt: iso, updatedAt: iso, sentAt: null, nextAttemptAt: null, remoteId: null, version: 1 };
    if (m.mode === 'real' && !this.settings.allowlist.includes(m.to)) {
      m.status = 'bloqueado';
      m.error = 'Número fora da lista de números autorizados para testes.';
    }
    this.messages.unshift(m);
    this.save();
    this.emit('message', this.view(m));
    this.kick();
    return { duplicate: false, message: this.view(m) };
  }

  /** reenviar mensagem que falhou ou foi bloqueada (a regra da lista autorizada vale de novo) */
  resend(id: string): Message | null {
    const m = this.get(id);
    if (!m || (m.status !== 'falhou' && m.status !== 'bloqueado')) return null;
    const mode = this.settings.mode;
    if (mode === 'real' && !this.settings.allowlist.includes(m.to)) {
      this.touch(m, { mode, status: 'bloqueado', error: 'Número fora da lista de números autorizados para testes.' });
      return this.view(m);
    }
    this.touch(m, { mode, status: 'na_fila', attempts: 0, error: null, nextAttemptAt: null });
    this.kick();
    return this.view(m);
  }

  kick(): void {
    if (this.closed || this.busy) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.process();
    }, 0);
  }

  private async process(): Promise<void> {
    if (this.busy || this.closed) return;
    this.busy = true;
    try {
      for (;;) {
        const now = this.now();
        // mais antiga primeiro
        const pending = this.messages.filter((m) => m.status === 'na_fila').reverse();
        const m = pending.find((x) => !x.nextAttemptAt || Date.parse(x.nextAttemptAt) <= now);
        if (!m) {
          const next = pending.map((x) => (x.nextAttemptAt ? Date.parse(x.nextAttemptAt) : Infinity)).sort((a, b) => a - b)[0];
          if (Number.isFinite(next)) this.schedule(next - now);
          break;
        }
        if (m.mode === 'demo') {
          this.touch(m, { status: 'simulado', sentAt: new Date(now).toISOString(), attempts: m.attempts + 1 });
          continue;
        }
        if (this.settings.mode !== 'real') {
          this.touch(m, { status: 'falhou', error: 'O modo real foi desativado antes do envio. Reenvie se quiser.' });
          continue;
        }
        if (!this.o.sender.ready()) break; // espera a conexão; o 'ready' do WhatsApp chama kick()
        const wait = this.lastRealSend + (this.o.minIntervalMs ?? 5000) + Math.random() * (this.o.jitterMs ?? 2000) - now;
        if (this.lastRealSend && wait > 0) {
          this.schedule(wait);
          break;
        }
        this.touch(m, { status: 'enviando', attempts: m.attempts + 1 });
        try {
          const chat = await this.o.sender.resolveChat(m.to);
          if (!chat) {
            this.touch(m, { status: 'falhou', error: 'Este número não tem WhatsApp.' });
            continue;
          }
          const r = await this.o.sender.sendText(chat, m.text);
          this.lastRealSend = this.now();
          this.touch(m, { status: 'enviado', sentAt: new Date(this.now()).toISOString(), remoteId: r.id, error: null, nextAttemptAt: null });
        } catch (e) {
          this.lastRealSend = this.now();
          const max = this.o.maxAttempts ?? 3;
          if (m.attempts < max) {
            const delay = (this.o.retryBaseMs ?? 5000) * 2 ** (m.attempts - 1);
            this.touch(m, { status: 'na_fila', error: `Tentativa ${m.attempts} falhou: ${(e as Error).message}`, nextAttemptAt: new Date(this.now() + delay).toISOString() });
          } else {
            this.touch(m, { status: 'falhou', error: `Falhou após ${m.attempts} tentativas: ${(e as Error).message}` });
          }
        }
      }
    } finally {
      this.busy = false;
    }
  }

  private schedule(ms: number) {
    if (this.closed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.process();
    }, Math.max(0, ms));
  }

  /** espera a fila ficar ociosa (usado nos testes) */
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
