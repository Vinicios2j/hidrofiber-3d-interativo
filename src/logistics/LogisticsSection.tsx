import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import './logistics.css';
import { LogisticsProvider, useLogistics } from './LogisticsContext.tsx';
import { STATIC } from './api.ts';
import { AccessCard } from './ui/AccessCard.tsx';
import { Modal } from './ui/common.tsx';
import { LoginCard } from './ui/LoginCard.tsx';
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
const ROLE_TABS: Record<string, TabId[]> = {
  admin: ['vendas', 'expedicao', 'motorista', 'acompanhamento', 'whatsapp'],
  expedicao: ['vendas', 'expedicao', 'acompanhamento'],
  motorista: ['motorista'],
};
const ROLE_LABEL: Record<string, string> = { admin: 'administrador', expedicao: 'expedição', motorista: 'motorista' };

const FLOW = ['Cliente compra', 'Vendedor assume e confirma', 'Expedição organiza', 'Motorista navega', 'Recebedor assina', 'Empresa acompanha'];

export default function LogisticsSection() {
  return (
    <LogisticsProvider>
      <Inner />
    </LogisticsProvider>
  );
}

function Inner() {
  const { dispatch, state, mode, auth, logout, error, clearError } = useLogistics();
  const role = auth.session?.user.role;
  const tabs = mode === 'servidor' && role ? TABS.filter((t) => ROLE_TABS[role].includes(t.id)) : TABS;
  const [tabState, setTab] = useState<TabId>('vendas');
  const tab = tabs.some((t) => t.id === tabState) ? tabState : tabs[0].id;
  const [loginOpen, setLoginOpen] = useState(false);
  useEffect(() => {
    if (mode === 'servidor') setLoginOpen(false);
  }, [mode]);
  const canReset = mode === 'local' || role === 'admin';
  const [resetOpen, setResetOpen] = useState(false);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const go = (t: TabId) => {
    setTab(t);
    refs.current[t]?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((t) => t.id === tab);
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
    if (n === null) return;
    e.preventDefault();
    go(tabs[(n + tabs.length) % tabs.length].id);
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

        <div className={`lg-session lg-session--${mode}`} data-testid="session-bar" role="status">
          {mode === 'servidor' && auth.session ? (
            <>
              <span>
                <strong>Conectado ao servidor local</strong> como {auth.session.user.name} ({ROLE_LABEL[auth.session.user.role]}) · dados compartilhados entre computador e celular
                {auth.live === 'reconectando' && <em className="lg-text-warn"> · reconectando ao canal em tempo real…</em>}
              </span>
              <button type="button" className="lg-btn lg-btn--ghost lg-btn--sm" onClick={() => void logout()}>
                Sair
              </button>
            </>
          ) : (
            <>
              <span>
                {STATIC ? (
                  <>
                    <strong>Versão online de demonstração</strong>: dados fictícios só neste navegador; nada é enviado. Login, servidor e WhatsApp rodam no sistema local.
                  </>
                ) : (
                  <>
                    <strong>Demonstração local</strong> (sem login): dados fictícios só neste navegador; nada é enviado.
                  </>
                )}
              </span>
              {!STATIC && auth.phase !== 'verificando' && (
                <button type="button" className="lg-btn lg-btn--outline lg-btn--sm" onClick={() => setLoginOpen((o) => !o)} aria-expanded={loginOpen} data-testid="open-login">
                  Entrar no sistema
                </button>
              )}
            </>
          )}
        </div>
        {loginOpen && mode === 'local' && <LoginCard />}
        {error && (
          <div className="lg-banner" role="alert" data-testid="lg-error">
            <span>{error}</span>
            <button type="button" className="lg-btn lg-btn--ghost lg-btn--sm" onClick={clearError}>
              Fechar
            </button>
          </div>
        )}

        <div className="lg-tabs-bar">
          <div className="lg-tabs" role="tablist" aria-label="Módulos da demonstração" onKeyDown={onKey}>
            {tabs.map((t) => (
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
          {canReset && (
            <button type="button" className="lg-btn lg-btn--ghost lg-btn--sm" onClick={() => setResetOpen(true)}>
              Restaurar dados de demonstração
            </button>
          )}
        </div>

        <div className="lg-panel" role="tabpanel" id={`lg-panel-${tab}`} aria-labelledby={`lg-tab-${tab}`} tabIndex={0}>
          {tab === 'vendas' && <SalesTab />}
          {tab === 'expedicao' && <DispatchTab onGoDriver={() => go('motorista')} />}
          {tab === 'motorista' && (
            <>
              {mode === 'servidor' && role === 'admin' && <AccessCard />}
              <DriverTab onGoDispatch={role === 'motorista' ? undefined : () => go('expedicao')} />
            </>
          )}
          {tab === 'acompanhamento' && <TrackingTab />}
          {tab === 'whatsapp' && <WhatsAppTab />}
        </div>

        <p className="lg-foot-note">
          {mode === 'servidor'
            ? 'Protótipo local: dados no servidor desta máquina (SQLite), CPF guardado só como hash e versão mascarada, assinatura cifrada e apagada após o prazo de retenção, acesso por perfil. Antes de produção ainda faltam hospedagem segura (HTTPS), auditoria externa, política de retenção aprovada e adequação formal à LGPD.'
            : 'Protótipo de demonstração. Sem login os dados ficam só neste navegador (armazenamento local sem CPF completo nem assinatura) e não são uma solução segura de produção, que exige o servidor com autenticação, controle de acesso por perfil, auditoria, armazenamento protegido, política de retenção e adequação à LGPD.'}{' '}
          Sem pagamentos, ERP ou NF-e.
        </p>
      </div>

      <Modal open={resetOpen} onClose={() => setResetOpen(false)} title="Restaurar dados de demonstração?" testId="reset-dialog">
        <p>
          {mode === 'servidor'
            ? 'Os pedidos fictícios, roteiros, comprovantes e eventos deles voltam ao estado inicial no servidor. Pedidos de teste real e o histórico de mensagens são mantidos.'
            : 'Pedidos, roteiro, comprovantes e histórico desta demonstração voltam ao estado inicial. Configurações do backend WhatsApp não mudam.'}
        </p>
        <div className="lg-actions">
          <button type="button" className="lg-btn lg-btn--ghost" onClick={() => setResetOpen(false)}>
            Cancelar
          </button>
          <button
            type="button"
            className="lg-btn lg-btn--warn"
            onClick={() => {
              void dispatch({ type: 'demo/reset' });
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
