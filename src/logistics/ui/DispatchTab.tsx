import { useState } from 'react';
import { nowIso, uid, useLogistics } from '../LogisticsContext.tsx';
import { CITY_POINTS, DRIVERS, VEHICLES } from '../seed.ts';
import type { Order, Route } from '../types.ts';
import { formatAddress } from '../validation.ts';
import { Empty, Field, StatusBadge, todayIso } from './common.tsx';

export function DispatchTab({ onGoDriver }: { onGoDriver: () => void }) {
  const { state, dispatch } = useLogistics();
  const route = state.route;
  const confirmed = state.orders.filter((o) => o.status === 'confirmado');
  const [excluded, setExcluded] = useState<string[]>([]);
  const [date, setDate] = useState(todayIso());
  const [driver, setDriver] = useState(DRIVERS[0]);
  const [vehicle, setVehicle] = useState(VEHICLES[0]);

  if (route && route.status !== 'rascunho') {
    return (
      <div className="lg-grid">
        <section className="lg-card" aria-labelledby="lg-route-title">
          <h3 id="lg-route-title">Roteiro do dia {route.status === 'concluida' ? '(concluído)' : '(confirmado)'}</h3>
          <RouteHeader route={route} />
          <StopList route={route} orders={state.orders} />
          <div className="lg-actions">
            {route.status === 'concluida' ? (
              <button type="button" className="lg-btn lg-btn--primary" onClick={() => dispatch({ type: 'route/archive', at: nowIso() })}>
                Arquivar e montar novo roteiro
              </button>
            ) : (
              <button type="button" className="lg-btn lg-btn--primary" onClick={onGoDriver}>
                Abrir tela do motorista
              </button>
            )}
          </div>
        </section>
        <SchematicMap route={route} orders={state.orders} />
      </div>
    );
  }

  if (route) return <DraftEditor route={route} />;

  const toggle = (id: string) => setExcluded((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const valid = confirmed.filter((o) => !excluded.includes(o.id)).map((o) => o.id);
  return (
    <div className="lg-grid">
      <section className="lg-card" aria-labelledby="lg-dispatch-title">
        <h3 id="lg-dispatch-title">Montar roteiro do dia</h3>
        {confirmed.length === 0 ? (
          <Empty title="Nenhum pedido confirmado para expedir.">Confirme vendas na aba Vendas ou restaure os dados de demonstração.</Empty>
        ) : (
          <>
            <fieldset className="lg-fieldset">
              <legend>Pedidos confirmados</legend>
              <ul className="lg-list" data-testid="dispatch-orders">
                {confirmed.map((o) => (
                  <li key={o.id} className="lg-list-item">
                    <label className="lg-check lg-check--block">
                      <input type="checkbox" checked={!excluded.includes(o.id)} onChange={() => toggle(o.id)} />
                      <span>
                        <strong>{o.code}</strong> · {o.customer.name} — {o.address.city}/{o.address.uf}
                        <span className="lg-muted lg-block">
                          {o.product} × {o.quantity}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
            <div className="lg-row lg-row--3">
              <Field id="lg-route-date" label="Data">
                <input id="lg-route-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field id="lg-route-driver" label="Motorista (fictício)">
                <select id="lg-route-driver" value={driver} onChange={(e) => setDriver(e.target.value)}>
                  {DRIVERS.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </Field>
              <Field id="lg-route-vehicle" label="Veículo (fictício)">
                <select id="lg-route-vehicle" value={vehicle} onChange={(e) => setVehicle(e.target.value)}>
                  {VEHICLES.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="lg-actions">
              <button
                type="button"
                className="lg-btn lg-btn--primary"
                disabled={!valid.length || !date}
                onClick={() => dispatch({ type: 'route/create', id: uid(), date, driver, vehicle, orderIds: confirmed.filter((o) => valid.includes(o.id)).map((o) => o.id), at: nowIso() })}
              >
                Montar roteiro com {valid.length} parada{valid.length === 1 ? '' : 's'}
              </button>
            </div>
          </>
        )}
      </section>
      <aside className="lg-card lg-note">
        <h3>Como funciona</h3>
        <p>A equipe escolhe os pedidos e define a ordem das paradas. Esta demonstração não calcula trânsito, distância nem horário de chegada: a janela de entrega é informada manualmente.</p>
      </aside>
    </div>
  );
}

function RouteHeader({ route }: { route: Route }) {
  return (
    <p className="lg-muted">
      {new Date(`${route.date}T12:00:00`).toLocaleDateString('pt-BR')} · {route.driver} · {route.vehicle}
    </p>
  );
}

function StopList({ route, orders }: { route: Route; orders: Order[] }) {
  return (
    <ol className="lg-stops" data-testid="route-stops">
      {route.orderIds.map((id, i) => {
        const o = orders.find((x) => x.id === id)!;
        return (
          <li key={id} className="lg-stop">
            <span className="lg-stop-n" aria-hidden="true">
              {i + 1}
            </span>
            <div className="lg-stop-body">
              <strong>
                {o.code} · {o.address.city}
              </strong>
              <span className="lg-muted lg-block">
                {o.customer.name} · janela {o.window || 'a definir'}
              </span>
            </div>
            <StatusBadge status={o.status} />
          </li>
        );
      })}
    </ol>
  );
}

function DraftEditor({ route }: { route: Route }) {
  const { state, dispatch } = useLogistics();
  const [drag, setDrag] = useState<number | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [live, setLive] = useState('');
  const move = (from: number, to: number) => {
    if (to < 0 || to >= route.orderIds.length) return;
    dispatch({ type: 'route/move', from, to });
    const o = state.orders.find((x) => x.id === route.orderIds[from]);
    setLive(`${o?.code} movido para a posição ${to + 1}.`);
    setReviewed(false);
  };
  return (
    <div className="lg-grid">
      <section className="lg-card" aria-labelledby="lg-draft-title">
        <h3 id="lg-draft-title">Roteiro em rascunho — defina a ordem</h3>
        <RouteHeader route={route} />
        <p className="lg-muted">Arraste as paradas ou use as setas. A janela é a informação passada ao cliente; não é previsão calculada.</p>
        <ol className="lg-stops lg-stops--edit" data-testid="draft-stops">
          {route.orderIds.map((id, i) => {
            const o = state.orders.find((x) => x.id === id)!;
            return (
              <li
                key={id}
                className={`lg-stop${drag === i ? ' is-dragging' : ''}`}
                draggable
                data-code={o.code}
                onDragStart={(e) => {
                  setDrag(i);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(i));
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const from = Number(e.dataTransfer.getData('text/plain'));
                  if (!Number.isNaN(from)) move(from, i);
                  setDrag(null);
                }}
                onDragEnd={() => setDrag(null)}
              >
                <span className="lg-drag" aria-hidden="true">
                  ⋮⋮
                </span>
                <span className="lg-stop-n" aria-hidden="true">
                  {i + 1}
                </span>
                <div className="lg-stop-body">
                  <strong>
                    {o.code} · {o.address.city}/{o.address.uf}
                  </strong>
                  <span className="lg-muted lg-block">{formatAddress(o.address)}</span>
                  {o.address.demo && <span className="lg-tag">endereço demonstrativo</span>}
                  <label className="lg-inline">
                    Janela informada{' '}
                    <input
                      value={o.window}
                      maxLength={40}
                      placeholder="ex.: 08h–11h"
                      onChange={(e) => dispatch({ type: 'route/window', orderId: id, window: e.target.value })}
                      aria-label={`Janela de entrega de ${o.code}`}
                    />
                  </label>
                </div>
                <div className="lg-move">
                  <button type="button" className="lg-icon-btn" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Subir ${o.code}`}>
                    ↑
                  </button>
                  <button type="button" className="lg-icon-btn" onClick={() => move(i, i + 1)} disabled={i === route.orderIds.length - 1} aria-label={`Descer ${o.code}`}>
                    ↓
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
        <p className="sr-only" aria-live="polite">
          {live}
        </p>
        <div className="lg-review" data-testid="route-review">
          <strong>Revisão:</strong> {route.orderIds.map((id) => state.orders.find((o) => o.id === id)?.code).join(' → ')}
        </div>
        <label className="lg-check">
          <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} /> Revisei a ordem, o motorista, o veículo e as janelas
        </label>
        <div className="lg-actions">
          <button type="button" className="lg-btn lg-btn--ghost" onClick={() => dispatch({ type: 'route/discard', at: nowIso() })}>
            Descartar rascunho
          </button>
          <button type="button" className="lg-btn lg-btn--primary" disabled={!reviewed} onClick={() => dispatch({ type: 'route/confirm', at: nowIso() })}>
            Confirmar roteiro
          </button>
        </div>
      </section>
      <SchematicMap route={route} orders={state.orders} />
    </div>
  );
}

/** Mapa esquemático: posições aproximadas das cidades, linhas retas na ordem escolhida. Não é rota real. */
function SchematicMap({ route, orders }: { route: Route; orders: Order[] }) {
  const pts = route.orderIds.map((id) => {
    const o = orders.find((x) => x.id === id)!;
    const c = CITY_POINTS[o.address.city];
    return { o, c };
  });
  const known = pts.filter((p) => p.c);
  const lats = Object.values(CITY_POINTS).map((c) => c.lat);
  const lngs = Object.values(CITY_POINTS).map((c) => c.lng);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats) - 0.25, Math.max(...lats) + 0.25, Math.min(...lngs) - 0.3, Math.max(...lngs) + 0.6];
  const W = 360;
  const H = 240;
  const seen: Record<string, number> = {};
  const xy0 = (c: { lat: number; lng: number }) => [((c.lng - minLng) / (maxLng - minLng)) * W, ((maxLat - c.lat) / (maxLat - minLat)) * H];
  // paradas na mesma cidade ficam lado a lado (posição esquemática)
  const placed = new Map(known.map((p) => {
    const k = p.o.address.city;
    const n = (seen[k] = (seen[k] ?? -1) + 1);
    const [x, y] = xy0(p.c);
    return [p.o.id, [x + n * 30, y]] as const;
  }));
  const xy = (id: string) => placed.get(id)!;
  return (
    <aside className="lg-card lg-map" aria-labelledby="lg-map-title">
      <h3 id="lg-map-title">Mapa esquemático</h3>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Mapa ilustrativo das paradas na ordem: ${pts.map((p) => p.o.address.city).join(', ')}`}>
        <rect width={W} height={H} rx="14" className="lg-map-bg" />
        <polyline points={known.map((p) => xy(p.o.id).join(',')).join(' ')} className="lg-map-line" />
        {known.map((p) => {
          const [x, y] = xy(p.o.id);
          const first = known.findIndex((q) => q.o.address.city === p.o.address.city) === known.indexOf(p);
          const n = route.orderIds.indexOf(p.o.id) + 1;
          return (
            <g key={p.o.id} transform={`translate(${x},${y})`}>
              <circle r="13" className="lg-map-dot" />
              <text textAnchor="middle" dy="4.5" className="lg-map-n">
                {n}
              </text>
              {first && (
                <text textAnchor="middle" dy="30" className="lg-map-label">
                  {p.o.address.city}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <p className="lg-caption">Ilustrativo: posições aproximadas das cidades e linhas retas na ordem escolhida. Sem otimização de trânsito, distância ou horário.</p>
      {pts.some((p) => !p.c) && <p className="lg-caption">Cidades fora do mapa esquemático: {pts.filter((p) => !p.c).map((p) => p.o.address.city).join(', ')}.</p>}
    </aside>
  );
}
