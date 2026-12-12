/** Gerencia a sessão do WhatsApp: QR, status, reconexão automática com recuo exponencial. */
import { EventEmitter } from 'node:events';
import QRCode from 'qrcode';
import type { AccountInfo, DriverFactory, WaDriver } from './driver.ts';

export type ConnState = 'desconectado' | 'iniciando' | 'aguardando_qr' | 'autenticando' | 'conectado' | 'reconectando' | 'falha';

export interface ConnStatus {
  state: ConnState;
  qr: string | null; // imagem do QR (data URL PNG)
  qrUpdatedAt: string | null;
  account: AccountInfo | null;
  lastError: string | null;
  reconnectAttempts: number;
  nextRetryAt: string | null;
  driver: string;
}

export interface ManagerOptions {
  factory: DriverFactory;
  driverKind: string;
  maxReconnects?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  log?: (msg: string) => void;
}

export class WhatsAppManager extends EventEmitter {
  private driver: WaDriver | null = null;
  private timer: NodeJS.Timeout | null = null;
  private manualStop = false;
  private status: ConnStatus;
  private readonly maxReconnects: number;
  private readonly baseDelay: number;
  private readonly maxDelay: number;
  private readonly log: (m: string) => void;

  private readonly opts: ManagerOptions;
  constructor(opts: ManagerOptions) {
    super();
    this.opts = opts;
    this.maxReconnects = opts.maxReconnects ?? 8;
    this.baseDelay = opts.baseDelayMs ?? 2000;
    this.maxDelay = opts.maxDelayMs ?? 60000;
    this.log = opts.log ?? (() => undefined);
    this.status = { state: 'desconectado', qr: null, qrUpdatedAt: null, account: null, lastError: null, reconnectAttempts: 0, nextRetryAt: null, driver: opts.driverKind };
  }

  getStatus(): ConnStatus {
    return { ...this.status };
  }
  get connected(): boolean {
    return this.status.state === 'conectado' && !!this.driver;
  }
  get activeDriver(): WaDriver | null {
    return this.driver;
  }

  private set(patch: Partial<ConnStatus>) {
    this.status = { ...this.status, ...patch };
    this.emit('status', this.getStatus());
  }

  async connect(): Promise<void> {
    if (this.driver && this.status.state !== 'falha' && this.status.state !== 'desconectado') return;
    this.manualStop = false;
    this.clearTimer();
    this.set({ reconnectAttempts: 0, lastError: null });
    await this.start();
  }

  private async start(): Promise<void> {
    const d = this.opts.factory();
    this.driver = d;
    this.set({ state: this.status.reconnectAttempts ? 'reconectando' : 'iniciando', qr: null, nextRetryAt: null });
    d.on('qr', (qr: string) => {
      if (this.driver !== d) return;
      void QRCode.toDataURL(qr, { margin: 1, width: 288, errorCorrectionLevel: 'M' }).then((img) => {
        if (this.driver === d) this.set({ state: 'aguardando_qr', qr: img, qrUpdatedAt: new Date().toISOString() });
      });
    });
    d.on('authenticated', () => this.driver === d && this.set({ state: 'autenticando', qr: null }));
    d.on('ready', (info: AccountInfo) => {
      if (this.driver !== d) return;
      this.set({ state: 'conectado', qr: null, account: info, reconnectAttempts: 0, lastError: null, nextRetryAt: null });
      this.log('WhatsApp conectado.');
      this.emit('ready');
    });
    d.on('ack', (id: string, ack: number) => this.emit('ack', id, ack));
    d.on('auth_failure', (m: string) => {
      if (this.driver !== d) return;
      this.log('Falha de autenticação do WhatsApp.');
      this.set({ state: 'falha', lastError: `Falha de autenticação: ${m}. Conecte de novo lendo o QR Code.`, qr: null });
      void this.teardown(false);
    });
    d.on('disconnected', (reason: string) => {
      if (this.driver !== d) return;
      this.log(`WhatsApp desconectado (${reason}).`);
      if (reason === 'LOGOUT' || this.manualStop) {
        this.set({ state: 'desconectado', account: null, qr: null, lastError: reason === 'LOGOUT' ? 'A sessão foi encerrada pelo celular.' : null });
        void this.teardown(false);
        this.emit('logged_out');
        return;
      }
      void this.scheduleReconnect(`Conexão perdida (${reason}).`);
    });
    // não bloqueia quem pediu a conexão: QR e status chegam por eventos
    d.initialize().catch((e: unknown) => {
      if (this.driver === d) void this.scheduleReconnect(`Falha ao iniciar: ${e instanceof Error ? e.message : String(e)}`);
    });
  }

  private async scheduleReconnect(reason: string): Promise<void> {
    await this.teardown(false);
    if (this.manualStop) return;
    const attempt = this.status.reconnectAttempts + 1;
    if (attempt > this.maxReconnects) {
      this.set({ state: 'falha', lastError: `${reason} Reconexão automática esgotada após ${this.maxReconnects} tentativas.`, nextRetryAt: null });
      return;
    }
    const delay = Math.min(this.maxDelay, this.baseDelay * 2 ** (attempt - 1));
    this.set({ state: 'reconectando', lastError: reason, reconnectAttempts: attempt, nextRetryAt: new Date(Date.now() + delay).toISOString(), qr: null });
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.start();
    }, delay);
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async teardown(logout: boolean) {
    const d = this.driver;
    this.driver = null;
    if (!d) return;
    d.removeAllListeners();
    if (logout) await d.logout().catch(() => undefined);
    else await d.destroy().catch(() => undefined);
  }

  /** logout=true apaga a sessão salva; false só fecha (a sessão continua para a próxima conexão). */
  async disconnect(logout: boolean): Promise<void> {
    this.manualStop = true;
    this.clearTimer();
    const hadDriver = !!this.driver;
    await this.teardown(logout);
    // BUG-011: sem driver ativo (ex.: estado "falha") o logout não apagava a sessão salva
    if (logout && !hadDriver) await this.opts.factory().clearSession();
    this.set({ state: 'desconectado', qr: null, account: logout ? null : this.status.account, nextRetryAt: null, reconnectAttempts: 0, lastError: null });
  }

  /** usado pelo driver falso nos testes: simula queda temporária */
  simulateDrop(reason = 'NAVIGATION'): void {
    this.driver?.emit('disconnected', reason);
  }
}
