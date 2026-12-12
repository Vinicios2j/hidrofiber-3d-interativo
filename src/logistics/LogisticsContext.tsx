import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { NotificationType } from './notifications.ts';
import { alreadyNotified, loadState, logisticsReducer, serialize, STORAGE_KEY, type LogisticsAction } from './store.ts';
import type { LogisticsState, NotificationLog } from './types.ts';
import { maskPhone } from './validation.ts';
import { hasWaToken, setWaToken, wa, WaApiError, type WaMessage, type WaSettings, type WaStatus } from './waClient.ts';

export const nowIso = () => new Date().toISOString();
export const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`);

export interface WaState {
  backend: 'verificando' | 'online' | 'offline';
  linked: boolean;
  status: WaStatus | null;
  settings: WaSettings | null;
  messages: WaMessage[];
  error: string | null;
}

interface Ctx {
  state: LogisticsState;
  dispatch: (a: LogisticsAction) => void;
  notify: (type: NotificationType, orderId: string) => Promise<void>;
  wa: WaState;
  linkWa: (token: string) => Promise<boolean>;
  unlinkWa: () => void;
  refreshWa: () => Promise<void>;
  checkBackend: () => Promise<void>;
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

export function LogisticsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LogisticsState>(() => loadState(storage()));
  const ref = useRef(state);
  const dispatch = useCallback((a: LogisticsAction) => {
    ref.current = logisticsReducer(ref.current, a);
    setState(ref.current);
  }, []);

  // persistência local só de dados fictícios (sem CPF completo nem assinatura)
  useEffect(() => {
    try {
      storage()?.setItem(STORAGE_KEY, serialize(state));
    } catch {
      /* armazenamento indisponível: segue só em memória */
    }
  }, [state]);

  const [waState, setWa] = useState<WaState>({ backend: 'verificando', linked: false, status: null, settings: null, messages: [], error: null });
  const linkedRef = useRef(false);

  const checkBackend = useCallback(async () => {
    const h = await wa.health();
    setWa((w) => ({ ...w, backend: h ? 'online' : 'offline' }));
  }, []);
  useEffect(() => {
    void checkBackend();
  }, [checkBackend]);

  // BUG-010: o evento SSE com o estado final pode chegar antes da resposta do POST; guardamos o
  // último estado de cada mensagem para reconciliar quando a resposta chegar.
  const latestMsg = useRef(new Map<string, WaMessage>());
  const applyMessage = useCallback(
    (m: WaMessage) => {
      const known = latestMsg.current.get(m.id);
      if (known && (known.version ?? 0) > (m.version ?? 0)) return; // atualização velha
      latestMsg.current.set(m.id, m);
      setWa((w) => {
        const i = w.messages.findIndex((x) => x.id === m.id);
        const messages = i >= 0 ? w.messages.map((x) => (x.id === m.id ? m : x)) : [m, ...w.messages].slice(0, 200);
        return { ...w, messages };
      });
      const n = ref.current.notifications.find((x) => x.remoteId === m.id);
      if (n && n.status !== m.status) dispatch({ type: 'notify/update', id: n.id, patch: { status: m.status, detail: m.error ?? (m.mode === 'real' ? 'modo real' : 'modo demonstração do backend') } });
    },
    [dispatch],
  );

  const refreshWa = useCallback(async () => {
    if (!hasWaToken()) return;
    try {
      const [status, settings, msgs] = await Promise.all([wa.status(), wa.settings(), wa.messages()]);
      for (const m of msgs.messages) {
        const k = latestMsg.current.get(m.id);
        if (!k || (k.version ?? 0) <= (m.version ?? 0)) latestMsg.current.set(m.id, m);
      }
      setWa((w) => ({ ...w, status, settings, messages: msgs.messages.map((m) => latestMsg.current.get(m.id) ?? m), error: null }));
    } catch (e) {
      setWa((w) => ({ ...w, error: (e as Error).message }));
    }
  }, []);

  const unsub = useRef<(() => void) | null>(null);
  const unlinkWa = useCallback(() => {
    unsub.current?.();
    unsub.current = null;
    setWaToken(null);
    linkedRef.current = false;
    setWa((w) => ({ ...w, linked: false, status: null, settings: null, messages: [], error: null }));
  }, []);

  const linkWa = useCallback(
    async (token: string) => {
      setWaToken(token.trim());
      try {
        await wa.status();
      } catch (e) {
        setWaToken(null);
        const msg = e instanceof WaApiError && e.status === 401 ? 'Token inválido.' : e instanceof WaApiError && e.status === 429 ? (e as Error).message : 'Backend indisponível.';
        setWa((w) => ({ ...w, error: msg, linked: false }));
        return false;
      }
      linkedRef.current = true;
      setWa((w) => ({ ...w, linked: true, backend: 'online', error: null }));
      await refreshWa();
      unsub.current?.();
      unsub.current = wa.subscribe({
        status: (s) => setWa((w) => ({ ...w, status: s })),
        settings: (s) => setWa((w) => ({ ...w, settings: s })),
        message: applyMessage,
        error: () => setWa((w) => ({ ...w, error: 'Canal de eventos interrompido. Use "Atualizar".' })),
      });
      return true;
    },
    [applyMessage, refreshWa],
  );
  useEffect(() => () => unsub.current?.(), []);

  const notify = useCallback(
    async (type: NotificationType, orderId: string) => {
      const s = ref.current;
      const o = s.orders.find((x) => x.id === orderId);
      if (!o) return;
      const base: NotificationLog = { id: uid(), at: nowIso(), orderId, type, to: maskPhone(o.customer.phone), channel: 'local', status: 'simulado' };
      if (alreadyNotified(s, type, orderId)) {
        dispatch({ type: 'notify/log', entry: { ...base, status: 'duplicado', detail: 'Já registrada para este pedido — não reenviada.' } });
        return;
      }
      if (!linkedRef.current) {
        dispatch({ type: 'notify/log', entry: { ...base, detail: 'Sem backend WhatsApp vinculado: nenhuma mensagem enviada.' } });
        return;
      }
      dispatch({ type: 'notify/log', entry: { ...base, channel: 'whatsapp-backend', status: 'na_fila' } });
      try {
        const r = await wa.notify({
          type,
          orderId,
          orderCode: o.code,
          to: o.customer.phone,
          vars: { cliente: o.customer.name.split(' ')[0], pedido: o.code, produto: o.product, previsao: o.window, motorista: ref.current.route?.driver ?? '' },
        });
        if (r.skipped) dispatch({ type: 'notify/update', id: base.id, patch: { status: 'bloqueado', detail: r.reason ?? 'desativada' } });
        else if (r.duplicate) dispatch({ type: 'notify/update', id: base.id, patch: { status: 'duplicado', remoteId: r.message?.id, detail: 'O backend já tinha esta mensagem.' } });
        else if (r.message) {
          const m = latestMsg.current.get(r.message.id) ?? r.message;
          dispatch({ type: 'notify/update', id: base.id, patch: { status: m.status, remoteId: m.id, detail: m.error ?? undefined } });
          applyMessage(r.message);
        }
      } catch (e) {
        dispatch({ type: 'notify/update', id: base.id, patch: { status: 'falhou', detail: (e as Error).message } });
      }
    },
    [applyMessage, dispatch],
  );

  const value = useMemo<Ctx>(() => ({ state, dispatch, notify, wa: waState, linkWa, unlinkWa, refreshWa, checkBackend }), [state, dispatch, notify, waState, linkWa, unlinkWa, refreshWa, checkBackend]);
  return <LogisticsCtx.Provider value={value}>{children}</LogisticsCtx.Provider>;
}
