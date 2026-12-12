import { useEffect, useState } from 'react';
import { nowIso, uid, useLogistics } from '../LogisticsContext.tsx';
import type { OccurrenceKind, Order, Receipt, Route, StopState } from '../types.ts';
import { OCCURRENCE_LABEL } from '../types.ts';
import { GPS_LABEL, GPS_PROVIDERS, gpsAvailability, navigationUrl, type GpsProvider } from '../gps.ts';
import { formatAddress, formatPhone, telUrl, whatsappUrl } from '../validation.ts';
import { Empty, Field, fmtTime, Modal, StatusBadge } from './common.tsx';
import { ReceiptDialog } from './ReceiptDialog.tsx';
import { downloadReceipt } from './receiptFiles.ts';

type Dlg = null | 'nav' | 'arrive' | 'occurrence' | 'receipt' | { contact: 'ligação' | 'WhatsApp' };

/** Ações externas reais (GPS, ligação, WhatsApp) só para pedido de TESTE REAL autorizado; nunca para dados fictícios. */
export const externalAllowed = (o: Order) => !!o.externalOk && !o.demo && !o.address.demo;

export function DriverTab({ onGoDispatch }: { onGoDispatch?: () => void }) {
  const { state, dispatch, notify, gpsProvider, signatureFor } = useLogistics();
  const route = state.route;
  const [parked, setParked] = useState(false);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [done, setDone] = useState<Receipt | null>(null);
  const [toast, setToast] = useState('');
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  if (!route || route.status === 'rascunho') {
    return (
      <div className="lg-driver">
        <Empty title="Nenhum roteiro confirmado para hoje.">Monte e confirme o roteiro na Expedição.</Empty>
        {onGoDispatch && (
          <button type="button" className="lg-btn lg-btn--primary lg-btn--lg lg-btn--block" onClick={onGoDispatch}>
            Ir para Expedição
          </button>
        )}
      </div>
    );
  }

  const orders = route.orderIds.map((id) => state.orders.find((o) => o.id === id)!);
  const total = orders.length;
  const finished = orders.filter((o) => route.stops[o.id]?.outcome).length;
  const cur = route.status === 'em_andamento' ? orders[route.current] : undefined;
  const st: StopState = cur ? (route.stops[cur.id] ?? {}) : {};

  const start = () => {
    dispatch({ type: 'route/start', at: nowIso() });
    for (const o of orders) void notify('saiu_para_entrega', o.id);
    if (orders[0]) void notify('previsao_chegada', orders[0].id);
    setToast('Rota iniciada. Avisos de saída registrados para cada cliente.');
  };
  const next = () => {
    const before = route.current;
    dispatch({ type: 'route/next', at: nowIso() });
    setDone(null);
    setParked(false);
    const r = state.route!;
    // próxima pendente (o reducer faz o mesmo cálculo)
    for (let i = before + 1; i < r.orderIds.length; i++) {
      if (!r.stops[r.orderIds[i]]?.outcome) {
        void notify('previsao_chegada', r.orderIds[i]);
        break;
      }
    }
  };

  return (
    <div className="lg-driver" data-testid="driver">
      <header className="lg-driver-head">
        <div>
          <strong>{route.driver}</strong>
          <span className="lg-muted lg-block">{route.vehicle}</span>
        </div>
        <span className={`lg-pill lg-pill--${route.status}`} data-testid="route-status">
          {route.status === 'confirmada' ? 'Pronta para sair' : route.status === 'em_andamento' ? 'Em rota' : 'Rota concluída'}
        </span>
      </header>
      <div className="lg-progress" role="progressbar" aria-label="Progresso da rota" aria-valuemin={0} aria-valuemax={total} aria-valuenow={finished} aria-valuetext={`${finished} de ${total} paradas concluídas`}>
        <span style={{ width: `${(finished / Math.max(1, total)) * 100}%` }} />
      </div>
      <p className="lg-muted" data-testid="route-progress">
        {finished} de {total} paradas com desfecho
      </p>

      {route.status === 'confirmada' && (
        <button type="button" className="lg-btn lg-btn--primary lg-btn--xl lg-btn--block" onClick={start}>
          Começar rota
        </button>
      )}

      {cur && (
        <section className="lg-next" aria-labelledby="lg-next-title" data-testid="current-stop">
          <p className="lg-kicker">
            Parada {route.current + 1} de {total}
          </p>
          <h3 id="lg-next-title">
            {cur.customer.name} · {cur.code}
          </h3>
          <p>{formatAddress(cur.address)}</p>
          {cur.address.demo && <span className="lg-tag">endereço demonstrativo</span>}
          <p className="lg-muted">
            {cur.product} × {cur.quantity} · janela {cur.window || 'a definir'} · tel. {formatPhone(cur.customer.phone)}
          </p>
          <ul className="lg-timeline" aria-label="Registro desta parada">
            <li className={st.navigatedAt ? 'is-on' : ''}>Navegação {st.navigatedAt ? fmtTime(st.navigatedAt) : '—'}</li>
            <li className={st.arrivedAt ? 'is-on' : ''}>Chegada {st.arrivedAt ? fmtTime(st.arrivedAt) : '—'}</li>
            <li className={st.outcome ? 'is-on' : ''}>{st.outcome === 'entregue' ? 'Entregue' : st.outcome === 'ocorrencia' ? 'Ocorrência' : 'Desfecho —'}</li>
          </ul>

          {!st.outcome ? (
            <>
              <button type="button" className={`lg-switch${parked ? ' is-on' : ''}`} aria-pressed={parked} onClick={() => setParked((p) => !p)} data-testid="parked-toggle">
                <span aria-hidden="true" className="lg-switch-knob" />
                {parked ? 'Veículo parado — ações liberadas' : 'Confirme que o veículo está parado'}
              </button>
              <div className="lg-driver-actions">
                <button type="button" className="lg-btn lg-btn--primary lg-btn--xl" disabled={!parked} onClick={() => setDlg('nav')}>
                  Navegar ({GPS_LABEL[(gpsProvider as GpsProvider) in GPS_LABEL ? (gpsProvider as GpsProvider) : 'waze']})
                </button>
                <button type="button" className="lg-btn lg-btn--dark lg-btn--xl" disabled={!parked || !!st.arrivedAt} onClick={() => setDlg('arrive')}>
                  {st.arrivedAt ? `Chegada ${fmtTime(st.arrivedAt)}` : 'Chegamos'}
                </button>
                <button type="button" className="lg-btn lg-btn--outline lg-btn--lg" disabled={!parked} onClick={() => setDlg({ contact: 'ligação' })}>
                  Ligar
                </button>
                <button type="button" className="lg-btn lg-btn--outline lg-btn--lg" disabled={!parked} onClick={() => setDlg({ contact: 'WhatsApp' })}>
                  WhatsApp
                </button>
                <button
                  type="button"
                  className="lg-btn lg-btn--outline lg-btn--lg"
                  disabled={!!st.delayedAt}
                  onClick={() => {
                    dispatch({ type: 'stop/delay', orderId: cur.id, at: nowIso() });
                    void notify('atraso_entrega', cur.id);
                    setToast('Atraso informado ao cliente.');
                  }}
                >
                  {st.delayedAt ? 'Atraso informado' : 'Informar atraso'}
                </button>
                <button type="button" className="lg-btn lg-btn--warn lg-btn--lg" onClick={() => setDlg('occurrence')}>
                  Registrar ocorrência
                </button>
              </div>
              <button type="button" className="lg-btn lg-btn--primary lg-btn--xl lg-btn--block" disabled={!st.arrivedAt} onClick={() => setDlg('receipt')}>
                Concluir entrega (comprovante)
              </button>
              {!st.arrivedAt && <p className="lg-hint">Registre a chegada antes de concluir. A entrega nunca é marcada automaticamente por GPS.</p>}
            </>
          ) : (
            <div className="lg-done" role="status">
              <strong>{st.outcome === 'entregue' ? 'Entrega concluída.' : 'Ocorrência registrada.'}</strong>
              {done && (
                <button type="button" className="lg-btn lg-btn--outline" onClick={async () => void downloadReceipt(done, await signatureFor(done.id))}>
                  Baixar PDF demonstrativo
                </button>
              )}
              <button type="button" className="lg-btn lg-btn--primary lg-btn--xl lg-btn--block" onClick={next} data-testid="next-stop">
                {finished === total ? 'Encerrar rota' : 'Próxima entrega'}
              </button>
            </div>
          )}
        </section>
      )}

      {route.status === 'concluida' && (
        <div className="lg-done" role="status">
          <strong>Rota concluída.</strong> Veja os comprovantes e o histórico em Acompanhamento.
        </div>
      )}

      <h3 className="lg-mt">Paradas</h3>
      <ol className="lg-stops" data-testid="driver-stops">
        {orders.map((o, i) => (
          <li key={o.id} className={`lg-stop${cur?.id === o.id ? ' is-current' : ''}`}>
            <span className="lg-stop-n" aria-hidden="true">
              {i + 1}
            </span>
            <div className="lg-stop-body">
              <strong>
                {o.code} · {o.address.city}
              </strong>
              <span className="lg-muted lg-block">{o.customer.name}</span>
            </div>
            <StatusBadge status={o.status} />
          </li>
        ))}
      </ol>
      <p className="sr-only" aria-live="polite">
        {toast}
      </p>
      {toast && (
        <p className="lg-toast" aria-hidden="true">
          {toast}
        </p>
      )}

      {cur && dlg === 'nav' && <NavDialog order={cur} onClose={() => setDlg(null)} onGo={(simulated, provider) => {
        void dispatch({ type: 'stop/navigate', orderId: cur.id, at: nowIso(), simulated, provider });
        void notify('motorista_a_caminho', cur.id);
        setDlg(null);
        setToast(simulated ? 'Navegação simulada iniciada.' : `${GPS_LABEL[provider]} aberto. Volte aqui ao chegar.`);
      }} />}
      {cur && dlg === 'arrive' && <ArriveDialog onClose={() => setDlg(null)} onArrive={(location) => {
        dispatch({ type: 'stop/arrive', orderId: cur.id, at: nowIso(), location });
        void notify('motorista_chegou', cur.id);
        setDlg(null);
      }} />}
      {cur && dlg && typeof dlg === 'object' && <ContactDialog order={cur} channel={dlg.contact} onClose={() => setDlg(null)} onDone={(simulated) => {
        void dispatch({ type: 'stop/contact', orderId: cur.id, at: nowIso(), channel: dlg.contact, simulated });
        setDlg(null);
        setToast(`${dlg.contact === 'ligação' ? 'Ligação' : 'WhatsApp'} ${simulated ? 'simulado(a)' : 'aberto(a) no aparelho'}.`);
      }} />}
      {cur && dlg === 'occurrence' && <OccurrenceDialog order={cur} onClose={() => setDlg(null)} onSave={(kind, note) => {
        dispatch({ type: 'stop/occurrence', occurrence: { id: uid(), orderId: cur.id, kind, note, at: nowIso() } });
        setDlg(null);
        setToast(`Ocorrência registrada: ${OCCURRENCE_LABEL[kind]}.`);
      }} />}
      {cur && dlg === 'receipt' && <ReceiptDialog order={cur} route={route} onClose={() => setDlg(null)} onDone={(r) => {
        setDone(r);
        setDlg(null);
        setToast('Entrega concluída e comprovante gerado.');
      }} />}
    </div>
  );
}

function NavDialog({ order, onClose, onGo }: { order: Order; onClose: () => void; onGo: (simulated: boolean, provider: GpsProvider) => void }) {
  const { gpsProvider, setGpsProvider } = useLogistics();
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const provider: GpsProvider = (GPS_PROVIDERS as string[]).includes(gpsProvider) ? (gpsProvider as GpsProvider) : 'waze';
  const avail = gpsAvailability(provider, { coords: null, userAgent: ua });
  const url = navigationUrl(provider, order.address, null);
  const real = externalAllowed(order);
  const [copied, setCopied] = useState('');
  const copy = async () => {
    const text = formatAddress(order.address);
    try {
      await navigator.clipboard.writeText(text);
      setCopied('Endereço copiado. Cole no aplicativo de mapas.');
    } catch {
      setCopied('Não foi possível copiar automaticamente (exige HTTPS). Selecione o endereço acima e copie.');
    }
  };
  return (
    <Modal open onClose={onClose} title="Sair para navegação" testId="nav-dialog">
      <p>
        Destino: <strong className="lg-select-all">{formatAddress(order.address)}</strong>
      </p>
      <fieldset className="lg-fieldset">
        <legend>Aplicativo de navegação (fica salvo)</legend>
        <div className="lg-seg lg-seg--wrap" role="radiogroup" aria-label="Aplicativo de navegação">
          {GPS_PROVIDERS.map((p) => {
            const av = gpsAvailability(p, { coords: null, userAgent: ua });
            return (
              <label key={p} className={`lg-seg-opt${provider === p ? ' is-on' : ''}${av.ok ? '' : ' is-off'}`} title={av.reason}>
                <input type="radio" name="gps" value={p} checked={provider === p} onChange={() => setGpsProvider(p)} />
                {GPS_LABEL[p]}
              </label>
            );
          })}
        </div>
      </fieldset>
      {!avail.ok && (
        <p className="lg-warn" role="note" data-testid="gps-unavailable">
          {avail.reason}
        </p>
      )}
      <p className="lg-muted">Uma parada por vez: o aplicativo não avisa este sistema quando você chega — volte aqui e toque em “Chegamos”. A ordem das paradas é a do roteiro.</p>
      {!real ? (
        <p className="lg-warn" role="note">
          {order.demo || order.address.demo ? 'Endereço fictício de demonstração: a abertura do aplicativo fica bloqueada. Use a navegação simulada.' : 'Pedido sem autorização de teste real: use a navegação simulada.'}
        </p>
      ) : (
        url && (
          <p className="lg-muted lg-break">
            Link: <code data-testid="gps-link">{url}</code>
          </p>
        )
      )}
      {copied && (
        <p className="lg-muted" role="status">
          {copied}
        </p>
      )}
      <div className="lg-actions">
        <button type="button" className="lg-btn lg-btn--ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="lg-btn lg-btn--outline" onClick={() => onGo(true, provider)}>
          Simular navegação
        </button>
        {provider === 'copiar' ? (
          <button type="button" className="lg-btn lg-btn--primary" onClick={() => void copy()}>
            Copiar endereço
          </button>
        ) : (
          real &&
          avail.ok &&
          url && (
            <button
              type="button"
              className="lg-btn lg-btn--primary"
              onClick={() => {
                window.open(url, '_blank', 'noopener,noreferrer');
                onGo(false, provider);
              }}
            >
              Abrir no {GPS_LABEL[provider]}
            </button>
          )
        )}
      </div>
    </Modal>
  );
}

function ArriveDialog({ onClose, onArrive }: { onClose: () => void; onArrive: (loc: StopState['location']) => void }) {
  const [withLoc, setWithLoc] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const secure = typeof window === 'undefined' || window.isSecureContext;
  const go = () => {
    if (!withLoc || !secure || !('geolocation' in navigator)) return onArrive(null);
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => onArrive({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => {
        setBusy(false);
        setMsg('Localização não autorizada ou indisponível. Registre a chegada sem localização.');
        setWithLoc(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  };
  return (
    <Modal open onClose={onClose} title="Registrar chegada" testId="arrive-dialog">
      <p>O horário atual será registrado. Isto não conclui a entrega.</p>
      {secure ? (
        <label className="lg-check">
          <input type="checkbox" checked={withLoc} onChange={(e) => setWithLoc(e.target.checked)} /> Incluir minha localização uma única vez (pede permissão; sem rastreamento contínuo)
        </label>
      ) : (
        <p className="lg-muted" data-testid="geo-insecure">
          Localização indisponível neste endereço: o navegador só libera GPS em HTTPS ou no próprio computador. A chegada é registrada só com o horário (os links de navegação funcionam normalmente).
        </p>
      )}
      {msg && (
        <p className="lg-error" role="alert">
          {msg}
        </p>
      )}
      <div className="lg-actions">
        <button type="button" className="lg-btn lg-btn--ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="lg-btn lg-btn--primary" onClick={go} disabled={busy}>
          {busy ? 'Obtendo localização…' : 'Registrar chegada'}
        </button>
      </div>
    </Modal>
  );
}

function ContactDialog({ order, channel, onClose, onDone }: { order: Order; channel: 'ligação' | 'WhatsApp'; onClose: () => void; onDone: (simulated: boolean) => void }) {
  const link = channel === 'ligação' ? telUrl(order.customer.phone) : whatsappUrl(order.customer.phone, `Olá, ${order.customer.name.split(' ')[0]}! Aqui é o motorista da entrega ${order.code}.`);
  const real = externalAllowed(order);
  return (
    <Modal open onClose={onClose} title={channel === 'ligação' ? 'Ligar para o cliente' : 'WhatsApp do cliente'} testId="contact-dialog">
      <p>
        Telefone cadastrado: <strong>{formatPhone(order.customer.phone)}</strong>
      </p>
      <p className="lg-muted lg-break">
        Ação real: <code>{link}</code>
      </p>
      {!real && (
        <p className="lg-warn" role="note">
          Dados fictícios: ligações e mensagens reais estão bloqueadas. A ação é apenas simulada e registrada no histórico.
        </p>
      )}
      <div className="lg-actions">
        <button type="button" className="lg-btn lg-btn--ghost" onClick={onClose}>
          Cancelar
        </button>
        {real ? (
          <a className="lg-btn lg-btn--primary" href={link} target={channel === 'WhatsApp' ? '_blank' : undefined} rel="noopener noreferrer" onClick={() => onDone(false)}>
            {channel === 'ligação' ? 'Ligar agora' : 'Abrir WhatsApp'}
          </a>
        ) : (
          <button type="button" className="lg-btn lg-btn--primary" onClick={() => onDone(true)}>
            Simular {channel}
          </button>
        )}
      </div>
    </Modal>
  );
}

function OccurrenceDialog({ order, onClose, onSave }: { order: Order; onClose: () => void; onSave: (k: OccurrenceKind, note: string) => void }) {
  const [kind, setKind] = useState<OccurrenceKind>('cliente_ausente');
  const [note, setNote] = useState('');
  const needsNote = kind === 'observacao' || kind === 'reagendamento';
  return (
    <Modal open onClose={onClose} title={`Ocorrência — ${order.code}`} testId="occurrence-dialog">
      <Field id="oc-kind" label="Tipo">
        <select id="oc-kind" value={kind} onChange={(e) => setKind(e.target.value as OccurrenceKind)}>
          {(Object.keys(OCCURRENCE_LABEL) as OccurrenceKind[]).map((k) => (
            <option key={k} value={k}>
              {OCCURRENCE_LABEL[k]}
            </option>
          ))}
        </select>
      </Field>
      <Field id="oc-note" label={needsNote ? 'Detalhes (obrigatório)' : 'Detalhes (opcional)'}>
        <textarea id="oc-note" rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <p className="lg-muted">{kind === 'observacao' ? 'Observação não encerra a parada.' : 'Esta ocorrência encerra a parada; o pedido fica com status “Ocorrência”.'}</p>
      <div className="lg-actions">
        <button type="button" className="lg-btn lg-btn--ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="lg-btn lg-btn--warn" disabled={needsNote && note.trim().length < 3} onClick={() => onSave(kind, note.trim())}>
          Registrar ocorrência
        </button>
      </div>
    </Modal>
  );
}

export type { Route };
