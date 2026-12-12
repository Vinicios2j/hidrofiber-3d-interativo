/**
 * Backend local (node:http, sem framework): API REST versionada /api/v1, fonte de verdade da logística,
 * sessão por cookie e integração WhatsApp.
 *
 * Segurança:
 * - escuta só em 127.0.0.1; o celular chega pelo proxy do Vite (mesma origem). Host/Origin precisam ser
 *   locais ou um IP da rede local desta máquina (proteção contra DNS rebinding);
 * - sessão em cookie HttpOnly + SameSite=Strict, CSRF por sessão em métodos que alteram estado;
 * - papéis admin / expedicao / motorista verificados em cada rota e no domínio;
 * - token de administrador (Bearer) continua aceito para uso por linha de comando (curl), nunca pela interface;
 * - limite de tentativas de login e de token; corpo JSON limitado; logs sem segredos nem dados pessoais.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { NOTIFICATION_TYPES } from '../../src/logistics/notifications.ts';
import { normalizePhoneE164 } from '../../src/logistics/validation.ts';
import { Auth, parseCookies, SESSION_COOKIE, sessionCookie, type SessionInfo } from './auth.ts';
import { kvGet, openDb } from './db.ts';
import { DomainError, Logistics, type Actor } from './domain.ts';
import { FakeDriver, realDriverFactory, type DriverFactory } from './driver.ts';
import { WhatsAppManager } from './manager.ts';
import { MessageQueue, txWithQueue, type Settings } from './queue.ts';
import { Secrets } from './secure.ts';

export const REAL_MODE_CONFIRMATION = 'ATIVAR ENVIOS REAIS';
export const VERSION = '0.3.0';
export const GPS_PROVIDERS = ['waze', 'google', 'apple', 'here', 'copiar'] as const;

export interface AppOptions {
  dataDir: string;
  authDir: string;
  driver: 'real' | 'fake';
  token?: string;
  allowedOrigins?: string[];
  /** portas do frontend (Vite) que podem ser origem, em loopback e nos IPs da rede local */
  frontendPorts?: number[];
  /** senhas fixas para os usuários de demonstração (só testes) */
  demoPasswords?: Record<string, string>;
  retentionDays?: number;
  queue?: { minIntervalMs?: number; jitterMs?: number; retryBaseMs?: number; maxAttempts?: number; sendTimeoutMs?: number };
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

/** IPv4 privados desta máquina (rede local). Não inclui IPs públicos. */
export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) out.push(a.address);
    }
  }
  return out;
}

const LOOPBACK_NAMES = ['127.0.0.1', 'localhost', '[::1]'];
const isLoopbackIp = (ip: string | undefined) => !!ip && (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1');

export function createApp(o: AppOptions) {
  const log = o.log ?? (() => undefined);
  mkdirSync(o.dataDir, { recursive: true, mode: 0o700 });
  const token = o.token ?? loadOrCreateToken(o.dataDir);
  const db = openDb(o.dataDir);
  const secrets = new Secrets(o.dataDir);
  const auth = new Auth(db);
  const created = auth.ensureDemoUsers(o.dataDir, o.demoPasswords);
  if (created && !o.demoPasswords) log(`Usuários de demonstração criados; senhas temporárias em ${join(o.dataDir, 'credenciais-demo.txt')}.`);

  const ports = o.frontendPorts ?? [5173, 4173];
  const hostNames = () => new Set([...LOOPBACK_NAMES, ...lanAddresses()]);
  const origins = () => {
    const set = new Set(o.allowedOrigins ?? []);
    for (const h of hostNames()) for (const p of ports) set.add(`http://${h}:${p}`);
    return set;
  };

  // ---------- WhatsApp ----------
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
            fake.uncertainNext = prev.uncertainNext;
            fake.hangNext = prev.hangNext;
            fake.autoDeliver = prev.autoDeliver;
          }
          return fake;
        }
      : realDriverFactory(o.authDir);
  const manager = new WhatsAppManager({ factory, driverKind: o.driver === 'fake' ? 'fake (teste)' : 'whatsapp-web.js', log, ...o.manager });
  const queue = new MessageQueue({
    db,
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
  manager.on('ack', (id: string, ack: number) => queue.onAck(id, ack));
  manager.on('logged_out', () => queue.updateSettings({ autoConnect: false }));

  const logistics = new Logistics({ db, secrets, queue });
  const retention = () => {
    const n = logistics.purgeSignatures(o.retentionDays ?? 90);
    if (n) log(`Retenção: ${n} assinatura(s) antiga(s) removida(s).`);
  };
  retention();
  const retentionTimer = setInterval(retention, 12 * 3600_000);
  retentionTimer.unref();

  // ---------- SSE ----------
  type Client = { res: ServerResponse; role: Actor['role'] };
  const clients = new Set<Client>();
  const broadcast = (event: string, data: unknown, roles?: Actor['role'][]) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of clients) if (!roles || roles.includes(c.role)) c.res.write(payload);
  };
  const statusBody = () => ({ ...manager.getStatus(), mode: queue.getSettings().mode });
  manager.on('status', () => broadcast('wa-status', statusBody(), ['admin']));
  queue.on('message', (m) => {
    broadcast('wa-message', m, ['admin']);
    if (m.kind !== 'teste') broadcast('changed', { topic: 'notification' }, ['admin', 'expedicao']);
  });
  queue.on('settings', (s: Settings) => broadcast('wa-settings', s, ['admin']));
  logistics.on('changed', (v: number) => broadcast('changed', { topic: 'logistics', version: v }));
  const heartbeat = setInterval(() => broadcast('ping', { at: new Date().toISOString() }), 20000);

  // ---------- utilidades HTTP ----------
  const fails = new Map<string, number[]>();
  const limited = (k: string, max: number) => {
    const now = Date.now();
    const l = (fails.get(k) ?? []).filter((t) => now - t < 60000);
    fails.set(k, l);
    return l.length >= max;
  };
  const fail = (k: string) => fails.get(k)?.push(Date.now()) ?? fails.set(k, [Date.now()]);

  const clientIp = (req: IncomingMessage) => {
    const xff = String(req.headers['x-forwarded-for'] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    // o proxy do Vite (xfwd) acrescenta o IP real no fim; só confiamos nele se a conexão veio do loopback
    return isLoopbackIp(req.socket.remoteAddress) && xff.length ? xff[xff.length - 1] : (req.socket.remoteAddress ?? '');
  };
  const fromThisComputer = (req: IncomingMessage) => isLoopbackIp(req.socket.remoteAddress) && isLoopbackIp(clientIp(req));

  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
  const send = (res: ServerResponse, code: number, body: unknown, extra: Record<string, string> = {}) => {
    res.writeHead(code, { ...headers, ...extra });
    res.end(JSON.stringify(body));
  };
  const readJson = (req: IncomingMessage, max = 64 * 1024): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > max) {
          reject(new DomainError(413, 'corpo muito grande'));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => {
        if (!chunks.length) return resolve({});
        try {
          const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
        } catch {
          reject(new DomainError(400, 'JSON inválido'));
        }
      });
      req.on('error', reject);
    });
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

  const bearerAdmin = (req: IncomingMessage): SessionInfo | null => {
    const h = req.headers.authorization ?? '';
    if (!h.startsWith('Bearer ')) return null;
    const given = Buffer.from(h.slice(7));
    const want = Buffer.from(token);
    if (given.length === want.length && timingSafeEqual(given, want)) return { user: { id: 'cli-admin', username: 'token', name: 'Administrador (token)', role: 'admin', driverId: null }, csrf: '' };
    return null;
  };

  const sessionView = (s: SessionInfo) => ({ user: s.user, csrf: s.csrf, preferences: s.user.id === 'cli-admin' ? { gpsProvider: 'waze' } : auth.getPreference(s.user.id) });
  const setCookie = (sid: string) => ({ 'set-cookie': sessionCookie(sid) });

  const accessInfo = async () => {
    const ips = lanAddresses();
    const port = ports[0];
    const urls = ips.map((ip) => `http://${ip}:${port}/motorista/`);
    const qr = urls[0] ? await QRCode.toDataURL(urls[0], { margin: 1, width: 240 }) : null;
    return { ips, port, desktopUrl: `http://127.0.0.1:${port}/#logistica`, driverUrls: urls, qr };
  };

  // ---------- rotas ----------
  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://local');
    const path = url.pathname;
    const method = req.method ?? 'GET';
    const hostName = (req.headers.host ?? '').replace(/:\d+$/, '');
    if (!hostNames().has(hostName)) return send(res, 421, { error: 'host não permitido' });
    const origin = req.headers.origin;
    if (origin && !origins().has(origin)) return send(res, 403, { error: 'origem não permitida' });
    if (method === 'OPTIONS') return send(res, 405, { error: 'método não permitido' });
    if (!path.startsWith('/api/')) return send(res, 404, { error: 'não encontrado' });

    if ((path === '/api/v1/health' || path === '/api/health') && method === 'GET')
      return send(res, 200, { ok: true, version: VERSION, driver: o.driver === 'fake' ? 'fake' : 'whatsapp-web.js' });

    const ip = clientIp(req);
    const cookies = parseCookies(req.headers.cookie);
    const sid = cookies[SESSION_COOKIE];

    // ----- autenticação (públicas) -----
    if (path === '/api/v1/auth/session' && method === 'GET') {
      const s = auth.session(sid);
      // anônimo responde 200 com user null (BUG-013: um 401 aqui virava erro no console da página 3D); rotas protegidas seguem com 401
      return s ? send(res, 200, { ...sessionView(s), localAvailable: fromThisComputer(req) }) : send(res, 200, { user: null, localAvailable: fromThisComputer(req) });
    }
    if (path === '/api/v1/auth/login' && method === 'POST') {
      if (limited(`login:${ip}`, 10)) return send(res, 429, { error: 'Muitas tentativas. Aguarde um minuto.' });
      const b = await readJson(req);
      const r = auth.login(str(b.username, 40), str(b.password, 200));
      if (!r) {
        fail(`login:${ip}`);
        return send(res, 401, { error: 'Usuário ou senha incorretos.' });
      }
      log(`Login: ${r.info.user.username} (${r.info.user.role}).`);
      return send(res, 200, sessionView(r.info), setCookie(r.sid));
    }
    if (path === '/api/v1/auth/local' && method === 'POST') {
      if (!fromThisComputer(req)) return send(res, 403, { error: 'Disponível só no próprio computador que roda o sistema.' });
      const r = auth.loginLocalAdmin();
      log('Login local do administrador (loopback).');
      return send(res, 200, sessionView(r.info), setCookie(r.sid));
    }
    if (path === '/api/v1/auth/pair' && method === 'POST') {
      if (limited(`pair:${ip}`, 10)) return send(res, 429, { error: 'Muitas tentativas. Aguarde um minuto.' });
      const b = await readJson(req);
      const r = auth.redeemPairing(str(b.code, 64));
      if (!r) {
        fail(`pair:${ip}`);
        return send(res, 401, { error: 'Código de acesso inválido, usado ou expirado. Peça um novo QR ao administrador.' });
      }
      log(`Acesso por código: ${r.info.user.username}.`);
      return send(res, 200, sessionView(r.info), setCookie(r.sid));
    }

    // ----- daqui em diante: sessão (cookie + CSRF) ou token de administrador -----
    if (limited(`token:${ip}`, 20)) return send(res, 429, { error: 'muitas tentativas; aguarde um minuto' });
    let s = auth.session(sid);
    let viaCookie = !!s;
    if (!s && req.headers.authorization) {
      s = bearerAdmin(req);
      viaCookie = false;
      if (!s) fail(`token:${ip}`);
    }
    if (!s) return send(res, 401, { error: 'Entre com seu usuário para continuar.' });
    if (viaCookie && method !== 'GET' && req.headers['x-csrf-token'] !== s.csrf) return send(res, 403, { error: 'Proteção CSRF: recarregue a página e tente de novo.' });
    const actor: Actor = s.user;
    const admin = () => {
      if (actor.role !== 'admin') throw new DomainError(403, 'Somente o administrador.');
    };

    try {
      if (path === '/api/v1/auth/logout' && method === 'POST') {
        auth.logout(sid);
        return send(res, 200, { ok: true }, { 'set-cookie': sessionCookie('', 0) });
      }
      if (path === '/api/v1/events' && method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
        res.write(`event: hello\ndata: ${JSON.stringify({ role: actor.role })}\n\n`);
        if (actor.role === 'admin') res.write(`event: wa-status\ndata: ${JSON.stringify(statusBody())}\n\n`);
        const c = { res, role: actor.role };
        clients.add(c);
        req.on('close', () => clients.delete(c));
        return;
      }
      if (path === '/api/v1/state' && method === 'GET') return send(res, 200, logistics.snapshot(actor));
      if (path === '/api/v1/me/preferences' && method === 'GET') return send(res, 200, auth.getPreference(actor.id));
      if (path === '/api/v1/me/preferences' && method === 'PUT') {
        const b = await readJson(req);
        const p = str(b.gpsProvider, 20);
        if (!(GPS_PROVIDERS as readonly string[]).includes(p)) return send(res, 400, { error: 'provedor de GPS inválido' });
        if (actor.id !== 'cli-admin') auth.setPreference(actor.id, p);
        return send(res, 200, { gpsProvider: p });
      }
      if (path === '/api/v1/orders' && method === 'POST') return send(res, 201, { order: logistics.createOrder(actor, await readJson(req)) });
      let m = /^\/api\/v1\/orders\/([\w-]{1,64})\/confirm$/.exec(path);
      if (m && method === 'POST') {
        logistics.confirmOrder(actor, m[1], await readJson(req));
        return send(res, 200, { ok: true });
      }
      if (path === '/api/v1/routes' && method === 'POST') return send(res, 201, { route: logistics.createRoute(actor, await readJson(req)) });
      m = /^\/api\/v1\/routes\/([\w-]{1,64})\/(start|next|archive)$/.exec(path);
      if (m && method === 'POST') {
        if (m[2] === 'start') logistics.startRoute(actor, m[1]);
        else if (m[2] === 'next') logistics.nextStop(actor, m[1]);
        else logistics.archiveRoute(actor, m[1]);
        return send(res, 200, { ok: true });
      }
      m = /^\/api\/v1\/routes\/([\w-]{1,64})\/stops\/([\w-]{1,64})\/(navigate|arrive|delay|contact|occurrence|complete)$/.exec(path);
      if (m && method === 'POST') {
        const [, rid, oid, act] = m;
        const b = await readJson(req, act === 'complete' ? 512 * 1024 : 64 * 1024);
        if (act === 'navigate') logistics.navigate(actor, rid, oid, b);
        else if (act === 'arrive') logistics.arrive(actor, rid, oid, b);
        else if (act === 'delay') logistics.delay(actor, rid, oid);
        else if (act === 'contact') logistics.contact(actor, rid, oid, b);
        else if (act === 'occurrence') logistics.occurrence(actor, rid, oid, b);
        else return send(res, 201, logistics.complete(actor, rid, oid, b));
        return send(res, 200, { ok: true });
      }
      m = /^\/api\/v1\/receipts\/([\w-]{1,64})\/signature$/.exec(path);
      if (m && method === 'GET') return send(res, 200, { signature: logistics.signature(actor, m[1]) });
      if (path === '/api/v1/demo/reset' && method === 'POST') {
        logistics.resetDemo(actor);
        return send(res, 200, { ok: true });
      }

      // ----- acesso pelo celular (administração) -----
      if (path === '/api/v1/access' && method === 'GET') {
        admin();
        return send(res, 200, { ...(await accessInfo()), drivers: auth.drivers() });
      }
      if (path === '/api/v1/access/pairing' && method === 'POST') {
        admin();
        const b = await readJson(req);
        const p = auth.createPairing(str(b.driver, 40));
        const info = await accessInfo();
        // o código vai no fragmento (#): não aparece em logs de servidor nem no cabeçalho Referer
        const urls = (info.driverUrls.length ? info.driverUrls : [`http://127.0.0.1:${info.port}/motorista/`]).map((u) => `${u}#acesso=${p.code}`);
        return send(res, 201, { user: p.user, expiresAt: p.expiresAt, url: urls[0], qr: await QRCode.toDataURL(urls[0], { margin: 1, width: 240 }) });
      }

      // ----- WhatsApp (somente administrador) -----
      if (path.startsWith('/api/v1/whatsapp/') || path.startsWith('/api/v1/__fake/')) admin();
      if (path === '/api/v1/whatsapp/status' && method === 'GET') return send(res, 200, statusBody());
      if (path === '/api/v1/whatsapp/connect' && method === 'POST') {
        await manager.connect();
        return send(res, 202, statusBody());
      }
      if (path === '/api/v1/whatsapp/disconnect' && method === 'POST') {
        const b = await readJson(req);
        await manager.disconnect(b.logout === true);
        queue.updateSettings({ autoConnect: false });
        return send(res, 200, statusBody());
      }
      if (path === '/api/v1/whatsapp/settings' && method === 'GET') return send(res, 200, queue.getSettings());
      if (path === '/api/v1/whatsapp/settings' && method === 'PUT') {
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
          const added = nums.filter((n) => !cur.allowlist.includes(n));
          if (added.length && b.consent !== true) return send(res, 400, { error: 'Confirme que cada número novo pertence a alguém que autorizou receber mensagens de teste.' });
          const consent: Record<string, string> = {};
          for (const n of nums) consent[n] = cur.consent[n] ?? new Date().toISOString();
          patch.allowlist = nums;
          patch.consent = consent;
          if (cur.mode === 'real' && !nums.length) patch.mode = 'demo';
        }
        return send(res, 200, queue.updateSettings(patch));
      }
      if (path === '/api/v1/whatsapp/mode' && method === 'POST') {
        const b = await readJson(req);
        if (b.mode === 'demo') {
          queue.updateSettings({ mode: 'demo' });
          log('Modo DEMONSTRAÇÃO ativado.');
          broadcast('wa-status', statusBody(), ['admin']);
          return send(res, 200, statusBody());
        }
        if (b.mode !== 'real') return send(res, 400, { error: 'modo inválido' });
        if (b.confirmation !== REAL_MODE_CONFIRMATION || b.acknowledgeRisk !== true)
          return send(res, 400, { error: `Para ativar envios reais digite exatamente "${REAL_MODE_CONFIRMATION}" e aceite os riscos.` });
        if (!queue.getSettings().allowlist.length) return send(res, 400, { error: 'Cadastre ao menos um número autorizado antes de ativar envios reais.' });
        queue.updateSettings({ mode: 'real', realEnabledAt: new Date().toISOString() });
        log('Modo REAL ativado pelo administrador.');
        broadcast('wa-status', statusBody(), ['admin']);
        return send(res, 200, statusBody());
      }
      if (path === '/api/v1/whatsapp/test' && method === 'POST') {
        const b = await readJson(req);
        const to = normalizePhoneE164(str(b.to, 20));
        if (!to) return send(res, 400, { error: 'telefone inválido' });
        const text = str(b.text, 500).trim() || 'Mensagem de teste da integração WhatsApp — Hidro Fiber Gestão & Logística (demonstração).';
        const r = txWithQueue(db, queue, () => queue.enqueue({ key: `teste:${to}:${Math.floor(Date.now() / 60000)}`, kind: 'teste', orderId: null, orderCode: null, to, text }));
        return send(res, r.duplicate ? 200 : 202, r);
      }
      if (path === '/api/v1/whatsapp/messages' && method === 'GET') return send(res, 200, { messages: queue.list() });
      m = /^\/api\/v1\/whatsapp\/messages\/([\w-]{8,64})\/(resend|confirm-delivered)$/.exec(path);
      if (m && method === 'POST') {
        const b = await readJson(req);
        if (m[2] === 'confirm-delivered') {
          const r = queue.markDelivered(m[1]);
          return r ? send(res, 200, { message: r }) : send(res, 409, { error: 'só mensagens com envio incerto' });
        }
        const r = queue.resend(m[1], { confirmNotDelivered: b.confirmNotDelivered === true });
        return r.ok ? send(res, 202, { message: r.message }) : send(res, 409, { error: r.error });
      }
      // notificações legadas pelo cliente não existem mais: o servidor gera as notificações pelos eventos
      if (o.driver === 'fake' && path === '/api/v1/__fake/scan' && method === 'POST') {
        fake?.scan();
        return send(res, 200, statusBody());
      }
      if (o.driver === 'fake' && path === '/api/v1/__fake/drop' && method === 'POST') {
        manager.simulateDrop();
        return send(res, 200, statusBody());
      }
      if (o.driver === 'fake' && path === '/api/v1/__fake/ack' && method === 'POST') {
        const b = await readJson(req);
        queue.onAck(str(b.remoteId, 80), Number(b.ack));
        return send(res, 200, { ok: true });
      }
      if (o.driver === 'fake' && path === '/api/v1/__fake/sent' && method === 'GET') return send(res, 200, { sent: fake?.sent.length ?? 0 });
      return send(res, 404, { error: 'não encontrado' });
    } catch (e) {
      if (e instanceof DomainError) return send(res, e.status, { error: e.message, fields: e.fields });
      throw e;
    }
  };

  const server: Server = createServer((req, res) => {
    handler(req, res).catch((e) => {
      log(`erro interno: ${(e as Error).message}`);
      if (!res.headersSent) send(res, 500, { error: 'erro interno' });
    });
  });

  return {
    server,
    manager,
    queue,
    logistics,
    auth,
    db,
    token,
    fake: () => fake,
    async start(port: number, host = '127.0.0.1') {
      await new Promise<void>((r, j) => {
        server.once('error', j);
        server.listen(port, host, () => {
          server.off('error', j);
          r();
        });
      });
      // migração: banco novo (sem preferência gravada) + sessão whatsapp-web.js já salva em disco → reconecta (só conecta; modo continua demonstração)
      const fresh = kvGet(db, 'whatsapp.settings') === undefined;
      if (fresh && o.driver !== 'fake' && o.authDir && existsSync(join(o.authDir, 'session-hidrofiber-demo'))) queue.updateSettings({ autoConnect: true });
      if (queue.getSettings().autoConnect) {
        log('Sessão anterior encontrada: reconectando automaticamente…');
        void manager.connect();
      }
      queue.kick();
      const addr = server.address();
      return typeof addr === 'object' && addr ? addr.port : port;
    },
    async close() {
      clearInterval(heartbeat);
      clearInterval(retentionTimer);
      for (const c of clients) c.res.end();
      clients.clear();
      queue.close();
      await manager.disconnect(false);
      await new Promise<void>((r) => server.close(() => r()));
      db.close();
    },
  };
}
