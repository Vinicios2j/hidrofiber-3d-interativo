/**
 * Integração do backend WhatsApp com o driver FALSO (nenhuma mensagem sai da máquina):
 * HTTP + autenticação, QR, sessão persistida, reconexão, fila, duplicidade, lista autorizada, modo real.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, REAL_MODE_CONFIRMATION } from '../../server/src/app.ts';
import { FakeDriver } from '../../server/src/driver.ts';

const TOKEN = 'token-de-teste-unitario-123';
type App = ReturnType<typeof createApp>;
const apps: App[] = [];
const dirs: string[] = [];

async function boot(dataDir?: string, extra: Partial<Parameters<typeof createApp>[0]> = {}) {
  const dir = dataDir ?? mkdtempSync(join(tmpdir(), 'hf-wa-'));
  if (!dataDir) dirs.push(dir);
  const app = createApp({ dataDir: dir, authDir: join(dir, 'auth'), driver: 'fake', token: TOKEN, queue: { minIntervalMs: 10, jitterMs: 0, retryBaseMs: 10 }, manager: { baseDelayMs: 20, maxReconnects: 3 }, ...extra });
  apps.push(app);
  const port = await app.start(0);
  const base = `http://127.0.0.1:${port}`;
  const call = async (path: string, init: { method?: string; body?: unknown; token?: string | null; headers?: Record<string, string> } = {}) => {
    const headers: Record<string, string> = { 'content-type': 'application/json', ...init.headers };
    if (init.token !== null) headers.authorization = `Bearer ${init.token ?? TOKEN}`;
    const r = await fetch(base + path, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };
  return { app, dir, call, base };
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
  for (const a of apps.splice(0)) await a.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  FakeDriver.sessions.clear();
});

const NOTIF = { type: 'saiu_para_entrega', orderId: 'demo-1', orderCode: 'PED-1001', to: '(11) 91234-5678', vars: { cliente: 'Helena', pedido: 'PED-1001', produto: 'Spa', previsao: '08h–11h' } };

describe('backend WhatsApp — segurança', () => {
  it('health é público; demais rotas exigem token', async () => {
    const { call } = await boot();
    expect((await call('/api/health', { token: null })).status).toBe(200);
    expect((await call('/api/status', { token: null })).status).toBe(401);
    expect((await call('/api/status', { token: 'errado' })).status).toBe(401);
    expect((await call('/api/status')).status).toBe(200);
  });
  it('recusa Origin externo e bloqueia força bruta', async () => {
    const { call } = await boot();
    expect((await call('/api/status', { headers: { origin: 'https://exemplo.com' } })).status).toBe(403);
    for (let i = 0; i < 20; i++) await call('/api/status', { token: `x${i}` });
    expect((await call('/api/status')).status).toBe(429);
  });
  it('token gerado fica em arquivo 0600 dentro do backend', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hf-wa-'));
    dirs.push(dir);
    const app = createApp({ dataDir: dir, authDir: join(dir, 'auth'), driver: 'fake' });
    apps.push(app);
    const f = join(dir, 'admin-token');
    expect(readFileSync(f, 'utf8')).toBe(app.token);
    expect(statSync(f).mode & 0o777).toBe(0o600);
    expect(app.token.length).toBeGreaterThanOrEqual(32);
  });
});

describe('backend WhatsApp — conexão', () => {
  it('conectar gera QR (imagem) e a leitura conecta mostrando a conta', async () => {
    const { app, call } = await boot();
    expect((await call('/api/status')).body.state).toBe('desconectado');
    await call('/api/connect', { method: 'POST' });
    await until(async () => (await call('/api/status')).body.state === 'aguardando_qr');
    const st = (await call('/api/status')).body;
    expect(String(st.qr)).toMatch(/^data:image\/png;base64,/);
    expect(st.mode).toBe('demo');
    app.fake()!.scan();
    const s2 = (await call('/api/status')).body;
    expect(s2.state).toBe('conectado');
    expect(s2.account).toEqual({ name: 'Conta de Teste', number: '5511999990000' });
    expect(app.queue.getSettings().autoConnect).toBe(true);
  });

  it('SSE envia status inicial e atualizações (QR) com token no cabeçalho', async () => {
    const { base } = await boot();
    const ctrl = new AbortController();
    const r = await fetch(`${base}/api/events`, { headers: { authorization: `Bearer ${TOKEN}` }, signal: ctrl.signal });
    expect(r.headers.get('content-type')).toContain('text/event-stream');
    const reader = r.body!.getReader();
    let text = '';
    void fetch(`${base}/api/connect`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } });
    await until(async () => {
      const { value } = await reader.read();
      text += new TextDecoder().decode(value);
      return text.includes('"state":"aguardando_qr"');
    });
    expect(text).toContain('event: status');
    ctrl.abort();
  });

  it('sessão persiste: ao reiniciar o servidor reconecta sem novo QR', async () => {
    const first = await boot();
    await first.call('/api/connect', { method: 'POST' });
    await until(async () => (await first.call('/api/status')).body.state === 'aguardando_qr');
    first.app.fake()!.scan();
    await first.app.close();
    apps.splice(apps.indexOf(first.app), 1);
    const second = await boot(first.dir);
    await until(async () => (await second.call('/api/status')).body.state === 'conectado');
    expect(second.app.fake()!.qrCount).toBe(0);
  });

  it('reconexão automática após queda temporária e após falha ao iniciar', async () => {
    const { app, call } = await boot();
    await call('/api/connect', { method: 'POST' });
    await until(async () => (await call('/api/status')).body.state === 'aguardando_qr');
    app.fake()!.scan();
    app.fake()!.initFailures = 1; // a primeira tentativa de reconectar falha
    app.manager.simulateDrop('NAVIGATION');
    expect((await call('/api/status')).body.state).toBe('reconectando');
    await until(async () => (await call('/api/status')).body.state === 'conectado');
    expect(app.manager.getStatus().reconnectAttempts).toBe(0);
  });

  it('logout pelo celular não reconecta; desconectar com logout apaga a sessão', async () => {
    const { app, call } = await boot();
    await call('/api/connect', { method: 'POST' });
    await until(async () => (await call('/api/status')).body.state === 'aguardando_qr');
    app.fake()!.scan();
    await call('/api/disconnect', { method: 'POST', body: { logout: true } });
    expect((await call('/api/status')).body).toMatchObject({ state: 'desconectado', account: null });
    expect(FakeDriver.sessions.size).toBe(0);
    expect(app.queue.getSettings().autoConnect).toBe(false);
  });

  it('desiste da reconexão após o limite e mostra falha', async () => {
    const { app, call } = await boot();
    await call('/api/connect', { method: 'POST' });
    await until(async () => (await call('/api/status')).body.state === 'aguardando_qr');
    app.fake()!.initFailures = 10;
    app.manager.simulateDrop();
    await until(async () => (await call('/api/status')).body.state === 'falha', 4000);
    expect(String((await call('/api/status')).body.lastError)).toMatch(/esgotada/);
  });
});

describe('backend WhatsApp — fila e envio', () => {
  it('modo demonstração é o padrão: registra como simulado e não envia', async () => {
    const { app, call } = await boot();
    const r = await call('/api/notifications', { method: 'POST', body: NOTIF });
    expect(r.status).toBe(202);
    await app.queue.idle();
    const msgs = (await call('/api/messages')).body.messages as { status: string; text: string; to: string }[];
    expect(msgs[0].status).toBe('simulado');
    expect(msgs[0].text).toBe('Olá, Helena! O pedido PED-1001 (Spa) saiu para entrega hoje. Janela prevista: 08h–11h.');
    expect(msgs[0].to).toBe('+5511•••••78'); // número mascarado na API
    expect(app.fake()).toBeNull(); // nem iniciou o WhatsApp
  });

  it('evita duplicidade do mesmo tipo + pedido + número', async () => {
    const { app, call } = await boot();
    await call('/api/notifications', { method: 'POST', body: NOTIF });
    const dup = await call('/api/notifications', { method: 'POST', body: NOTIF });
    expect(dup.body.duplicate).toBe(true);
    await call('/api/notifications', { method: 'POST', body: { ...NOTIF, type: 'entrega_concluida' } });
    await app.queue.idle();
    expect(((await call('/api/messages')).body.messages as unknown[]).length).toBe(2);
  });

  it('modo real exige confirmação explícita e lista autorizada', async () => {
    const { call } = await boot();
    expect((await call('/api/mode', { method: 'POST', body: { mode: 'real', confirmation: REAL_MODE_CONFIRMATION, acknowledgeRisk: true } })).status).toBe(400); // lista vazia
    await call('/api/settings', { method: 'PUT', body: { allowlist: ['(11) 91234-5678'] } });
    expect((await call('/api/mode', { method: 'POST', body: { mode: 'real', confirmation: 'sim', acknowledgeRisk: true } })).status).toBe(400);
    expect((await call('/api/mode', { method: 'POST', body: { mode: 'real', confirmation: REAL_MODE_CONFIRMATION } })).status).toBe(400);
    const ok = await call('/api/mode', { method: 'POST', body: { mode: 'real', confirmation: REAL_MODE_CONFIRMATION, acknowledgeRisk: true } });
    expect(ok.body.mode).toBe('real');
    // esvaziar a lista volta para demonstração
    await call('/api/settings', { method: 'PUT', body: { allowlist: [] } });
    expect((await call('/api/status')).body.mode).toBe('demo');
  });

  async function realConnected() {
    const b = await boot();
    await b.call('/api/settings', { method: 'PUT', body: { allowlist: ['11912345678'] } });
    await b.call('/api/mode', { method: 'POST', body: { mode: 'real', confirmation: REAL_MODE_CONFIRMATION, acknowledgeRisk: true } });
    await b.call('/api/connect', { method: 'POST' });
    await until(async () => (await b.call('/api/status')).body.state === 'aguardando_qr');
    b.app.fake()!.scan();
    return b;
  }

  it('modo real envia só para número autorizado', async () => {
    const { app, call } = await realConnected();
    await call('/api/notifications', { method: 'POST', body: NOTIF });
    await call('/api/notifications', { method: 'POST', body: { ...NOTIF, orderId: 'demo-2', to: '(19) 90000-0202' } });
    await until(() => app.fake()!.sent.length === 1);
    await app.queue.idle();
    const msgs = (await call('/api/messages')).body.messages as { status: string; orderId: string }[];
    expect(msgs.find((m) => m.orderId === 'demo-1')!.status).toBe('enviado');
    expect(msgs.find((m) => m.orderId === 'demo-2')!.status).toBe('bloqueado');
    expect(app.fake()!.sent[0].chatId).toBe('5511912345678@c.us');
  });

  it('fila espera a conexão e envia quando conecta', async () => {
    const b = await boot();
    await b.call('/api/settings', { method: 'PUT', body: { allowlist: ['11912345678'] } });
    await b.call('/api/mode', { method: 'POST', body: { mode: 'real', confirmation: REAL_MODE_CONFIRMATION, acknowledgeRisk: true } });
    await b.call('/api/notifications', { method: 'POST', body: NOTIF });
    await b.app.queue.idle();
    expect(((await b.call('/api/messages')).body.messages as { status: string }[])[0].status).toBe('na_fila');
    await b.call('/api/connect', { method: 'POST' });
    await until(async () => (await b.call('/api/status')).body.state === 'aguardando_qr');
    b.app.fake()!.scan();
    await until(async () => ((await b.call('/api/messages')).body.messages as { status: string }[])[0].status === 'enviado');
  });

  it('nova tentativa automática, falha definitiva e reenvio manual', async () => {
    const { app, call } = await realConnected();
    app.fake()!.failNext = 1;
    await call('/api/notifications', { method: 'POST', body: NOTIF });
    await until(() => app.fake()!.sent.length === 1); // 2ª tentativa deu certo
    app.fake()!.failNext = 3;
    await call('/api/notifications', { method: 'POST', body: { ...NOTIF, type: 'entrega_concluida' } });
    await until(async () => ((await call('/api/messages')).body.messages as { status: string }[])[0].status === 'falhou');
    const failed = ((await call('/api/messages')).body.messages as { id: string; attempts: number; error: string }[])[0];
    expect(failed.attempts).toBe(3);
    // número sem WhatsApp falha sem nova tentativa
    const ok = await call(`/api/messages/${failed.id}/resend`, { method: 'POST' });
    expect(ok.status).toBe(202);
    await until(() => app.fake()!.sent.length === 2);
    expect((await call(`/api/messages/${failed.id}/resend`, { method: 'POST' })).status).toBe(409); // já enviada
  });

  it('número sem WhatsApp falha com mensagem clara', async () => {
    const { app, call } = await realConnected();
    app.fake()!.unregistered.add('5511912345678');
    await call('/api/notifications', { method: 'POST', body: NOTIF });
    await until(async () => ((await call('/api/messages')).body.messages as { status: string }[])[0].status === 'falhou');
    expect(((await call('/api/messages')).body.messages as { error: string }[])[0].error).toMatch(/não tem WhatsApp/);
  });

  it('tipo desativado e modelo personalizado', async () => {
    const { app, call } = await boot();
    await call('/api/settings', { method: 'PUT', body: { enabled: { saiu_para_entrega: false }, templates: { entrega_concluida: 'Pronto, {cliente}! {pedido} entregue.' } } });
    expect((await call('/api/notifications', { method: 'POST', body: NOTIF })).body.skipped).toBe(true);
    await call('/api/notifications', { method: 'POST', body: { ...NOTIF, type: 'entrega_concluida' } });
    await app.queue.idle();
    expect(((await call('/api/messages')).body.messages as { text: string }[])[0].text).toBe('Pronto, Helena! PED-1001 entregue.');
  });

  it('mensagem de teste, validação de entrada e histórico persistido', async () => {
    const { app, call, dir } = await boot();
    expect((await call('/api/test-message', { method: 'POST', body: { to: '123' } })).status).toBe(400);
    expect((await call('/api/notifications', { method: 'POST', body: { ...NOTIF, type: 'xxx' } })).status).toBe(400);
    expect((await call('/api/settings', { method: 'PUT', body: { allowlist: ['abc'] } })).status).toBe(400);
    await call('/api/test-message', { method: 'POST', body: { to: '11912345678' } });
    expect((await call('/api/test-message', { method: 'POST', body: { to: '11912345678' } })).body.duplicate).toBe(true);
    await app.queue.idle();
    const file = join(dir, 'messages.json');
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(file, 'utf8'))[0].status).toBe('simulado');
  });
});
