import { useState } from 'react';
import { useLogistics } from '../LogisticsContext.tsx';
import { NOTIFICATION_LABELS } from '../notifications.ts';
import { dashboard } from '../store.ts';
import type { NotificationStatus, Receipt } from '../types.ts';
import { Empty, fmtDT, fmtTime, Modal, StatusBadge } from './common.tsx';
import { downloadReceipt } from './receiptFiles.ts';
import { RECEIPT_DISCLAIMER } from '../receiptPdf.ts';

export const NOTIF_STATUS_LABEL: Record<NotificationStatus, string> = {
  simulado: 'Simulada',
  na_fila: 'Na fila',
  enviando: 'Enviando',
  enviado: 'Enviada',
  aceito: 'Aceita pelo WhatsApp',
  entregue: 'Entregue no aparelho',
  lido: 'Lida',
  incerto: 'Envio incerto',
  falhou: 'Falhou',
  bloqueado: 'Bloqueada',
  duplicado: 'Duplicada (ignorada)',
};

export function TrackingTab() {
  const { state, signatureFor, mode } = useLogistics();
  const d = dashboard(state);
  const [view, setView] = useState<Receipt | null>(null);
  const r = state.route;
  const kpis = [
    { k: 'pendentes', label: 'Pendentes', v: d.pendentes },
    { k: 'rota', label: 'Em rota', v: d.emRota },
    { k: 'ok', label: 'Concluídas', v: d.concluidas },
    { k: 'oc', label: 'Ocorrências', v: d.ocorrencias },
  ];
  return (
    <div className="lg-track">
      <div className="lg-kpis" data-testid="kpis">
        {kpis.map((x) => (
          <div key={x.k} className={`lg-kpi lg-kpi--${x.k}`} data-kpi={x.k}>
            <span className="lg-kpi-v">{x.v}</span>
            <span className="lg-kpi-l">{x.label}</span>
          </div>
        ))}
      </div>
      <section className="lg-card" data-testid="tracking-route">
        <h3>Progresso da rota</h3>
        {r ? (
          <>
            <div className="lg-progress" role="progressbar" aria-label="Progresso da rota no acompanhamento" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(d.routeProgress * 100)}>
              <span style={{ width: `${d.routeProgress * 100}%` }} />
            </div>
            <p className="lg-muted">
              {Math.round(d.routeProgress * 100)}% · {r.driver} · {r.status === 'rascunho' ? 'rascunho' : r.status === 'confirmada' ? 'aguardando saída' : r.status === 'em_andamento' ? 'em andamento' : 'concluída'}
            </p>
          </>
        ) : (
          <p className="lg-muted">Nenhum roteiro ativo.</p>
        )}
        <div className="lg-table-wrap">
          <table className="lg-table">
            <thead>
              <tr>
                <th scope="col">Pedido</th>
                <th scope="col">Cliente</th>
                <th scope="col">Cidade</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {state.orders.map((o) => (
                <tr key={o.id}>
                  <td>{o.code}</td>
                  <td>{o.customer.name}</td>
                  <td>{o.address.city}</td>
                  <td>
                    <StatusBadge status={o.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="lg-grid">
        <section className="lg-card" aria-labelledby="lg-receipts-title">
          <h3 id="lg-receipts-title">Comprovantes demonstrativos</h3>
          {state.receipts.length === 0 ? (
            <Empty title="Nenhum comprovante ainda.">Eles aparecem aqui quando o motorista conclui uma entrega.</Empty>
          ) : (
            <ul className="lg-list" data-testid="receipts">
              {state.receipts.map((rc) => (
                <li key={rc.id} className="lg-list-item">
                  <div>
                    <strong>{rc.orderCode}</strong> · {rc.receiverName}
                    <span className="lg-muted lg-block">
                      {fmtDT(rc.at)} · {rc.relation === 'titular' ? 'titular' : 'terceiro autorizado'} · {rc.id.slice(0, 8)}
                    </span>
                  </div>
                  <div className="lg-btn-row">
                    <button type="button" className="lg-btn lg-btn--ghost lg-btn--sm" onClick={() => {
                        setView(rc);
                        void signatureFor(rc.id);
                      }}>
                      Ver
                    </button>
                    <button type="button" className="lg-btn lg-btn--outline lg-btn--sm" onClick={async () => void downloadReceipt(rc, await signatureFor(rc.id))}>
                      Baixar PDF
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="lg-card" aria-labelledby="lg-notif-title">
          <h3 id="lg-notif-title">Notificações ao cliente</h3>
          {state.notifications.length === 0 ? (
            <Empty title="Nenhuma notificação registrada." />
          ) : (
            <ul className="lg-feed" data-testid="notifications">
              {state.notifications.slice(0, 40).map((n) => (
                <li key={n.id}>
                  <span className="lg-feed-t">{fmtTime(n.at)}</span>
                  <span>
                    {NOTIFICATION_LABELS[n.type]} · {state.orders.find((o) => o.id === n.orderId)?.code} · {n.to}
                    <span className={`lg-nstatus lg-nstatus--${n.status}`}>{NOTIF_STATUS_LABEL[n.status]}</span>
                    {n.detail && <span className="lg-muted lg-block">{n.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="lg-card" aria-labelledby="lg-events-title">
        <h3 id="lg-events-title">Histórico de eventos</h3>
        <ul className="lg-feed" data-testid="events">
          {state.events.slice(0, 60).map((e) => (
            <li key={e.id}>
              <span className="lg-feed-t">{fmtDT(e.at)}</span>
              <span>{e.text}</span>
            </li>
          ))}
        </ul>
      </section>

      {view && (
        <Modal open onClose={() => setView(null)} title={`Comprovante ${view.orderCode}`} testId="receipt-view">
          <p className="lg-warn">{RECEIPT_DISCLAIMER}</p>
          <dl className="lg-dl">
            <dt>Identificador</dt>
            <dd>{view.id}</dd>
            <dt>Produto</dt>
            <dd>
              {view.product} × {view.quantity}
            </dd>
            <dt>Motorista</dt>
            <dd>
              {view.driver} · {view.vehicle}
            </dd>
            <dt>Recebedor</dt>
            <dd>
              {view.receiverName} · CPF {view.receiverCpfMasked} · {view.relation === 'titular' ? 'titular' : `terceiro autorizado por ${view.authorization?.authorizedBy} (${view.authorization?.means})`}
            </dd>
            <dt>Data e hora</dt>
            <dd>{fmtDT(view.at)}</dd>
            {view.reviewNotes.length > 0 && (
              <>
                <dt>Divergências revisadas</dt>
                <dd>{view.reviewNotes.join(' ')}</dd>
              </>
            )}
            <dt>Localização</dt>
            <dd>{view.location ? `${view.location.lat.toFixed(5)}, ${view.location.lng.toFixed(5)}` : 'não registrada'}</dd>
          </dl>
          {state.signatures[view.id] ? <img className="lg-sig-img" src={state.signatures[view.id]} alt={`Assinatura de ${view.receiverName}`} /> : <p className="lg-muted">{mode === 'servidor' ? 'Carregando assinatura (acesso restrito)…' : 'Assinatura indisponível (mantida só em memória até recarregar a página).'}</p>}
          <div className="lg-actions">
            <button type="button" className="lg-btn lg-btn--primary" onClick={async () => void downloadReceipt(view, await signatureFor(view.id))}>
              Baixar PDF demonstrativo
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
