/**
 * /motorista — tela independente para o celular do motorista (sem o 3D).
 * Login simples (usuário e senha ou código de acesso de uso único lido por QR), só as rotas atribuídas,
 * dados compartilhados em tempo real com o computador.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import '../logistics/logistics.css';
import { STATIC } from '../logistics/api.ts';
import { LogisticsProvider, useLogistics } from '../logistics/LogisticsContext.tsx';
import { DriverTab } from '../logistics/ui/DriverTab.tsx';
import { LoginCard } from '../logistics/ui/LoginCard.tsx';
import './driver.css';

export function DriverApp() {
  return (
    <LogisticsProvider app="motorista">
      <Shell />
    </LogisticsProvider>
  );
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function Shell() {
  const { auth, mode, snapshot, state, selectRoute, logout, loginWithCode, error, clearError } = useLogistics();
  const [codeMsg, setCodeMsg] = useState('');
  const tried = useRef(false);

  // código de acesso vindo do QR (fragmento #acesso=…): usado uma vez e apagado da barra de endereço
  useEffect(() => {
    if (tried.current || auth.phase === 'verificando') return;
    const m = /acesso=([\w-]+)/.exec(location.hash);
    if (!m) return;
    tried.current = true;
    history.replaceState(null, '', location.pathname);
    if (auth.phase === 'autenticado') return;
    setCodeMsg('Entrando com o código de acesso…');
    void loginWithCode(m[1]).then((e) => setCodeMsg(e ?? ''));
  }, [auth.phase, loginWithCode]);

  const routes = useMemo(() => snapshot?.routes ?? [], [snapshot]);
  const user = auth.session?.user;
  // escolhe sozinho quando há uma única rota ativa
  useEffect(() => {
    if (mode === 'servidor' && !state.route && routes.length === 1) selectRoute(routes[0].id);
  }, [mode, state.route, routes, selectRoute]);

  return (
    <div className="lg-root dv-root">
      <header className="dv-top">
        <div>
          <strong>Hidro Fiber · Motorista</strong>
          <span className="dv-tag">demonstração independente CAVAX</span>
        </div>
        {user && (
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--sm dv-out" onClick={() => void logout()}>
            Sair
          </button>
        )}
      </header>
      <main className="dv-main">
        {error && (
          <div className="lg-banner" role="alert" data-testid="lg-error">
            <span>{error}</span>
            <button type="button" className="lg-btn lg-btn--ghost lg-btn--sm" onClick={clearError}>
              Fechar
            </button>
          </div>
        )}
        {auth.phase === 'verificando' && <p className="lg-muted">Carregando…</p>}
        {STATIC && auth.phase === 'anonimo' && (
          <>
            <p className="lg-hint" data-testid="static-note">
              Versão online de demonstração: usa os dados fictícios deste navegador. Monte e confirme o roteiro na{' '}
              <a href="../#logistica">Expedição do site</a> (no mesmo aparelho) e volte aqui. No sistema local esta tela tem login e sincroniza com o computador em tempo real.
            </p>
            <DriverTab />
          </>
        )}
        {!STATIC && auth.phase === 'anonimo' && (
          <>
            {codeMsg && (
              <p className={codeMsg.startsWith('Entrando') ? 'lg-muted' : 'lg-error'} role="status">
                {codeMsg}
              </p>
            )}
            <LoginCard title="Entrar — motorista" driver />
          </>
        )}
        {mode === 'servidor' && user && (
          <>
            <p className="dv-hello" data-testid="driver-user">
              Olá, <strong>{user.name}</strong>
              {auth.live === 'reconectando' && <em className="lg-text-warn"> · reconectando…</em>}
            </p>
            {user.role !== 'motorista' && <p className="lg-hint">Você entrou como {user.role}; esta tela mostra as rotas de todos os motoristas.</p>}
            {!state.route ? (
              <section className="lg-card" data-testid="route-picker">
                <h2 className="dv-h">Escolha a rota</h2>
                {routes.length === 0 ? (
                  <p className="lg-muted">Nenhuma rota atribuída a você. A expedição confirma o roteiro no computador.</p>
                ) : (
                  <ul className="dv-routes">
                    {routes.map((r) => (
                      <li key={r.id}>
                        <button type="button" className="lg-btn lg-btn--outline lg-btn--xl lg-btn--block" onClick={() => selectRoute(r.id)}>
                          {r.date === today() ? 'Hoje' : r.date.split('-').reverse().join('/')} · {r.orderIds.length} parada(s) · {r.status === 'confirmada' ? 'pronta para sair' : r.status === 'em_andamento' ? 'em rota' : 'concluída'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ) : (
              <>
                {routes.length > 1 && (
                  <button type="button" className="lg-btn lg-btn--ghost lg-btn--sm" onClick={() => selectRoute(null)}>
                    ← Trocar de rota
                  </button>
                )}
                <DriverTab />
              </>
            )}
          </>
        )}
        <p className="lg-foot-note">Dados fictícios de demonstração. Nenhuma entrega é concluída por GPS. Ligações, WhatsApp e navegação reais só em pedidos de teste autorizados.</p>
      </main>
    </div>
  );
}
