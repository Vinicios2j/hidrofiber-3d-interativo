/**
 * Estado da logística com dois modos:
 * - "local" (sem login): demonstração só com dados fictícios neste navegador; nada é enviado;
 * - "servidor" (com login): o backend é a fonte de verdade; o estado vem de GET /api/v1/state e é
 *   atualizado em tempo real pelo canal de eventos (SSE) — computador e celular veem o mesmo.
 * Os componentes usam o mesmo `dispatch` nos dois modos; no modo servidor cada ação vira uma chamada à API.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, subscribe, type Session, type Snapshot, type WaMessage, type WaSettings, type WaStatus } from './api.ts';
import type { NotificationType } from './notifications.ts';
import { alreadyNotified, checkReceipt, loadState, logisticsReducer, serialize, STORAGE_KEY, type LogisticsAction, type ReceiptCheck, type ReceiptInput } from './store.ts';
import type { LogisticsState, NotificationLog, Receipt, Route } from './types.ts';
import { maskCpf, maskPhone } from './validation.ts';

export const nowIso = () => new Date().toISOString();
export const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`);

export interface WaPanel {
  status: WaStatus | null;
  settings: WaSettings | null;
  messages: WaMessage[];
  error: string | null;
}
export interface AuthState {
  phase: 'verificando' | 'anonimo' | 'autenticado';
  session: Session | null;
  localAvailable: boolean;
  backendOnline: boolean;
  live: 'online' | 'reconectando' | 'off';
}
export interface CompleteResult {
  ok: boolean;
  receipt?: Receipt;
  check: ReceiptCheck;
}

interface Ctx {
  mode: 'local' | 'servidor';
  state: LogisticsState;
  snapshot: Snapshot | null;
  dispatch: (a: LogisticsAction) => Promise<boolean>;
  notify: (type: NotificationType, orderId: string) => void;
  completeStop: (orderId: string, input: ReceiptInput & { confirmed: boolean }, signature: string) => Promise<CompleteResult>;
  signatureFor: (receiptId: string) => Promise<string | undefined>;
  error: string | null;
  clearError: () => void;
  auth: AuthState;
  login: (u: string, p: string) => Promise<string | null>;
  loginLocal: () => Promise<string | null>;
  loginWithCode: (code: string) => Promise<string | null>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  selectRoute: (id: string | null) => void;
  gpsProvider: string;
  setGpsProvider: (p: string) => void;
  wa: WaPanel;
  waAct: <T>(fn: () => Promise<T>) => Promise<T | null>;
  reloadWa: () => Promise<void>;
}

const LogisticsCtx = createContext<Ctx | null>(null);

export function useLogistics(): Ctx {
  const c = useContext(LogisticsCtx);
  if (!c) throw new Error('useLogistics fora do LogisticsProvider');
  return c;
}

const storage = (): Storage | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
};
const GPS_KEY = 'hf-gps-provider';

interface Draft {
  route: Route;
  windows: Record<string, string>;
}

export function LogisticsProvider({ children, app = 'site' }: { children: ReactNode; app?: 'site' | 'motorista' }) {
  // ---------- modo local ----------
  const [local, setLocal] = useState<LogisticsState>(() => loadState(storage()));
  const localRef = useRef(local);
  const localDispatch = useCallback((a: LogisticsAction) => {
    localRef.current = logisticsReducer(localRef.current, a);
    setLocal(localRef.current);
  }, []);
  useEffect(() => {
    try {
      storage()?.setItem(STORAGE_KEY, serialize(local));
    } catch {
      /* armazenamento indisponível: segue só em memória */
    }
  }, [local]);

  // ---------- sessão ----------
  const [auth, setAuth] = useState<AuthState>({ phase: 'verificando', session: null, localAvailable: false, backendOnline: false, live: 'off' });
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  draftRef.current = draft;
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sigs = useRef(new Map<string, string>());
  const [sigVer, bump] = useState(0);
  const [gps, setGps] = useState<string>(() => storage()?.getItem(GPS_KEY) ?? 'waze');
  const [wa, setWa] = useState<WaPanel>({ status: null, settings: null, messages: [], error: null });
  const session = auth.session;
  const remote = auth.phase === 'autenticado' && !!session;

  const onAuthLost = useCallback(() => {
    setAuth((a) => ({ ...a, phase: 'anonimo', session: null, live: 'off' }));
    setSnap(null);
    setError('Sua sessão terminou. Entre de novo para continuar.');
  }, []);

  const inflight = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const refresh = useCallback(async () => {
    if (inflight.current) {
      again.current = true;
      return inflight.current;
    }
    const run = async () => {
      do {
        again.current = false;
        try {
          setSnap(await api.state());
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) onAuthLost();
          else setError((e as Error).message);
          return;
        }
      } while (again.current);
    };
    inflight.current = run().finally(() => {
      inflight.current = null;
    });
    return inflight.current;
  }, [onAuthLost]);

  const reloadWa = useCallback(async () => {
    try {
      const [status, settings, msgs] = await Promise.all([api.wa.status(), api.wa.settings(), api.wa.messages()]);
      setWa({ status, settings, messages: msgs.messages, error: null });
    } catch (e) {
      setWa((w) => ({ ...w, error: (e as Error).message }));
    }
  }, []);

  const applySession = useCallback((s: Session) => {
    setAuth((a) => ({ ...a, phase: 'autenticado', session: s, backendOnline: true }));
    setGps(s.preferences.gpsProvider || 'waze');
    setError(null);
  }, []);

  useEffect(() => {
    let alive = true;
    void api.session().then((r) => {
      if (!alive) return;
      setAuth((a) => ({ ...a, phase: r.session ? 'autenticado' : 'anonimo', session: r.session, localAvailable: r.localAvailable, backendOnline: r.online }));
      if (r.session) setGps(r.session.preferences.gpsProvider || 'waze');
    });
    return () => {
      alive = false;
    };
  }, []);

  // ao autenticar: estado inicial + canal de eventos (com reconexão e nova busca)
  useEffect(() => {
    if (!remote || !session) return;
    void refresh();
    const admin = session.user.role === 'admin';
    if (admin) void reloadWa();
    const latest = new Map<string, number>();
    let t: ReturnType<typeof setTimeout> | null = null;
    const soon = () => {
      if (t) return;
      t = setTimeout(() => {
        t = null;
        void refresh();
      }, 80);
    };
    const unsub = subscribe({
      changed: soon,
      onState: (live) => setAuth((a) => ({ ...a, live })),
      onReconnect: () => {
        void refresh();
        if (admin) void reloadWa();
      },
      waStatus: (s) => setWa((w) => ({ ...w, status: s })),
      waSettings: (s) => setWa((w) => ({ ...w, settings: s })),
      waMessage: (m) => {
        // descarta atualização mais velha que a já conhecida (BUG-010)
        if ((latest.get(m.id) ?? 0) > m.version) return;
        latest.set(m.id, m.version);
        setWa((w) => {
          const i = w.messages.findIndex((x) => x.id === m.id);
          const messages = i >= 0 ? w.messages.map((x) => (x.id === m.id && x.version <= m.version ? m : x)) : [m, ...w.messages].slice(0, 200);
          return { ...w, messages };
        });
      },
    });
    return () => {
      if (t) clearTimeout(t);
      unsub();
    };
  }, [remote, session, refresh, reloadWa]);

  // ---------- estado exibido ----------
  const state: LogisticsState = useMemo(() => {
    if (!remote || !snap) return { ...local, signatures: { ...local.signatures } };
    const w = draft?.windows ?? {};
    const orders = draft ? snap.orders.map((o) => (o.id in w ? { ...o, window: w[o.id] } : o)) : snap.orders;
    let route: Route | null = snap.route;
    if (app === 'motorista') route = snap.routes.find((r) => r.id === selected) ?? null;
    else if (selected) route = snap.routes.find((r) => r.id === selected) ?? snap.route;
    if (draft) route = draft.route;
    return {
      version: 1,
      seq: 0,
      orders,
      route,
      occurrences: snap.occurrences,
      receipts: snap.receipts,
      events: snap.events,
      notifications: snap.notifications,
      cpfs: {},
      signatures: Object.fromEntries(sigs.current),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote, snap, local, draft, selected, app, sigVer]);
  const stateRef = useRef(state);
  stateRef.current = state;

  // ---------- ações ----------
  const call = useCallback(
    async (fn: () => Promise<unknown>): Promise<boolean> => {
      try {
        await fn();
        await refresh();
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) onAuthLost();
        else setError((e as Error).message);
        await refresh();
        return false;
      }
    },
    [refresh, onAuthLost],
  );

  const dispatch = useCallback(
    async (a: LogisticsAction): Promise<boolean> => {
      if (!remote) {
        localDispatch(a);
        return true;
      }
      const s = stateRef.current;
      const routeId = s.route?.id ?? '';
      switch (a.type) {
        case 'order/create':
          return call(() => api.createOrder({ ...a.input, id: a.id, externalTest: a.externalTest === true, externalConsent: a.externalConsent === true }));
        case 'order/confirm':
          return call(() => api.confirmOrder(a.orderId, a.seller));
        case 'route/create': {
          const ids = a.orderIds.filter((id) => s.orders.find((o) => o.id === id)?.status === 'confirmado');
          if (!ids.length) return false;
          setDraft({
            route: { id: a.id, date: a.date, driver: a.driver, vehicle: a.vehicle, orderIds: ids, status: 'rascunho', current: 0, stops: Object.fromEntries(ids.map((id) => [id, {}])) },
            windows: Object.fromEntries(ids.map((id) => [id, s.orders.find((o) => o.id === id)?.window ?? ''])),
          });
          return true;
        }
        case 'route/move': {
          const d = draftRef.current;
          if (!d || a.from === a.to || a.to < 0 || a.to >= d.route.orderIds.length) return false;
          const ids = [...d.route.orderIds];
          const [m] = ids.splice(a.from, 1);
          ids.splice(a.to, 0, m);
          setDraft({ ...d, route: { ...d.route, orderIds: ids } });
          return true;
        }
        case 'route/window': {
          const d = draftRef.current;
          if (!d) return false;
          setDraft({ ...d, windows: { ...d.windows, [a.orderId]: a.window.slice(0, 40) } });
          return true;
        }
        case 'route/discard':
          setDraft(null);
          return true;
        case 'route/confirm': {
          const d = draftRef.current;
          if (!d || !snap) return false;
          const driverId = snap.drivers.find((x) => x.name === d.route.driver)?.id ?? '';
          const vehicleId = snap.vehicles.find((x) => x.label === d.route.vehicle)?.id ?? '';
          const ok = await call(() => api.createRoute({ date: d.route.date, driverId, vehicleId, orderIds: d.route.orderIds, windows: d.windows, reviewed: true }));
          if (ok) {
            setDraft(null);
            setSelected(null);
          }
          return ok;
        }
        case 'route/start':
          return call(() => api.routeAction(routeId, 'start'));
        case 'route/next':
          return call(() => api.routeAction(routeId, 'next'));
        case 'route/archive':
          return call(() => api.routeAction(routeId, 'archive'));
        case 'stop/navigate':
          return call(() => api.stopAction(routeId, a.orderId, 'navigate', { simulated: a.simulated, provider: a.provider ?? 'waze' }));
        case 'stop/arrive':
          return call(() => api.stopAction(routeId, a.orderId, 'arrive', { location: a.location ?? null }));
        case 'stop/delay':
          return call(() => api.stopAction(routeId, a.orderId, 'delay'));
        case 'stop/contact':
          return call(() => api.stopAction(routeId, a.orderId, 'contact', { channel: a.channel === 'WhatsApp' ? 'whatsapp' : 'ligacao', simulated: a.simulated }));
        case 'stop/occurrence':
          return call(() => api.stopAction(routeId, a.occurrence.orderId, 'occurrence', { kind: a.occurrence.kind, note: a.occurrence.note }));
        case 'demo/reset':
          setDraft(null);
          return call(() => api.resetDemo());
        default:
          return true; // notify/* e stop/complete não se aplicam ao modo servidor
      }
    },
    [remote, localDispatch, call, snap],
  );

  /** Modo local: registra a notificação como simulada. No modo servidor quem notifica é o backend (outbox). */
  const notify = useCallback(
    (type: NotificationType, orderId: string) => {
      if (remote) return;
      const s = localRef.current;
      const o = s.orders.find((x) => x.id === orderId);
      if (!o) return;
      const base: NotificationLog = { id: uid(), at: nowIso(), orderId, type, to: maskPhone(o.customer.phone), channel: 'local', status: 'simulado' };
      if (alreadyNotified(s, type, orderId)) localDispatch({ type: 'notify/log', entry: { ...base, status: 'duplicado', detail: 'Já registrada para este pedido — não reenviada.' } });
      else localDispatch({ type: 'notify/log', entry: { ...base, detail: 'Demonstração local (sem login): nenhuma mensagem enviada.' } });
    },
    [remote, localDispatch],
  );

  const completeStop = useCallback(
    async (orderId: string, input: ReceiptInput & { confirmed: boolean }, signature: string): Promise<CompleteResult> => {
      const s = stateRef.current;
      const order = s.orders.find((o) => o.id === orderId)!;
      const route = s.route!;
      if (!remote) {
        const check = checkReceipt(input, order, s.cpfs[orderId]);
        if (Object.keys(check.errors).length || !input.confirmed) return { ok: false, check };
        const receipt: Receipt = {
          id: uid(),
          orderId,
          orderCode: order.code,
          product: order.product,
          quantity: order.quantity,
          driver: route.driver,
          vehicle: route.vehicle,
          receiverName: input.receiverName.trim().replace(/\s+/g, ' '),
          receiverCpfMasked: maskCpf(input.cpf),
          relation: input.relation,
          authorization: input.relation === 'terceiro' ? { authorizedBy: input.authorizedBy.trim(), means: input.authorizationMeans.trim() } : undefined,
          reviewNotes: check.divergences,
          notes: input.notes.trim().slice(0, 500),
          at: nowIso(),
          location: route.stops[orderId]?.location ?? null,
          status: 'entregue',
        };
        localDispatch({ type: 'stop/complete', receipt, signature, cpfFull: input.cpf });
        notify('entrega_concluida', orderId);
        return { ok: true, receipt, check };
      }
      // modo servidor: a validação e a comparação com o cadastro (CPF por HMAC) são feitas no servidor
      const local = checkReceipt(input, order, input.cpf); // só erros de formulário; divergências vêm do servidor
      const formErrors = { ...local.errors };
      delete formErrors.review;
      if (Object.keys(formErrors).length || !input.confirmed) return { ok: false, check: { errors: formErrors, divergences: [] } };
      try {
        const r = (await api.stopAction(route.id, orderId, 'complete', { ...input, signature })) as { receipt: Receipt; divergences: string[] };
        sigs.current.set(r.receipt.id, signature);
        bump((n) => n + 1);
        await refresh();
        return { ok: true, receipt: r.receipt, check: { errors: {}, divergences: r.divergences } };
      } catch (e) {
        if (e instanceof ApiError && e.status === 400 && e.fields) {
          const { divergences, ...errors } = e.fields;
          return { ok: false, check: { errors, divergences: divergences ? divergences.split(' | ') : [] } };
        }
        if (e instanceof ApiError && e.status === 401) onAuthLost();
        else setError((e as Error).message);
        return { ok: false, check: { errors: {}, divergences: [] } };
      }
    },
    [remote, localDispatch, notify, refresh, onAuthLost],
  );

  const signatureFor = useCallback(
    async (id: string) => {
      if (!remote) return localRef.current.signatures[id];
      if (sigs.current.has(id)) return sigs.current.get(id);
      try {
        const r = await api.signature(id);
        sigs.current.set(id, r.signature);
        bump((n) => n + 1);
        return r.signature;
      } catch (e) {
        setError((e as Error).message);
        return undefined;
      }
    },
    [remote],
  );

  const authAct = useCallback(
    async (fn: () => Promise<Session>) => {
      try {
        applySession(await fn());
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    },
    [applySession],
  );
  const login = useCallback((u: string, p: string) => authAct(() => api.login(u, p)), [authAct]);
  const loginLocal = useCallback(() => authAct(() => api.loginLocal()), [authAct]);
  const loginWithCode = useCallback((c: string) => authAct(() => api.pair(c)), [authAct]);
  const logout = useCallback(async () => {
    await api.logout();
    sigs.current.clear();
    setSnap(null);
    setDraft(null);
    setSelected(null);
    setWa({ status: null, settings: null, messages: [], error: null });
    setAuth((a) => ({ ...a, phase: 'anonimo', session: null, live: 'off' }));
  }, []);

  const setGpsProvider = useCallback(
    (p: string) => {
      setGps(p);
      if (remote) void api.setGps(p).catch((e: Error) => setError(e.message));
      else storage()?.setItem(GPS_KEY, p);
    },
    [remote],
  );

  const waAct = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      const r = await fn();
      setWa((w) => ({ ...w, error: null }));
      return r;
    } catch (e) {
      setWa((w) => ({ ...w, error: (e as Error).message }));
      return null;
    }
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      mode: remote ? 'servidor' : 'local',
      state,
      snapshot: snap,
      dispatch,
      notify,
      completeStop,
      signatureFor,
      error,
      clearError: () => setError(null),
      auth,
      login,
      loginLocal,
      loginWithCode,
      logout,
      refresh,
      selectRoute: setSelected,
      gpsProvider: gps,
      setGpsProvider,
      wa,
      waAct,
      reloadWa,
    }),
    [remote, state, snap, dispatch, notify, completeStop, signatureFor, error, auth, login, loginLocal, loginWithCode, logout, refresh, gps, setGpsProvider, wa, waAct, reloadWa],
  );
  return <LogisticsCtx.Provider value={value}>{children}</LogisticsCtx.Provider>;
}
