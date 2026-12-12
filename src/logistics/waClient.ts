/**
 * Cliente do backend local da integração WhatsApp (server/). O token de administrador fica só
 * em memória nesta aba (some ao recarregar) e vai sempre no cabeçalho, nunca na URL.
 */
import type { NotificationType } from './notifications.ts';

export type ConnState = 'desconectado' | 'iniciando' | 'aguardando_qr' | 'autenticando' | 'conectado' | 'reconectando' | 'falha';
export interface WaStatus {
  state: ConnState;
  qr: string | null;
  qrUpdatedAt: string | null;
  account: { name: string; number: string } | null;
  lastError: string | null;
  reconnectAttempts: number;
  nextRetryAt: string | null;
  driver: string;
  mode: 'demo' | 'real';
}
export interface WaSettings {
  mode: 'demo' | 'real';
  realEnabledAt: string | null;
  enabled: Record<NotificationType, boolean>;
  templates: Record<NotificationType, string>;
  allowlist: string[];
  autoConnect: boolean;
}
export type WaMsgStatus = 'na_fila' | 'enviando' | 'enviado' | 'simulado' | 'falhou' | 'bloqueado';
export interface WaMessage {
  id: string;
  key: string;
  kind: NotificationType | 'teste';
  orderId: string | null;
  orderCode: string | null;
  to: string;
  text: string;
  mode: 'demo' | 'real';
  status: WaMsgStatus;
  attempts: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  version?: number;
}

export const REAL_MODE_CONFIRMATION = 'ATIVAR ENVIOS REAIS';

export class WaApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let token: string | null = null;
export const setWaToken = (t: string | null) => {
  token = t;
};
export const hasWaToken = () => !!token;

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(`./api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: unknown = null;
  try {
    data = await r.json();
  } catch {
    /* resposta sem JSON (ex.: backend desligado atrás do proxy) */
  }
  if (!r.ok) throw new WaApiError(r.status, (data as { error?: string } | null)?.error ?? `erro ${r.status}`);
  return data as T;
}

export const wa = {
  async health(): Promise<{ ok: boolean; driver: string } | null> {
    try {
      const r = await fetch('./api/health', { cache: 'no-store' });
      if (!r.ok) return null;
      const d = (await r.json()) as { ok?: boolean; driver?: string };
      return d?.ok ? { ok: true, driver: d.driver ?? '' } : null;
    } catch {
      return null;
    }
  },
  status: () => call<WaStatus>('/status'),
  connect: () => call<WaStatus>('/connect', 'POST'),
  disconnect: (logout: boolean) => call<WaStatus>('/disconnect', 'POST', { logout }),
  settings: () => call<WaSettings>('/settings'),
  saveSettings: (s: Partial<Pick<WaSettings, 'enabled' | 'templates' | 'allowlist'>>) => call<WaSettings>('/settings', 'PUT', s),
  setMode: (mode: 'demo' | 'real', confirmation?: string, acknowledgeRisk?: boolean) => call<WaStatus>('/mode', 'POST', { mode, confirmation, acknowledgeRisk }),
  messages: () => call<{ messages: WaMessage[] }>('/messages'),
  resend: (id: string) => call<{ message: WaMessage }>(`/messages/${encodeURIComponent(id)}/resend`, 'POST'),
  test: (to: string, text?: string) => call<{ duplicate: boolean; message: WaMessage }>('/test-message', 'POST', { to, text }),
  notify: (body: { type: NotificationType; orderId: string; orderCode: string; to: string; vars: Record<string, string> }) =>
    call<{ duplicate?: boolean; skipped?: boolean; reason?: string; message?: WaMessage }>('/notifications', 'POST', body),

  /** SSE lido com fetch (o token vai no cabeçalho). Devolve função para encerrar. */
  subscribe(handlers: { status?: (s: WaStatus) => void; message?: (m: WaMessage) => void; settings?: (s: WaSettings) => void; error?: (e: Error) => void }): () => void {
    const ctrl = new AbortController();
    void (async () => {
      try {
        const r = await fetch('./api/events', { headers: token ? { authorization: `Bearer ${token}` } : {}, signal: ctrl.signal, cache: 'no-store' });
        if (!r.ok || !r.body) throw new WaApiError(r.status, 'não foi possível abrir o canal de eventos');
        const reader = r.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const ev = /^event: (.+)$/m.exec(block)?.[1];
            const data = /^data: (.+)$/m.exec(block)?.[1];
            if (!ev || !data) continue;
            const v = JSON.parse(data);
            if (ev === 'status') handlers.status?.(v);
            else if (ev === 'message') handlers.message?.(v);
            else if (ev === 'settings') handlers.settings?.(v);
          }
        }
        if (!ctrl.signal.aborted) handlers.error?.(new Error('canal de eventos encerrado'));
      } catch (e) {
        if (!ctrl.signal.aborted) handlers.error?.(e as Error);
      }
    })();
    return () => ctrl.abort();
  },
};
