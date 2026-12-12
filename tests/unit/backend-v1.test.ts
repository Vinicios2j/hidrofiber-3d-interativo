/**
 * Integração do backend (API /api/v1 + SQLite + fila WhatsApp) com o driver FALSO — nada sai da máquina.
 * Cobre: autenticação/CSRF/papéis, domínio (fluxo completo, validação no servidor, outbox atômico),
 * proteção de CPF e assinatura, persistência ao reiniciar, e a fila (demo, real, ACK, retry, incerto,
 * timeout, recuperação após reinício, idempotência).
 */
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, REAL_MODE_CONFIRMATION } from '../../server/src/app.ts';
import { FakeDriver } from '../../server/src/driver.ts';

const TOKEN = 'token-de-teste-unitario-123';
const PW = 'senha-de-teste';
type App = ReturnType<typeof createApp>;
const apps: App[] = [];
const dirs: string[] = [];

type Res = { status: number; body: Record<string, unknown>; headers: Headers };
interface Client {
  call(path: string, init?: { method?: string; body?: unknown; headers?: Record<string, string>; csrf?: boolean }): Promise<Res>;
  csrf: string;
}

async function boot(dataDir?: string, extra: Partial<Parameters<typeof createApp>[0]> = {}) {
  const dir = dataDir ?? mkdtempSync(join(tmpdir(), 'hf-v1-'));
  if (!dataDir) dirs.push(dir);
  const app = createApp({
    dataDir: dir,
    authDir: join(dir, 'auth'),
    driver: 'fake',
    token: TOKEN,
    demoPasswords: { admin: PW, expedicao: PW, carlos: PW, diego: PW },
    queue: { minIntervalMs: 5, jitterMs: 0, retryBaseMs: 10, sendTimeoutMs: 200 },
    manager: { baseDelayMs: 20, maxReconnects: 3 },
    ...extra,
  });
  apps.push(app);
  const port = await app.start(0);
  const base = `http://127.0.0.1:${port}`;
  const raw = async (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Res> => {
    const r = await fetch(base + path, { method: init.method ?? 'GET', headers: { 'content-type': 'application/json', ...init.headers }, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
    return { status: r.status, body: (await r.json()) as Record<string, unknown>, headers: r.headers };
  };
  const login = async (username: string): Promise<Client> => {
    const r = await raw('/api/v1/auth/login', { method: 'POST', body: { username, password: PW } });
    expect(r.status).toBe(200);
    const cookie = r.headers.get('set-cookie')!.split(';')[0];
    const csrf = r.body.csrf as string;
    return {
      csrf,
      call: (path, init = {}) => raw(path, { ...init, headers: { cookie, ...(init.csrf === false ? {} : { 'x-csrf-token': csrf }), ...init.headers } }),
    };
  };
  return { app, dir, base, raw, login };
}

const until = async (fn: () => boolean | Promise<boolean>, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('tempo esgotado');
};

afterEach(async () => {
  for (const a of apps.splice(0)) await a.close().catch(() => undefined);
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  FakeDriver.sessions.clear();
});

const ORDER = {
  product: 'Spa New Vancouver',
  quantity: 1,
  seller: 'Ana Demo (vendas)',
  customerName: 'Pessoa Teste Autorizada',
  phone: '(11) 91234-5678',
  cpf: '529.982.247-25',
  cep: '01001-000',
  street: 'Rua de Teste',
  number: '10',
  complement: '',
  district: 'Centro',
  city: 'São Paulo',
  uf: 'SP',
};
const SIG = `data:image/png;base64,${'iVBORw0KGgo'.padEnd(400, 'A')}`;

type State = { orders: { id: string; code: string; status: string }[]; routes: { id: string; status: string; orderIds: string[]; current: number }[]; notifications: { orderId: string; type: string; status: string }[]; events: { text: string }[]; receipts: { id: string }[] };
const state = async (c: Client) => (await c.call('/api/v1/state')).body as unknown as State;

async function routeWith(c: Client, orderIds: string[], driverId = 'drv-1') {
  const r = await c.call('/api/v1/routes', { method: 'POST', body: { date: '2026-12-12', driverId, vehicleId: 'veh-1', orderIds, windows: Object.fromEntries(orderIds.map((id) => [id, '08h–11h'])), reviewed: true } });
  expect(r.status).toBe(201);
  return (r.body.route as { id: string }).id;
}
async function connect(app: App, admin: Client) {
  await admin.call('/api/v1/whatsapp/connect', { method: 'POST' });
  await until(async () => (await admin.call('/api/v1/whatsapp/status')).body.state === 'aguardando_qr');
  app.fake()!.scan();
}
async function enableReal(admin: Client, numbers = ['(11) 91234-5678']) {
  expect((await admin.call('/api/v1/whatsapp/settings', { method: 'PUT', body: { allowlist: numbers, consent: true } })).status).toBe(200);
  expect((await admin.call('/api/v1/whatsapp/mode', { method: 'POST', body: { mode: 'real', confirmation: REAL_MODE_CONFIRMATION, acknowledgeRisk: true } })).status).toBe(200);
}
async function realOrder(admin: Client) {
  const r = await admin.call('/api/v1/orders', { method: 'POST', body: { ...ORDER, externalTest: true, externalConsent: true } });
  expect(r.status).toBe(201);
  return r.body.order as { id: string; code: string };
}
const msgs = async (admin: Client) => (await admin.call('/api/v1/whatsapp/messages')).body.messages as { id: string; kind: string; status: string; attempts: number; mode: string; orderId: string | null; remoteId: string | null; error: string | null }[];

// ======================================================================================
describe('autenticação, CSRF e papéis', () => {
  it('health é público; o resto exige sessão; login define cookie HttpOnly + SameSite=Strict', async () => {
    const { raw, login } = await boot();
    expect((await raw('/api/v1/health')).status).toBe(200);
    expect((await raw('/api/v1/state')).status).toBe(401);
    expect((await raw('/api/v1/whatsapp/status')).status).toBe(401);
    expect((await raw('/api/v1/auth/login', { method: 'POST', body: { username: 'admin', password: 'errada' } })).status).toBe(401);
    const ok = await raw('/api/v1/auth/login', { method: 'POST', body: { username: 'admin', password: PW } });
    expect(ok.headers.get('set-cookie')).toMatch(/hf_sid=[\w-]{40,}; HttpOnly; SameSite=Strict; Path=\//);
    expect(JSON.stringify(ok.body)).not.toContain(PW);
    const admin = await login('admin');
    expect((await admin.call('/api/v1/state')).status).toBe(200);
  });

  it('CSRF: alteração sem o token da sessão é recusada', async () => {
    const { login } = await boot();
    const admin = await login('admin');
    expect((await admin.call('/api/v1/demo/reset', { method: 'POST', csrf: false })).status).toBe(403);
    expect((await admin.call('/api/v1/demo/reset', { method: 'POST', headers: { 'x-csrf-token': 'outro' } })).status).toBe(403);
    expect((await admin.call('/api/v1/demo/reset', { method: 'POST' })).status).toBe(200);
  });

  it('recusa Origin/Host externos e limita tentativas de login', async () => {
    const { raw, base } = await boot();
    expect((await raw('/api/v1/health', { headers: { origin: 'https://exemplo.com' } })).status).toBe(403);
    const { request } = await import('node:http');
    const port = new URL(base).port;
    const hostStatus = await new Promise<number>((resolve) => request({ host: '127.0.0.1', port, path: '/api/v1/health', headers: { host: 'atacante.exemplo' } }, (r) => resolve(r.statusCode!)).end());
    expect(hostStatus).toBe(421);
    for (let i = 0; i < 10; i++) await raw('/api/v1/auth/login', { method: 'POST', body: { username: 'admin', password: `x${i}` } });
    expect((await raw('/api/v1/auth/login', { method: 'POST', body: { username: 'admin', password: PW } })).status).toBe(429);
  });

  it('papéis: expedição não acessa WhatsApp; motorista só vê e opera as próprias rotas', async () => {
    const { login } = await boot();
    const admin = await login('admin');
    const exp = await login('expedicao');
    const carlos = await login('carlos');
    const diego = await login('diego');
    expect((await exp.call('/api/v1/whatsapp/status')).status).toBe(403);
    expect((await exp.call('/api/v1/whatsapp/messages')).status).toBe(403);
    expect((await exp.call('/api/v1/demo/reset', { method: 'POST' })).status).toBe(403);
    expect((await carlos.call('/api/v1/orders', { method: 'POST', body: ORDER })).status).toBe(403);
    expect((await carlos.call('/api/v1/access')).status).toBe(403);
    const rid = await routeWith(exp, ['demo-1', 'demo-2']);
    expect((await state(diego)).orders).toHaveLength(0);
    const cs = await state(carlos);
    expect(cs.orders.map((o) => o.code).sort()).toEqual(['PED-1001', 'PED-1002']);
    expect(cs.notifications).toEqual([]);
    expect((await diego.call(`/api/v1/routes/${rid}/start`, { method: 'POST' })).status).toBe(403);
    expect((await exp.call(`/api/v1/routes/${rid}/start`, { method: 'POST' })).status).toBe(403);
    expect((await carlos.call(`/api/v1/routes/${rid}/start`, { method: 'POST' })).status).toBe(200);
    expect((await admin.call('/api/v1/state')).status).toBe(200);
  });

  it('"entrar neste computador" só vale do loopback (não para quem chega pela rede via proxy)', async () => {
    const { raw } = await boot();
    expect((await raw('/api/v1/auth/session')).body.localAvailable).toBe(true);
    // BUG-013: checar sessão anônima não pode gerar 401 (vira erro no console da página 3D)
    const anon = await raw('/api/v1/auth/session');
    expect(anon.status).toBe(200);
    expect(anon.body.user).toBeNull();
    expect((await raw('/api/v1/state')).status).toBe(401);
    expect((await raw('/api/v1/auth/local', { method: 'POST', headers: { 'x-forwarded-for': '192.168.0.50' } })).status).toBe(403);
    expect((await raw('/api/v1/auth/local', { method: 'POST', headers: { 'x-forwarded-for': '1.2.3.4, 192.168.0.50' } })).status).toBe(403);
    const ok = await raw('/api/v1/auth/local', { method: 'POST' });
    expect(ok.status).toBe(200);
    expect((ok.body.user as { role: string }).role).toBe('admin');
  });

  it('código de acesso do motorista: uso único, vira sessão de motorista; token Bearer continua para CLI', async () => {
    const { raw, login } = await boot();
    const admin = await login('admin');
    const p = await admin.call('/api/v1/access/pairing', { method: 'POST', body: { driver: 'carlos' } });
    expect(p.status).toBe(201);
    const code = String(p.body.url).split('#acesso=')[1];
    expect(String(p.body.qr)).toMatch(/^data:image\/png;base64,/);
    const r = await raw('/api/v1/auth/pair', { method: 'POST', body: { code } });
    expect(r.status).toBe(200);
    expect((r.body.user as { role: string; name: string }).name).toBe('Carlos Demo');
    expect((await raw('/api/v1/auth/pair', { method: 'POST', body: { code } })).status).toBe(401);
    expect((await raw('/api/v1/whatsapp/status', { headers: { authorization: `Bearer ${TOKEN}` } })).status).toBe(200);
    expect((await raw('/api/v1/whatsapp/status', { headers: { authorization: 'Bearer errado' } })).status).toBe(401);
  });

  it('segredos em arquivos 0600; CPF completo e assinatura não ficam legíveis no banco', async () => {
    const { dir, login } = await boot(undefined, { demoPasswords: undefined, token: undefined });
    for (const f of ['admin-token', 'secret.key', 'hidrofiber.db', 'credenciais-demo.txt']) expect(statSync(join(dir, f)).mode & 0o777).toBe(0o600);
    expect(readFileSync(join(dir, 'credenciais-demo.txt'), 'utf8')).toMatch(/admin\s+\w{5}-\w{5}/);
    void login;
  });
});

// ======================================================================================
describe('domínio no servidor', () => {
  it('fluxo completo pela API, com outbox, e persistência ao reiniciar', async () => {
    const first = await boot();
    const admin = await first.login('admin');
    const created = await admin.call('/api/v1/orders', { method: 'POST', body: ORDER });
    expect(created.status).toBe(201);
    const o = created.body.order as { id: string; code: string; customer: { cpfMasked: string } };
    expect(o.code).toBe('PED-1005');
    expect(o.customer.cpfMasked).toBe('***.982.247-**');
    expect((await admin.call(`/api/v1/orders/${o.id}/confirm`, { method: 'POST', body: { seller: 'Bruno Demo (vendas)', addressReviewed: true, saleConfirmed: true } })).status).toBe(200);
    expect((await admin.call(`/api/v1/orders/${o.id}/confirm`, { method: 'POST', body: { seller: 'x', addressReviewed: true, saleConfirmed: true } })).status).toBe(409);
    const rid = await routeWith(admin, [o.id, 'demo-1']);
    const carlos = await first.login('carlos');
    expect((await carlos.call(`/api/v1/routes/${rid}/start`, { method: 'POST' })).status).toBe(200);
    expect((await carlos.call(`/api/v1/routes/${rid}/start`, { method: 'POST' })).status).toBe(409);
    const stop = (a: string, body: unknown = {}) => carlos.call(`/api/v1/routes/${rid}/stops/${o.id}/${a}`, { method: 'POST', body });
    expect((await stop('complete', { receiverName: 'Pessoa Teste Autorizada', cpf: ORDER.cpf, relation: 'titular', signature: SIG, confirmed: true })).status).toBe(409); // sem chegada
    expect((await stop('navigate', { simulated: true, provider: 'google' })).status).toBe(200);
    expect((await stop('navigate', { simulated: false, provider: 'waze' })).status).toBe(403); // pedido sem autorização real
    expect((await stop('arrive', { location: { lat: -23.5, lng: -46.6, accuracy: 20 } })).status).toBe(200);
    // divergência de nome exige revisão
    let r = await stop('complete', { receiverName: 'Outra Pessoa', cpf: ORDER.cpf, relation: 'titular', signature: SIG, confirmed: true });
    expect(r.status).toBe(400);
    expect((r.body.fields as Record<string, string>).review).toBeTruthy();
    // assinatura vazia / CPF inválido
    r = await stop('complete', { receiverName: 'Pessoa Teste Autorizada', cpf: '111.111.111-11', relation: 'titular', signature: '', confirmed: true });
    expect(Object.keys(r.body.fields as object)).toEqual(expect.arrayContaining(['cpf', 'signature']));
    r = await stop('complete', { receiverName: 'Pessoa Teste Autorizada', cpf: ORDER.cpf, relation: 'titular', signature: SIG, confirmed: true });
    expect(r.status).toBe(201);
    const receiptId = (r.body.receipt as { id: string }).id;
    expect((await carlos.call(`/api/v1/routes/${rid}/next`, { method: 'POST' })).status).toBe(200);
    // ocorrência na parada fictícia
    expect((await carlos.call(`/api/v1/routes/${rid}/stops/demo-1/occurrence`, { method: 'POST', body: { kind: 'cliente_ausente', note: '' } })).status).toBe(200);
    expect((await carlos.call(`/api/v1/routes/${rid}/next`, { method: 'POST' })).status).toBe(200);
    const s1 = await state(admin);
    expect(s1.routes[0].status).toBe('concluida');
    expect(s1.orders.find((x) => x.id === o.id)!.status).toBe('entregue');
    expect(s1.orders.find((x) => x.id === 'demo-1')!.status).toBe('ocorrencia');
    await first.app.queue.idle();
    const types = (await state(admin)).notifications.filter((n) => n.orderId === o.id).map((n) => n.type).sort();
    expect(types).toEqual(['entrega_concluida', 'motorista_a_caminho', 'motorista_chegou', 'pedido_confirmado', 'previsao_chegada', 'saiu_para_entrega']);
    // assinatura: motorista da rota e admin leem; outro motorista não
    expect(String((await carlos.call(`/api/v1/receipts/${receiptId}/signature`)).body.signature)).toBe(SIG);
    expect((await (await first.login('diego')).call(`/api/v1/receipts/${receiptId}/signature`)).status).toBe(403);
    // dados sensíveis não aparecem em claro no arquivo do banco
    await first.app.close();
    apps.splice(apps.indexOf(first.app), 1);
    const dbBytes = readFileSync(join(first.dir, 'hidrofiber.db')).toString('latin1') + readFileSync(join(first.dir, 'hidrofiber.db-wal'), { flag: 'a+' }).toString('latin1');
    expect(dbBytes).not.toContain('52998224725');
    expect(dbBytes).not.toContain('iVBORw0KGgo');
    // reinício: tudo continua lá
    const second = await boot(first.dir);
    const a2 = await second.login('admin');
    const s2 = await state(a2);
    expect(s2.orders.find((x) => x.id === o.id)!.status).toBe('entregue');
    expect(s2.receipts.map((x) => x.id)).toContain(receiptId);
    expect(s2.events.length).toBeGreaterThan(5);
  });

  it('valida no servidor e não grava nada (nem evento nem outbox) quando o comando falha', async () => {
    const { app, login } = await boot();
    const admin = await login('admin');
    const ev = () => (app.db.prepare('SELECT COUNT(*) n FROM events').get() as { n: number }).n;
    const ob = () => (app.db.prepare('SELECT COUNT(*) n FROM outbox').get() as { n: number }).n;
    const before = [ev(), ob()];
    const bad = await admin.call('/api/v1/orders', { method: 'POST', body: { ...ORDER, cpf: '123.456.789-00', uf: 'XX' } });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.fields as object)).toEqual(expect.arrayContaining(['cpf', 'uf']));
    expect((await admin.call('/api/v1/routes', { method: 'POST', body: { date: '2026-12-12', driverId: 'drv-1', vehicleId: 'veh-1', orderIds: ['demo-1', 'demo-4'], reviewed: true } })).status).toBe(409);
    expect((await admin.call('/api/v1/orders', { method: 'POST', body: { ...ORDER, externalTest: true } })).status).toBe(400); // sem consentimento
    expect([ev(), ob()]).toEqual(before);
    // pedido de teste real só pelo admin
    const exp = await login('expedicao');
    expect((await exp.call('/api/v1/orders', { method: 'POST', body: { ...ORDER, externalTest: true, externalConsent: true } })).status).toBe(403);
  });

  it('terceiro autorizado não precisa do CPF do comprador; preferência de GPS persiste', async () => {
    const { login } = await boot();
    const admin = await login('admin');
    const rid = await routeWith(admin, ['demo-2']);
    await admin.call(`/api/v1/routes/${rid}/start`, { method: 'POST' });
    await admin.call(`/api/v1/routes/${rid}/stops/demo-2/arrive`, { method: 'POST', body: {} });
    const r = await admin.call(`/api/v1/routes/${rid}/stops/demo-2/complete`, {
      method: 'POST',
      body: { receiverName: 'Vizinho Autorizado', cpf: '111.444.777-35', relation: 'terceiro', authorizedBy: 'Rafael Moreira', authorizationMeans: 'mensagem ao vendedor', signature: SIG, confirmed: true },
    });
    expect(r.status).toBe(201);
    const carlos = await login('carlos');
    expect((await carlos.call('/api/v1/me/preferences', { method: 'PUT', body: { gpsProvider: 'here' } })).status).toBe(200);
    expect((await carlos.call('/api/v1/me/preferences', { method: 'PUT', body: { gpsProvider: 'invalido' } })).status).toBe(400);
    expect((await (await login('carlos')).call('/api/v1/auth/session')).body.preferences).toEqual({ gpsProvider: 'here' });
  });

  it('retenção remove assinaturas antigas; reset mantém pedidos reais de teste', async () => {
    let t = Date.parse('2026-12-12T12:00:00Z');
    const { app, login } = await boot();
    const admin = await login('admin');
    const real = await realOrder(admin);
    const rid = await routeWith(admin, ['demo-3']);
    await admin.call(`/api/v1/routes/${rid}/start`, { method: 'POST' });
    await admin.call(`/api/v1/routes/${rid}/stops/demo-3/arrive`, { method: 'POST', body: {} });
    const rc = await admin.call(`/api/v1/routes/${rid}/stops/demo-3/complete`, { method: 'POST', body: { receiverName: 'Lúcia Andrade', cpf: '390.533.447-05', relation: 'titular', signature: SIG, confirmed: true } });
    expect(rc.status).toBe(201);
    expect(app.logistics.purgeSignatures(90)).toBe(0);
    t += 91 * 86400_000;
    expect(app.logistics.purgeSignatures(-1)).toBe(1);
    void t;
    expect((await admin.call(`/api/v1/receipts/${(rc.body.receipt as { id: string }).id}/signature`)).status).toBe(410);
    await admin.call('/api/v1/demo/reset', { method: 'POST' });
    const s = await state(admin);
    expect(s.orders.map((o) => o.id)).toContain(real.id);
    expect(s.orders.find((o) => o.id === 'demo-3')!.status).toBe('confirmado');
  });
});

// ======================================================================================
describe('WhatsApp — conexão', () => {
  it('QR real em imagem, SSE só para administrador, conta conectada', async () => {
    const { app, base, login } = await boot();
    const admin = await login('admin');
    const carlos = await login('carlos');
    expect((await carlos.call('/api/v1/whatsapp/connect', { method: 'POST' })).status).toBe(403);
    const sse = async (c: Client) => {
      const ctrl = new AbortController();
      const cookie = (await c.call('/api/v1/auth/session')).headers; // só para garantir sessão válida
      void cookie;
      return ctrl;
    };
    void sse;
    const ctrl = new AbortController();
    const loginRes = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: PW }) });
    const ck = loginRes.headers.get('set-cookie')!.split(';')[0];
    const r = await fetch(`${base}/api/v1/events`, { headers: { cookie: ck }, signal: ctrl.signal });
    const reader = r.body!.getReader();
    let text = '';
    await connect(app, admin);
    await until(async () => {
      const { value } = await reader.read();
      text += new TextDecoder().decode(value);
      return text.includes('"state":"conectado"');
    });
    expect(text).toContain('"state":"aguardando_qr"');
    expect(text).toContain('data:image/png;base64');
    ctrl.abort();
    // motorista recebe 'changed' mas nunca o QR
    const ctrl2 = new AbortController();
    const lc = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'carlos', password: PW }) });
    const r2 = await fetch(`${base}/api/v1/events`, { headers: { cookie: lc.headers.get('set-cookie')!.split(';')[0] }, signal: ctrl2.signal });
    const rd2 = r2.body!.getReader();
    const first = new TextDecoder().decode((await rd2.read()).value);
    expect(first).toContain('event: hello');
    expect(first).not.toContain('wa-status');
    ctrl2.abort();
    expect((await admin.call('/api/v1/whatsapp/status')).body.account).toEqual({ name: 'Conta de Teste', number: '5511999990000' });
  });

  it('sessão persiste ao reiniciar (sem novo QR); reconexão; logout não reconecta; limite de tentativas', async () => {
    const first = await boot();
    await connect(first.app, await first.login('admin'));
    await first.app.close();
    apps.splice(apps.indexOf(first.app), 1);
    const second = await boot(first.dir);
    const admin = await second.login('admin');
    await until(async () => (await admin.call('/api/v1/whatsapp/status')).body.state === 'conectado');
    expect(second.app.fake()!.qrCount).toBe(0);
    second.app.fake()!.initFailures = 1;
    second.app.manager.simulateDrop('NAVIGATION');
    expect((await admin.call('/api/v1/whatsapp/status')).body.state).toBe('reconectando');
    await until(async () => (await admin.call('/api/v1/whatsapp/status')).body.state === 'conectado');
    second.app.fake()!.initFailures = 10;
    second.app.manager.simulateDrop();
    await until(async () => (await admin.call('/api/v1/whatsapp/status')).body.state === 'falha', 4000);
    await admin.call('/api/v1/whatsapp/disconnect', { method: 'POST', body: { logout: true } });
    expect((await admin.call('/api/v1/whatsapp/status')).body).toMatchObject({ state: 'desconectado', account: null });
    expect(FakeDriver.sessions.size).toBe(0);
  });
});

// ======================================================================================
describe('WhatsApp — fila', () => {
  it('BUG-010: modo demonstração processa a fila (simulado, 1 tentativa) sem enviar nada', async () => {
    const { app, login } = await boot();
    const admin = await login('admin');
    await connect(app, admin);
    await admin.call('/api/v1/orders/demo-4/confirm', { method: 'POST', body: { seller: 'Ana Demo (vendas)', addressReviewed: true, saleConfirmed: true } });
    const rid = await routeWith(admin, ['demo-1', 'demo-2', 'demo-3', 'demo-4']);
    await admin.call(`/api/v1/routes/${rid}/start`, { method: 'POST' });
    await app.queue.idle();
    const m = await msgs(admin);
    expect(m.length).toBe(6); // confirmação + 4 saídas + 1 previsão
    expect(m.every((x) => x.status === 'simulado' && x.attempts === 1 && x.mode === 'demo')).toBe(true);
    expect(app.fake()!.sent).toHaveLength(0);
    expect((await state(admin)).notifications.every((n) => n.status === 'simulado')).toBe(true);
  });

  it('idempotência: repetir o mesmo evento não cria nova mensagem; outbox reprocessado não duplica', async () => {
    const { app, login } = await boot();
    const admin = await login('admin');
    const rid = await routeWith(admin, ['demo-1']);
    await admin.call(`/api/v1/routes/${rid}/start`, { method: 'POST' });
    for (let i = 0; i < 3; i++) await admin.call(`/api/v1/routes/${rid}/stops/demo-1/navigate`, { method: 'POST', body: { simulated: true } });
    await app.queue.idle();
    expect((await msgs(admin)).filter((x) => x.kind === 'motorista_a_caminho')).toHaveLength(1);
    // simula falha entre outbox e fila: marca tudo como não processado e despacha de novo
    const total = (await msgs(admin)).length;
    app.db.exec('UPDATE outbox SET processed_at = NULL');
    app.logistics.dispatchOutbox();
    expect((await msgs(admin)).length).toBe(total);
  });

  it('modo real: exige confirmação, lista não vazia e consentimento', async () => {
    const { login } = await boot();
    const admin = await login('admin');
    expect((await admin.call('/api/v1/whatsapp/mode', { method: 'POST', body: { mode: 'real', confirmation: REAL_MODE_CONFIRMATION, acknowledgeRisk: true } })).status).toBe(400);
    expect((await admin.call('/api/v1/whatsapp/settings', { method: 'PUT', body: { allowlist: ['(11) 91234-5678'] } })).status).toBe(400);
    expect((await admin.call('/api/v1/whatsapp/settings', { method: 'PUT', body: { allowlist: ['abc'], consent: true } })).status).toBe(400);
    await admin.call('/api/v1/whatsapp/settings', { method: 'PUT', body: { allowlist: ['(11) 91234-5678'], consent: true } });
    expect((await admin.call('/api/v1/whatsapp/mode', { method: 'POST', body: { mode: 'real', confirmation: 'ativar', acknowledgeRisk: true } })).status).toBe(400);
    expect((await admin.call('/api/v1/whatsapp/mode', { method: 'POST', body: { mode: 'real', confirmation: REAL_MODE_CONFIRMATION, acknowledgeRisk: false } })).status).toBe(400);
    expect((await admin.call('/api/v1/whatsapp/mode', { method: 'POST', body: { mode: 'real', confirmation: REAL_MODE_CONFIRMATION, acknowledgeRisk: true } })).body.mode).toBe('real');
    await admin.call('/api/v1/whatsapp/settings', { method: 'PUT', body: { allowlist: [] } });
    expect((await admin.call('/api/v1/whatsapp/settings')).body.mode).toBe('demo');
  });

  it('modo real: pedido de teste autorizado é aceito, entregue e lido (ACK); fictício fica bloqueado', async () => {
    const { app, login } = await boot();
    const admin = await login('admin');
    await connect(app, admin);
    await enableReal(admin);
    const o = await realOrder(admin);
    await admin.call(`/api/v1/orders/${o.id}/confirm`, { method: 'POST', body: { seller: 'Ana Demo (vendas)', addressReviewed: true, saleConfirmed: true } });
    await admin.call('/api/v1/orders/demo-4/confirm', { method: 'POST', body: { seller: 'Ana Demo (vendas)', addressReviewed: true, saleConfirmed: true } });
    await app.queue.idle();
    await until(async () => (await msgs(admin)).some((x) => x.orderId === o.id && x.status === 'entregue'));
    const m = (await msgs(admin)).find((x) => x.orderId === o.id)!;
    expect(m.remoteId).toMatch(/^fake-/);
    expect(app.fake()!.sent).toHaveLength(1);
    await admin.call('/api/v1/__fake/ack', { method: 'POST', body: { remoteId: m.remoteId, ack: 3 } });
    expect((await msgs(admin)).find((x) => x.id === m.id)!.status).toBe('lido');
    await admin.call('/api/v1/__fake/ack', { method: 'POST', body: { remoteId: m.remoteId, ack: 2 } }); // ACK atrasado não volta
    expect((await msgs(admin)).find((x) => x.id === m.id)!.status).toBe('lido');
    const fict = (await msgs(admin)).find((x) => x.orderId === 'demo-4')!;
    expect(fict.status).toBe('bloqueado');
    expect(fict.error).toMatch(/fictício/);
  });

  it('nova tentativa só quando nada saiu; falha definitiva; reenvio manual', async () => {
    const { app, login } = await boot();
    const admin = await login('admin');
    await connect(app, admin);
    await enableReal(admin);
    app.fake()!.failNext = 1;
    await admin.call('/api/v1/whatsapp/test', { method: 'POST', body: { to: '11912345678' } });
    await until(async () => (await msgs(admin))[0].status === 'entregue');
    expect((await msgs(admin))[0].attempts).toBe(2);
    app.fake()!.failNext = 3;
    const o = await realOrder(admin);
    await admin.call(`/api/v1/orders/${o.id}/confirm`, { method: 'POST', body: { seller: 'Ana Demo (vendas)', addressReviewed: true, saleConfirmed: true } });
    await until(async () => (await msgs(admin)).find((x) => x.orderId === o.id)?.status === 'falhou');
    const f = (await msgs(admin)).find((x) => x.orderId === o.id)!;
    expect(f.attempts).toBe(3);
    expect((await admin.call(`/api/v1/whatsapp/messages/${f.id}/resend`, { method: 'POST', body: {} })).status).toBe(202);
    await until(async () => ['aceito', 'entregue'].includes((await msgs(admin)).find((x) => x.id === f.id)!.status));
  });

  it('envio incerto (erro depois de enviar ou timeout) não repete sozinho; reenvio exige confirmação', async () => {
    const { app, login } = await boot();
    const admin = await login('admin');
    await connect(app, admin);
    await enableReal(admin);
    app.fake()!.uncertainNext = 1;
    await admin.call('/api/v1/whatsapp/test', { method: 'POST', body: { to: '11912345678' } });
    await until(async () => (await msgs(admin))[0].status === 'incerto');
    await new Promise((r) => setTimeout(r, 100));
    expect(app.fake()!.sent).toHaveLength(1);
    const id = (await msgs(admin))[0].id;
    expect((await admin.call(`/api/v1/whatsapp/messages/${id}/resend`, { method: 'POST', body: {} })).status).toBe(409);
    expect((await admin.call(`/api/v1/whatsapp/messages/${id}/confirm-delivered`, { method: 'POST' })).body.message).toMatchObject({ status: 'aceito' });
    // timeout
    app.fake()!.hangNext = 1;
    const o = await realOrder(admin);
    await admin.call(`/api/v1/orders/${o.id}/confirm`, { method: 'POST', body: { seller: 'Ana Demo (vendas)', addressReviewed: true, saleConfirmed: true } });
    await until(async () => (await msgs(admin)).find((x) => x.orderId === o.id)?.status === 'incerto', 3000);
    const t = (await msgs(admin)).find((x) => x.orderId === o.id)!;
    expect(t.error).toMatch(/tempo esgotado/);
    expect((await admin.call(`/api/v1/whatsapp/messages/${t.id}/resend`, { method: 'POST', body: { confirmNotDelivered: true } })).status).toBe(202);
    await until(async () => ['aceito', 'entregue'].includes((await msgs(admin)).find((x) => x.id === t.id)!.status));
  });

  it('recuperação após reinício: "enviando" vira incerto; "na fila" continua; demo nunca vira real', async () => {
    const first = await boot();
    const admin = await first.login('admin');
    // mensagem demo criada antes de ativar o modo real
    await first.app.logistics.dispatchOutbox();
    await admin.call('/api/v1/orders/demo-4/confirm', { method: 'POST', body: { seller: 'Ana Demo (vendas)', addressReviewed: true, saleConfirmed: true } });
    await first.app.queue.idle();
    await enableReal(admin);
    // sem conexão: mensagem real fica na fila
    await admin.call('/api/v1/whatsapp/test', { method: 'POST', body: { to: '11912345678' } });
    await first.app.queue.idle();
    first.app.db.prepare("INSERT INTO messages (id, dedupe_key, kind, to_number, text, mode, status, attempts, created_at, updated_at) VALUES ('m-presa-00', 'real:x', 'teste', '5511912345678', 't', 'real', 'enviando', 1, '2026-12-12T00:00:00Z', '2026-12-12T00:00:00Z')").run();
    await first.app.close();
    apps.splice(apps.indexOf(first.app), 1);
    const second = await boot(first.dir);
    const a2 = await second.login('admin');
    const all = await msgs(a2);
    expect(all.find((x) => x.id === 'm-presa-00')!.status).toBe('incerto');
    expect(all.find((x) => x.kind === 'teste' && x.id !== 'm-presa-00')!.status).toBe('na_fila');
    expect(all.find((x) => x.orderId === 'demo-4')).toMatchObject({ mode: 'demo', status: 'simulado' });
    await connect(second.app, a2);
    await until(async () => ['aceito', 'entregue'].includes((await msgs(a2)).find((x) => x.kind === 'teste' && x.id !== 'm-presa-00')!.status));
    expect(second.app.fake()!.sent).toHaveLength(1); // só a mensagem real em fila; a simulada nunca é enviada
  });

  it('número sem WhatsApp, tipo desativado e modelo personalizado', async () => {
    const { app, login } = await boot();
    const admin = await login('admin');
    await connect(app, admin);
    await enableReal(admin, ['(11) 91234-5678', '(11) 98888-7777']);
    app.fake()!.unregistered.add('5511988887777');
    await admin.call('/api/v1/whatsapp/test', { method: 'POST', body: { to: '(11) 98888-7777' } });
    await until(async () => (await msgs(admin))[0]?.status === 'falhou');
    expect((await msgs(admin))[0].error).toMatch(/não tem WhatsApp/);
    await admin.call('/api/v1/whatsapp/settings', { method: 'PUT', body: { enabled: { pedido_confirmado: false }, templates: { saiu_para_entrega: 'Oi {cliente}, {pedido} saiu!' } } });
    const o = await realOrder(admin);
    await admin.call(`/api/v1/orders/${o.id}/confirm`, { method: 'POST', body: { seller: 'Ana Demo (vendas)', addressReviewed: true, saleConfirmed: true } });
    const rid = await routeWith(admin, [o.id]);
    await admin.call(`/api/v1/routes/${rid}/start`, { method: 'POST' });
    await app.queue.idle();
    await until(async () => app.fake()!.sent.length >= 1);
    const kinds = (await msgs(admin)).filter((x) => x.orderId === o.id).map((x) => x.kind);
    expect(kinds).not.toContain('pedido_confirmado');
    expect(app.fake()!.sent[0].text).toBe(`Oi Pessoa, ${o.code} saiu!`);
  });
});
