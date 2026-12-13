/**
 * Cliente da API /api/v1 (mesma origem via proxy do Vite — funciona no computador e no celular da rede local).
 * Sessão em cookie HttpOnly (o JavaScript nunca vê o identificador); o token CSRF da sessão vai no cabeçalho.
 */
import type { NotificationType } from './notifications.ts';
import type { LogEvent, NotificationLog, Occurrence, Order, Receipt, Route } from './types.ts';

export const REAL_MODE_CONFIRMATION = 'ATIVAR ENVIOS REAIS';

export type Role = 'admin' | 'expedicao' | 'motorista';
export interface SessionUser {
  id: string;
  username: string;
  name: string;
  role: Role;
  driverId: string | null;
}
export interface Session {
  user: SessionUser;
  csrf: string;
  preferences: { gpsProvider: string };
}
export interface RouteView extends Route {
  driverId: string;
  vehicleId: string;
}
export interface Snapshot {
  orders: Order[];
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

export type WaState = 'desconectado' | 'iniciando' | 'aguardando_qr' | 'autenticando' | 'conectado' | 'reconectando' | 'falha';
export interface WaStatus {
  state: WaState;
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
  consent: Record<string, string>;
  autoConnect: boolean;
}
export type WaMsgStatus = 'na_fila' | 'enviando' | 'aceito' | 'entregue' | 'lido' | 'simulado' | 'falhou' | 'bloqueado' | 'incerto';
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
  remoteId: string | null;
  ack: number | null;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  version: number;
}
export interface AccessInfo {
  ips: string[];
  port: number;
  desktopUrl: string;
  driverUrls: string[];
  qr: string | null;
  drivers: { username: string; name: string }[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly fields?: Record<string, string>;
  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

/** Base da API: relativa à raiz do site (funciona em "/" e em "/motorista/"). */
const BASE = '/api/v1';
let csrf = '';
export const setCsrf = (t: string) => {
  csrf = t;
};

async function req<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? 'GET';
  let r: Response;
  try {
    r = await fetch(BASE + path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(method !== 'GET' && csrf ? { 'x-csrf-token': csrf } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, 'Servidor indisponível. Verifique se o backend está rodando (npm run backend).');
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await r.json()) as Record<string, unknown>;
  } catch {
    /* sem corpo JSON (ex.: proxy sem backend) */
  }
  if (!r.ok) {
    const msg = typeof data.error === 'string' ? data.error : r.status === 502 || r.status === 504 || r.status === 500 ? 'Servidor indisponível. Verifique se o backend está rodando (npm run backend).' : `erro ${r.status}`;
    throw new ApiError(r.status, msg, data.fields as Record<string, string> | undefined);
  }
  return data as T;
}
const post = <T = { ok: true }>(p: string, body: unknown = {}) => req<T>(p, { method: 'POST', body });

/** build estático (GitHub Pages): sem servidor; nenhuma chamada a /api é feita */
export const STATIC = import.meta.env.VITE_STATIC === '1';

export const api = {
  async health(): Promise<boolean> {
    if (STATIC) return false;
    try {
      const r = await fetch(`${BASE}/health`, { cache: 'no-store' });
      return r.ok;
    } catch {
      return false;
    }
  },
  /** sessão atual; `null` quando não autenticado. `localAvailable` diz se o "entrar neste computador" vale aqui. */
  async session(): Promise<{ session: Session | null; localAvailable: boolean; online: boolean }> {
    if (STATIC) return { session: null, localAvailable: false, online: false };
    try {
      const r = await fetch(`${BASE}/auth/session`, { credentials: 'same-origin', cache: 'no-store' });
      const d = (await r.json().catch(() => ({}))) as Partial<Session> & { localAvailable?: boolean };
      if (r.status === 200 && d.user) {
        setCsrf(d.csrf ?? '');
        return { session: d as Session, localAvailable: !!d.localAvailable, online: true };
      }
      return { session: null, localAvailable: !!d.localAvailable, online: r.status === 200 || r.status === 401 };
    } catch {
      return { session: null, localAvailable: false, online: false };
    }
  },
  async login(username: string, password: string): Promise<Session> {
    const s = await post<Session>('/auth/login', { username, password });
    setCsrf(s.csrf);
    return s;
  },
  async loginLocal(): Promise<Session> {
    const s = await post<Session>('/auth/local');
    setCsrf(s.csrf);
    return s;
  },
  async pair(code: string): Promise<Session> {
    const s = await post<Session>('/auth/pair', { code });
    setCsrf(s.csrf);
    return s;
  },
  async logout(): Promise<void> {
    await post('/auth/logout').catch(() => undefined);
    setCsrf('');
  },
  state: () => req<Snapshot>('/state'),
  setGps: (gpsProvider: string) => req<{ gpsProvider: string }>('/me/preferences', { method: 'PUT', body: { gpsProvider } }),
  createOrder: (body: Record<string, unknown>) => post<{ order: Order }>('/orders', body),
  confirmOrder: (id: string, seller: string) => post(`/orders/${encodeURIComponent(id)}/confirm`, { seller, addressReviewed: true, saleConfirmed: true }),
  createRoute: (body: { date: string; driverId: string; vehicleId: string; orderIds: string[]; windows: Record<string, string>; reviewed: true }) => post<{ route: RouteView }>('/routes', body),
  routeAction: (id: string, a: 'start' | 'next' | 'archive') => post(`/routes/${encodeURIComponent(id)}/${a}`),
  stopAction: (routeId: string, orderId: string, a: 'navigate' | 'arrive' | 'delay' | 'contact' | 'occurrence' | 'complete', body: Record<string, unknown> = {}) =>
    post<Record<string, unknown>>(`/routes/${encodeURIComponent(routeId)}/stops/${encodeURIComponent(orderId)}/${a}`, body),
  signature: (receiptId: string) => req<{ signature: string }>(`/receipts/${encodeURIComponent(receiptId)}/signature`),
  resetDemo: () => post('/demo/reset'),
  access: () => req<AccessInfo>('/access'),
  pairing: (driver: string) => post<{ user: string; expiresAt: string; url: string; qr: string }>('/access/pairing', { driver }),
  wa: {
    status: () => req<WaStatus>('/whatsapp/status'),
    connect: () => post<WaStatus>('/whatsapp/connect'),
    disconnect: (logout: boolean) => post<WaStatus>('/whatsapp/disconnect', { logout }),
    settings: () => req<WaSettings>('/whatsapp/settings'),
    saveSettings: (s: Partial<Pick<WaSettings, 'enabled' | 'templates' | 'allowlist'>> & { consent?: boolean }) => req<WaSettings>('/whatsapp/settings', { method: 'PUT', body: s }),
    setMode: (mode: 'demo' | 'real', confirmation?: string, acknowledgeRisk?: boolean) => post<WaStatus>('/whatsapp/mode', { mode, confirmation, acknowledgeRisk }),
    test: (to: string) => post<{ duplicate: boolean; message: WaMessage }>('/whatsapp/test', { to }),
    messages: () => req<{ messages: WaMessage[] }>('/whatsapp/messages'),
    resend: (id: string, confirmNotDelivered = false) => post<{ message: WaMessage }>(`/whatsapp/messages/${encodeURIComponent(id)}/resend`, { confirmNotDelivered }),
    confirmDelivered: (id: string) => post<{ message: WaMessage }>(`/whatsapp/messages/${encodeURIComponent(id)}/confirm-delivered`),
  },
};

/**
 * Canal de eventos (SSE lido com fetch, cookie da sessão). Reconecta sozinho com recuo
 * (1 s → 15 s) e chama `onReconnect` para o cliente buscar o estado de novo.
 */
export function subscribe(h: {
  changed?: () => void;
  waStatus?: (s: WaStatus) => void;
  waMessage?: (m: WaMessage) => void;
  waSettings?: (s: WaSettings) => void;
  onState?: (s: 'online' | 'reconectando') => void;
  onReconnect?: () => void;
}): () => void {
  let stopped = false;
  let ctrl: AbortController | null = null;
  let delay = 1000;
  let first = true;
  const loop = async () => {
    while (!stopped) {
      ctrl = new AbortController();
      try {
        const r = await fetch(`${BASE}/events`, { credentials: 'same-origin', cache: 'no-store', signal: ctrl.signal });
        if (!r.ok || !r.body) throw new Error(String(r.status));
        h.onState?.('online');
        if (!first) h.onReconnect?.();
        first = false;
        delay = 1000;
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
            if (ev === 'changed') h.changed?.();
            else if (ev === 'wa-status') h.waStatus?.(v);
            else if (ev === 'wa-message') h.waMessage?.(v);
            else if (ev === 'wa-settings') h.waSettings?.(v);
          }
        }
      } catch {
        /* cai para a reconexão */
      }
      if (stopped) break;
      first = false;
      h.onState?.('reconectando');
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(15000, delay * 2);
    }
  };
  void loop();
  return () => {
    stopped = true;
    ctrl?.abort();
  };
}
