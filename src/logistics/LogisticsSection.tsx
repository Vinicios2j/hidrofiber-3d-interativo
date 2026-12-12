import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import './logistics.css';
import { LogisticsProvider, useLogistics } from './LogisticsContext.tsx';
import { Modal } from './ui/common.tsx';
import { DispatchTab } from './ui/DispatchTab.tsx';
import { DriverTab } from './ui/DriverTab.tsx';
import { SalesTab } from './ui/SalesTab.tsx';
import { TrackingTab } from './ui/TrackingTab.tsx';
import { WhatsAppTab } from './ui/WhatsAppTab.tsx';

const TABS = [
  { id: 'vendas', label: 'Vendas' },
  { id: 'expedicao', label: 'Expedição' },
  { id: 'motorista', label: 'Motorista' },
  { id: 'acompanhamento', label: 'Acompanhamento' },
  { id: 'whatsapp', label: 'Integração WhatsApp' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const FLOW = ['Cliente compra', 'Vendedor assume e confirma', 'Expedição organiza', 'Motorista navega', 'Recebedor assina', 'Empresa acompanha'];

export default function LogisticsSection() {
  return (
    <LogisticsProvider>
      <Inner />
    </LogisticsProvider>
  );
}

function Inner() {
  const { dispatch, state } = useLogistics();
  const [tab, setTab] = useState<TabId>('vendas');
  const [resetOpen, setResetOpen] = useState(false);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const go = (t: TabId) => {
    setTab(t);
    refs.current[t]?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null;
    if (n === null) return;
    e.preventDefault();
    go(TABS[(n + TABS.length) % TABS.length].id);
  };
  useEffect(() => {
    if (location.hash === '#logistica') document.getElementById('logistica')?.scrollIntoView();
  }, []);
  const enRoute = state.orders.filter((o) => o.status === 'em_rota').length;

  return (
    <div className="lg-root">
      <div className="lg-container">
        <header className="lg-head">
          <p className="lg-demo-tag">Gestão &amp; Logística · demonstração independente CAVAX · dados fictícios</p>
          <h2 id="logistica-title">Da venda à entrega, tudo conectado.</h2>
          <p className="lg-lead">Hidro Fiber Gestão &amp; Logística: vendas, expedição, motorista e acompanhamento no mesmo fluxo. Experimente cada etapa abaixo.</p>
          <ol className="lg-flow" aria-label="Fluxo da venda à entrega">
            {FLOW.map((f, i) => (
              <li key={f}>
                <span className="lg-flow-n">{i + 1}</span>
                {f}
              </li>
            ))}
          </ol>
        </header>

        <div className="lg-tabs-bar">
          <div className="lg-tabs" role="tablist" aria-label="Módulos da demonstração" onKeyDown={onKey}>
            {TABS.map((t) => (
              <button
                key={t.id}
                ref={(el) => {
                  refs.current[t.id] = el;
                }}
                type="button"
                role="tab"
                id={`lg-tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`lg-panel-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                className="lg-tab"
                onClick={() => setTab(t.id)}
              >
                {t.label}
                {t.id === 'motorista' && enRoute > 0 && <span className="lg-tab-dot" aria-label={`${enRoute} em rota`} />}
              </button>
            ))}
          </div>
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--sm" onClick={() => setResetOpen(true)}>
            Restaurar dados de demonstração
          </button>
        </div>

        <div className="lg-panel" role="tabpanel" id={`lg-panel-${tab}`} aria-labelledby={`lg-tab-${tab}`} tabIndex={0}>
          {tab === 'vendas' && <SalesTab />}
          {tab === 'expedicao' && <DispatchTab onGoDriver={() => go('motorista')} />}
          {tab === 'motorista' && <DriverTab onGoDispatch={() => go('expedicao')} />}
          {tab === 'acompanhamento' && <TrackingTab />}
          {tab === 'whatsapp' && <WhatsAppTab />}
        </div>

        <p className="lg-foot-note">
          Protótipo de demonstração. Os dados ficam só neste navegador (armazenamento local sem CPF completo nem assinatura) e não representam uma solução segura de produção, que exigiria backend, autenticação, controle de
          acesso por perfil, auditoria, armazenamento protegido, política de retenção e adequação à LGPD. Sem pagamentos, ERP ou NF-e.
        </p>
      </div>

      <Modal open={resetOpen} onClose={() => setResetOpen(false)} title="Restaurar dados de demonstração?" testId="reset-dialog">
        <p>Pedidos, roteiro, comprovantes e histórico desta demonstração voltam ao estado inicial. Configurações do backend WhatsApp não mudam.</p>
        <div className="lg-actions">
          <button type="button" className="lg-btn lg-btn--ghost" onClick={() => setResetOpen(false)}>
            Cancelar
          </button>
          <button
            type="button"
            className="lg-btn lg-btn--warn"
            onClick={() => {
              dispatch({ type: 'demo/reset' });
              setResetOpen(false);
              setTab('vendas');
            }}
          >
            Restaurar
          </button>
        </div>
      </Modal>
    </div>
  );
}
