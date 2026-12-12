import { useState } from 'react';
import { useLogistics } from '../LogisticsContext.tsx';
import { Field } from './common.tsx';

/** Login no servidor local. Sem segredos no frontend: a sessão fica num cookie HttpOnly. */
export function LoginCard({ title = 'Entrar no sistema', driver = false }: { title?: string; driver?: boolean }) {
  const { login, loginLocal, auth } = useLogistics();
  const [u, setU] = useState(driver ? 'carlos' : 'admin');
  const [p, setP] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    setErr('');
    const e = await fn();
    setBusy(false);
    if (e) setErr(e);
    else setP('');
  };
  if (!auth.backendOnline) {
    return (
      <section className="lg-card" data-testid="login-offline">
        <h3>{title}</h3>
        <p className="lg-pill lg-pill--off">Servidor local desligado</p>
        <p className="lg-muted">No computador do sistema, rode <code>npm run backend</code> e recarregue a página.</p>
      </section>
    );
  }
  return (
    <form
      className="lg-card lg-login"
      data-testid="login-card"
      onSubmit={(e) => {
        e.preventDefault();
        void act(() => login(u, p));
      }}
    >
      <h3>{title}</h3>
      {auth.localAvailable && !driver && (
        <>
          <button type="button" className="lg-btn lg-btn--primary lg-btn--block" disabled={busy} onClick={() => void act(loginLocal)} data-testid="login-local">
            Entrar como administrador neste computador
          </button>
          <p className="lg-muted">Disponível só no computador que roda o sistema (não vale pela rede). Ou entre com usuário e senha:</p>
        </>
      )}
      <div className="lg-row">
        <Field id="lg-user" label="Usuário">
          <input id="lg-user" autoComplete="username" autoCapitalize="none" value={u} onChange={(e) => setU(e.target.value)} />
        </Field>
        <Field id="lg-pass" label="Senha">
          <input id="lg-pass" type="password" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} />
        </Field>
      </div>
      {err && (
        <p className="lg-error" role="alert" data-testid="login-error">
          {err}
        </p>
      )}
      <button type="submit" className="lg-btn lg-btn--outline lg-btn--block" disabled={busy || !u || !p}>
        Entrar
      </button>
      <p className="lg-hint">Senhas temporárias da demonstração: arquivo <code>server/.data/credenciais-demo.txt</code> no computador do sistema.</p>
    </form>
  );
}
