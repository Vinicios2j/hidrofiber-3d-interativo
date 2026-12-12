/**
 * Servidor HTTP local (node:http, sem framework) da integração WhatsApp.
 * - Só escuta em 127.0.0.1; recusa Host/Origin que não sejam locais (proteção contra DNS rebinding).
 * - Rotas administrativas exigem "Authorization: Bearer <token>"; o token fica só no backend (arquivo 0600).
 * - Status e QR são enviados por SSE (GET /api/events), lido com fetch para não pôr o token na URL.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { isNotificationType, NOTIFICATION_TYPES, renderTemplate, type MessageVars } from '../../src/logistics/notifications.ts';
import { normalizePhoneE164 } from '../../src/logistics/validation.ts';
import { FakeDriver, realDriverFactory, type DriverFactory } from './driver.ts';
import { WhatsAppManager } from './manager.ts';
import { MessageQueue, type Settings } from './queue.ts';

export const REAL_MODE_CONFIRMATION = 'ATIVAR ENVIOS REAIS';
export const VERSION = '0.1.0';

export interface AppOptions {
  dataDir: string;
  authDir: string;
  driver: 'real' | 'fake';
  token?: string;
  allowedOrigins?: string[];
  queue?: { minIntervalMs?: number; jitterMs?: number; retryBaseMs?: number; maxAttempts?: number };
  manager?: { baseDelayMs?: number; maxReconnects?: number };
  log?: (m: string) => void;
}

export function loadOrCreateToken(dataDir: string): string {
  const p = join(dataDir, 'admin-token');
  if (existsSync(p)) return readFileSync(p, 'utf8').trim();
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const t = randomBytes(24).toString('base64url');
  writeFileSync(p, t, { mode: 0o600 });
  return t;
}

const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

export function createApp(o: AppOptions) {
  const log = o.log ?? (() => undefined);
  const token = o.token ?? loadOrCreateToken(o.dataDir);
  const origins = new Set(o.allowedOrigins ?? ['http://127.0.0.1:5173', 'http://localhost:5173', 'http://127.0.0.1:4173', 'http://localhost:4173']);

  let fake: FakeDriver | null = null;
  const factory: DriverFactory =
    o.driver === 'fake'
      ? () => {
          const prev = fake;
          fake = new FakeDriver(o.dataDir);
          if (prev) {
            fake.failNext = prev.failNext;
            fake.initFailures = prev.initFailures;
            fake.sent = prev.sent;
            fake.unregistered = prev.unregistered;
          }
          return fake;
        }
      : realDriverFactory(o.authDir);
  const manager = new WhatsAppManager({ factory, driverKind: o.driver === 'fake' ? 'fake (teste)' : 'whatsapp-web.js', log, ...o.manager });
  const queue = new MessageQueue({
    dataDir: o.dataDir,
    ...o.queue,
    sender: {
      ready: () => manager.connected,
      resolveChat: (n) => manager.activeDriver!.resolveChat(n),
      sendText: (c, t) => manager.activeDriver!.sendText(c, t),
    },
  });
  manager.on('ready', () => {
    queue.updateSettings({ autoConnect: true });
    queue.kick();
  });
  manager.on('logged_out', () => queue.updateSettings({ autoConnect: false }));

  // ---------- SSE ----------
  const clients = new Set<ServerResponse>();
  const broadcast = (event: string, data: unknown) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of clients) c.write(payload);
  };
  manager.on('status', (s) => broadcast('status', { ...s, mode: queue.getSettings().mode }));
  queue.on('message', (m) => broadcast('message', m));
  queue.on('settings', (s: Settings) => broadcast('settings', s));
  const heartbeat = setInterval(() => broadcast('ping', { at: new Date().toISOString() }), 25000);

  // ---------- proteção ----------
  let failures: number[] = [];
  const authed = (req: IncomingMessage): boolean | 'limit' => {
    const now = Date.now();
    failures = failures.filter((t) => now - t < 60000);
    if (failures.length >= 20) return 'limit';
    const h = req.headers.authorization ?? '';
    const given = Buffer.from(h.startsWith('Bearer ') ? h.slice(7) : '');
    const want = Buffer.from(token);
    const ok = given.length === want.length && timingSafeEqual(given, want);
    if (!ok) failures.push(now);
    return ok;
  };

  const send = (res: ServerResponse, code: number, body: unknown) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(JSON.stringify(body));
  };
  const readJson = (req: IncomingMessage): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > 64 * 1024) {
          reject(new Error('corpo muito grande'));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => {
        if (!chunks.length) return resolve({});
        try {
          const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
        } catch {
          reject(new Error('JSON inválido'));
        }
      });
      req.on('error', reject);
    });

  const statusBody = () => ({ ...manager.getStatus(), mode: queue.getSettings().mode });
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://local');
    const path = url.pathname;
    if (!LOCAL_HOST.test(req.headers.host ?? '')) return send(res, 421, { error: 'host não permitido' });
    const origin = req.headers.origin;
    if (origin && !origins.has(origin)) return send(res, 403, { error: 'origem não permitida' });
    if (req.method === 'OPTIONS') return send(res, 405, { error: 'método não permitido' });

    if (path === '/api/health' && req.method === 'GET') return send(res, 200, { ok: true, version: VERSION, driver: o.driver === 'fake' ? 'fake' : 'whatsapp-web.js' });
    if (!path.startsWith('/api/')) return send(res, 404, { error: 'não encontrado' });

    const a = authed(req);
    if (a === 'limit') return send(res, 429, { error: 'muitas tentativas; aguarde um minuto' });
    if (!a) return send(res, 401, { error: 'token de administrador ausente ou inválido' });

    try {
      if (path === '/api/events' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
        res.write(`event: status\ndata: ${JSON.stringify(statusBody())}\n\n`);
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (path === '/api/status' && req.method === 'GET') return send(res, 200, statusBody());
      if (path === '/api/connect' && req.method === 'POST') {
        await manager.connect();
        return send(res, 202, statusBody());
      }
      if (path === '/api/disconnect' && req.method === 'POST') {
        const b = await readJson(req);
        await manager.disconnect(b.logout === true);
        queue.updateSettings({ autoConnect: false });
        return send(res, 200, statusBody());
      }
      if (path === '/api/settings' && req.method === 'GET') return send(res, 200, queue.getSettings());
      if (path === '/api/settings' && req.method === 'PUT') {
        const b = await readJson(req);
        const cur = queue.getSettings();
        const patch: Partial<Settings> = {};
        if (b.enabled && typeof b.enabled === 'object') {
          patch.enabled = { ...cur.enabled };
          for (const t of NOTIFICATION_TYPES) {
            const v = (b.enabled as Record<string, unknown>)[t];
            if (typeof v === 'boolean') patch.enabled[t] = v;
          }
        }
        if (b.templates && typeof b.templates === 'object') {
          patch.templates = { ...cur.templates };
          for (const t of NOTIFICATION_TYPES) {
            const v = str((b.templates as Record<string, unknown>)[t], 1000).trim();
            if (v) patch.templates[t] = v;
          }
        }
        if (Array.isArray(b.allowlist)) {
          const nums: string[] = [];
          for (const x of b.allowlist.slice(0, 50)) {
            const n = normalizePhoneE164(String(x));
            if (!n) return send(res, 400, { error: `número inválido na lista: ${String(x).slice(0, 20)}` });
            if (!nums.includes(n)) nums.push(n);
          }
          patch.allowlist = nums;
          if (cur.mode === 'real' && !nums.length) patch.mode = 'demo';
        }
        return send(res, 200, queue.updateSettings(patch));
      }
      if (path === '/api/mode' && req.method === 'POST') {
        const b = await readJson(req);
        if (b.mode === 'demo') {
          queue.updateSettings({ mode: 'demo' });
          broadcast('status', statusBody());
          return send(res, 200, statusBody());
        }
        if (b.mode !== 'real') return send(res, 400, { error: 'modo inválido' });
        if (b.confirmation !== REAL_MODE_CONFIRMATION || b.acknowledgeRisk !== true)
          return send(res, 400, { error: `Para ativar envios reais digite exatamente "${REAL_MODE_CONFIRMATION}" e aceite os riscos.` });
        if (!queue.getSettings().allowlist.length) return send(res, 400, { error: 'Cadastre ao menos um número autorizado antes de ativar envios reais.' });
        queue.updateSettings({ mode: 'real', realEnabledAt: new Date().toISOString() });
        log('Modo REAL ativado.');
        broadcast('status', statusBody());
        return send(res, 200, statusBody());
      }
      if (path === '/api/notifications' && req.method === 'POST') {
        const b = await readJson(req);
        if (!isNotificationType(b.type)) return send(res, 400, { error: 'tipo de notificação inválido' });
        const to = normalizePhoneE164(str(b.to, 20));
        if (!to) return send(res, 400, { error: 'telefone inválido' });
        const orderId = str(b.orderId, 64);
        if (!orderId) return send(res, 400, { error: 'pedido ausente' });
        const s = queue.getSettings();
        if (!s.enabled[b.type]) return send(res, 200, { skipped: true, reason: 'tipo de notificação desativado' });
        const vin = (b.vars ?? {}) as Record<string, unknown>;
        const vars: Partial<MessageVars> = {};
        for (const k of ['cliente', 'pedido', 'produto', 'previsao', 'motorista', 'empresa'] as const) vars[k] = str(vin[k], 120);
        vars.empresa ||= 'Hidro Fiber (demonstração)';
        const text = renderTemplate(s.templates[b.type], vars).slice(0, 1500);
        const r = queue.enqueue({ key: `${b.type}:${orderId}:${to}`, kind: b.type, orderId, orderCode: str(b.orderCode, 32) || null, to, text });
        return send(res, r.duplicate ? 200 : 202, r);
      }
      if (path === '/api/test-message' && req.method === 'POST') {
        const b = await readJson(req);
        const to = normalizePhoneE164(str(b.to, 20));
        if (!to) return send(res, 400, { error: 'telefone inválido' });
        const text = str(b.text, 500).trim() || 'Mensagem de teste da integração WhatsApp — Hidro Fiber Gestão & Logística (demonstração).';
        const r = queue.enqueue({ key: `teste:${to}:${Math.floor(Date.now() / 60000)}`, kind: 'teste', orderId: null, orderCode: null, to, text });
        return send(res, r.duplicate ? 200 : 202, r);
      }
      if (path === '/api/messages' && req.method === 'GET') return send(res, 200, { messages: queue.list() });
      const m = /^\/api\/messages\/([\w-]{8,64})\/resend$/.exec(path);
      if (m && req.method === 'POST') {
        const r = queue.resend(m[1]);
        return r ? send(res, 202, { message: r }) : send(res, 409, { error: 'só mensagens que falharam ou foram bloqueadas podem ser reenviadas' });
      }
      // rotas exclusivas do driver de teste
      if (o.driver === 'fake' && path === '/api/__fake/scan' && req.method === 'POST') {
        fake?.scan();
        return send(res, 200, statusBody());
      }
      if (o.driver === 'fake' && path === '/api/__fake/drop' && req.method === 'POST') {
        manager.simulateDrop();
        return send(res, 200, statusBody());
      }
      return send(res, 404, { error: 'não encontrado' });
    } catch (e) {
      return send(res, 400, { error: (e as Error).message });
    }
  };

  const server: Server = createServer((req, res) => {
    handler(req, res).catch((e) => {
      log(`erro: ${(e as Error).message}`);
      if (!res.headersSent) send(res, 500, { error: 'erro interno' });
    });
  });

  return {
    server,
    manager,
    queue,
    token,
    fake: () => fake,
    async start(port: number, host = '127.0.0.1') {
      await new Promise<void>((r) => server.listen(port, host, r));
      if (queue.getSettings().autoConnect) {
        log('Sessão anterior encontrada: reconectando automaticamente…');
        void manager.connect();
      }
      const addr = server.address();
      return typeof addr === 'object' && addr ? addr.port : port;
    },
    async close() {
      clearInterval(heartbeat);
      for (const c of clients) c.end();
      clients.clear();
      queue.close();
      await manager.disconnect(false);
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}
