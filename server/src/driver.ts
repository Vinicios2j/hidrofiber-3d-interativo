/**
 * Camada de "driver" do WhatsApp. O gerenciador só conhece esta interface, o que permite:
 *  - o driver real (whatsapp-web.js + Puppeteer + LocalAuth), sem API paga;
 *  - um driver falso para testes automatizados (nunca usado por padrão);
 *  - no futuro, um driver para a API oficial do WhatsApp Business (Cloud API) sem mudar fila e rotas.
 */
import { EventEmitter } from 'node:events';
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DefiniteSendError } from './queue.ts';

export interface AccountInfo {
  name: string;
  number: string;
}

export interface WaDriver extends EventEmitter {
  readonly kind: 'whatsapp-web' | 'fake';
  initialize(): Promise<void>;
  /** encerra o navegador mantendo a sessão salva */
  destroy(): Promise<void>;
  /** desconecta o aparelho e apaga a sessão */
  logout(): Promise<void>;
  /** apaga a sessão salva sem precisar do navegador (usado quando a conexão já caiu) */
  clearSession(): Promise<void>;
  /** id do chat do número, ou null se o número não tem WhatsApp */
  resolveChat(numberE164: string): Promise<string | null>;
  sendText(chatId: string, text: string): Promise<{ id: string }>;
}
// eventos emitidos: 'qr' (texto do QR), 'authenticated', 'ready' (AccountInfo), 'auth_failure' (msg), 'disconnected' (motivo),
// 'ack' (idDaMensagem, ack) — 1 servidor, 2 aparelho, 3 lido, 4 reproduzido, -1 erro

export type DriverFactory = () => WaDriver;

/** Procura um Chrome/Chromium local para o Puppeteer (evita baixar outro navegador). */
export function findChrome(): string | undefined {
  const env = process.env.HF_CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
  if (env && existsSync(env)) return env;
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']) if (existsSync(p)) return p;
  const pw = join(homedir(), '.cache', 'ms-playwright');
  if (existsSync(pw)) {
    for (const d of readdirSync(pw).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) {
      for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const p = join(pw, d, sub);
        if (existsSync(p)) return p;
      }
    }
  }
  return undefined;
}

/** Driver real: whatsapp-web.js com LocalAuth (sessão salva em disco, fora do frontend). */
export function realDriverFactory(authDir: string): DriverFactory {
  return () => new WhatsAppWebDriver(authDir);
}

class WhatsAppWebDriver extends EventEmitter implements WaDriver {
  readonly kind = 'whatsapp-web' as const;
  // tipagem mínima para não acoplar o restante do código à biblioteca
  private client: {
    initialize(): Promise<void>;
    destroy(): Promise<void>;
    logout(): Promise<void>;
    getNumberId(n: string): Promise<{ _serialized: string } | null>;
    sendMessage(chatId: string, text: string): Promise<{ id: { _serialized: string } }>;
    info?: { pushname?: string; wid?: { user?: string } };
    on(ev: string, cb: (...a: unknown[]) => void): void;
  } | null = null;

  private readonly authDir: string;
  private authenticated = false;
  constructor(authDir: string) {
    super();
    this.authDir = authDir;
  }

  async initialize(): Promise<void> {
    const wweb = (await import('whatsapp-web.js')).default as unknown as {
      Client: new (o: unknown) => NonNullable<WhatsAppWebDriver['client']>;
      LocalAuth: new (o: unknown) => unknown;
    };
    const executablePath = findChrome();
    const client = new wweb.Client({
      authStrategy: new wweb.LocalAuth({ clientId: 'hidrofiber-demo', dataPath: this.authDir }),
      puppeteer: { headless: true, executablePath, args: ['--disable-dev-shm-usage'] },
    });
    this.client = client;
    client.on('qr', (qr) => this.emit('qr', String(qr)));
    client.on('authenticated', () => {
      this.authenticated = true;
      this.emit('authenticated');
    });
    client.on('auth_failure', (m) => this.emit('auth_failure', String(m)));
    client.on('ready', () => {
      try {
        writeFileSync(join(this.authDir, 'session-hidrofiber-demo', '.autenticada'), new Date().toISOString(), { mode: 0o600 });
      } catch {
        /* sem marcador: só desativa a limpeza automática */
      }
    });
    client.on('ready', () => this.emit('ready', { name: client.info?.pushname ?? '', number: client.info?.wid?.user ?? '' } satisfies AccountInfo));
    client.on('disconnected', (reason) => this.emit('disconnected', String(reason)));
    client.on('message_ack', (msg, ack) => {
      const id = (msg as { id?: { _serialized?: string } })?.id?._serialized;
      if (id && typeof ack === 'number') this.emit('ack', id, ack);
    });
    try {
      await client.initialize();
    } catch (e) {
      // Perfil que nunca autenticou e falhou ao iniciar pode ficar inconsistente: apaga antes da próxima
      // tentativa (não há sessão a perder). Sessões já autenticadas nunca são apagadas aqui.
      if (!this.authenticated && !existsSync(join(this.authDir, 'session-hidrofiber-demo', '.autenticada'))) {
        await this.destroy();
        rmSync(join(this.authDir, 'session-hidrofiber-demo'), { recursive: true, force: true });
      }
      throw e;
    }
  }

  async destroy(): Promise<void> {
    const c = this.client;
    this.client = null;
    if (c) await c.destroy().catch(() => undefined);
  }

  async clearSession(): Promise<void> {
    await this.destroy();
    rmSync(join(this.authDir, 'session-hidrofiber-demo'), { recursive: true, force: true });
  }

  async logout(): Promise<void> {
    const c = this.client;
    if (!c) return this.clearSession();
    await c.logout().catch(() => undefined);
    await this.destroy();
  }

  async resolveChat(numberE164: string): Promise<string | null> {
    if (!this.client) throw new DefiniteSendError('cliente WhatsApp não iniciado');
    const id = await this.client.getNumberId(numberE164);
    return id?._serialized ?? null;
  }

  async sendText(chatId: string, text: string): Promise<{ id: string }> {
    if (!this.client) throw new DefiniteSendError('cliente WhatsApp não iniciado');
    // erros daqui em diante são tratados como "incertos" pela fila (a mensagem pode ter saído)
    const m = await this.client.sendMessage(chatId, text);
    return { id: m.id._serialized };
  }
}

/** Driver falso — SOMENTE para testes automatizados (HF_WA_DRIVER=fake). Nada sai da máquina. */
export class FakeDriver extends EventEmitter implements WaDriver {
  readonly kind = 'fake' as const;
  static sessions = new Set<string>();
  static seq = 1;
  sent: { chatId: string; text: string }[] = [];
  failNext = 0;
  /** próximo envio lança erro genérico (resultado incerto) */
  uncertainNext = 0;
  /** próximo envio nunca responde (testa o timeout) */
  hangNext = 0;
  /** emite ACK 2 (entregue) automaticamente depois do envio */
  autoDeliver = true;
  initFailures = 0;
  unregistered = new Set<string>();
  qrCount = 0;
  private readonly sessionKey: string;
  constructor(sessionKey = 'default') {
    super();
    this.sessionKey = sessionKey;
  }
  async initialize(): Promise<void> {
    if (this.initFailures > 0) {
      this.initFailures--;
      throw new Error('falha temporária simulada ao iniciar');
    }
    setTimeout(() => {
      if (FakeDriver.sessions.has(this.sessionKey)) {
        this.emit('authenticated');
        this.emit('ready', { name: 'Conta de Teste', number: '5511999990000' });
      } else {
        this.qrCount++;
        this.emit('qr', `FAKE-QR-${this.qrCount}-somente-teste`);
      }
    }, 5);
  }
  /** simula a leitura do QR pelo celular */
  scan(): void {
    FakeDriver.sessions.add(this.sessionKey);
    this.emit('authenticated');
    this.emit('ready', { name: 'Conta de Teste', number: '5511999990000' });
  }
  async destroy(): Promise<void> {}
  async logout(): Promise<void> {
    FakeDriver.sessions.delete(this.sessionKey);
  }
  async clearSession(): Promise<void> {
    FakeDriver.sessions.delete(this.sessionKey);
  }
  async resolveChat(n: string): Promise<string | null> {
    return this.unregistered.has(n) ? null : `${n}@c.us`;
  }
  async sendText(chatId: string, text: string): Promise<{ id: string }> {
    if (this.failNext > 0) {
      this.failNext--;
      throw new DefiniteSendError('falha de envio simulada (nada saiu)');
    }
    if (this.hangNext > 0) {
      this.hangNext--;
      return new Promise(() => undefined);
    }
    this.sent.push({ chatId, text });
    if (this.uncertainNext > 0) {
      this.uncertainNext--;
      throw new Error('conexão caiu depois de enviar (simulado)');
    }
    const id = `fake-${FakeDriver.seq++}`;
    if (this.autoDeliver) setTimeout(() => this.emit('ack', id, 2), 30);
    return { id };
  }
}
