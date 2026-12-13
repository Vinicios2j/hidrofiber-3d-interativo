import { useEffect, useState } from 'react';
import { api, REAL_MODE_CONFIRMATION, STATIC, type WaSettings, type WaState } from '../api.ts';
import { useLogistics } from '../LogisticsContext.tsx';
import { NOTIFICATION_LABELS, NOTIFICATION_TYPES, TEMPLATE_VARS, type NotificationType } from '../notifications.ts';
import { formatPhone, normalizePhoneE164 } from '../validation.ts';
import { Empty, Field, fmtDT, Modal } from './common.tsx';
import { LoginCard } from './LoginCard.tsx';

const CONN_LABEL: Record<WaState, string> = {
  desconectado: 'Desconectado',
  iniciando: 'Iniciando…',
  aguardando_qr: 'Aguardando leitura do QR Code',
  autenticando: 'Autenticando…',
  conectado: 'Conectado',
  reconectando: 'Reconectando…',
  falha: 'Falha na conexão',
};
export const MSG_LABEL: Record<string, string> = {
  na_fila: 'Na fila',
  enviando: 'Enviando',
  aceito: 'Aceita pelo WhatsApp',
  entregue: 'Entregue no aparelho',
  lido: 'Lida',
  simulado: 'Simulada',
  falhou: 'Falhou',
  bloqueado: 'Bloqueada',
  incerto: 'Envio incerto',
  enviado: 'Enviada',
};

export function WhatsAppTab() {
  const { wa: w, waAct, reloadWa, auth } = useLogistics();
  const [busy, setBusy] = useState(false);

  if (auth.phase !== 'autenticado') {
    return (
      <div className="lg-grid">
        <section className="lg-card" data-testid="wa-locked">
          <h3>Integração WhatsApp — área do administrador</h3>
          <p>
            A conexão com o WhatsApp, o QR Code e os envios ficam no servidor local e exigem login de <strong>administrador</strong>. Sem login, esta demonstração só registra notificações <strong>simuladas</strong>.
          </p>
          {!auth.backendOnline && (
            <div data-testid="wa-offline">
              {STATIC ? (
                <>
                  <p className="lg-pill lg-pill--off">Versão online sem servidor</p>
                  <p className="lg-muted">Nesta versão publicada as notificações aparecem como simuladas no Acompanhamento. A conexão real (QR Code, fila, confirmação de entrega e leitura) funciona no sistema local:</p>
                </>
              ) : (
                <>
                  <p className="lg-pill lg-pill--off">Servidor local desligado</p>
                  <p className="lg-muted">Para ligar, rode no terminal do projeto:</p>
                </>
              )}
              <pre className="lg-code">npm run backend</pre>
            </div>
          )}
        </section>
        {auth.backendOnline ? <LoginCard /> : <WaRisks />}
      </div>
    );
  }
  if (auth.session?.user.role !== 'admin') {
    return (
      <section className="lg-card" data-testid="wa-forbidden">
        <h3>Integração WhatsApp</h3>
        <p>Somente o administrador acessa a conexão, o QR Code e os envios.</p>
      </section>
    );
  }

  const s = w.status;
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    await waAct(fn);
    setBusy(false);
  };

  return (
    <div className="lg-wa" data-testid="wa-panel">
      <div className="lg-grid">
        <section className="lg-card" aria-labelledby="wa-conn-title">
          <div className="lg-card-head">
            <h3 id="wa-conn-title">Conexão</h3>
            <span className={`lg-pill lg-pill--${s?.state === 'conectado' ? 'on' : s?.state === 'falha' ? 'err' : 'off'}`} data-testid="wa-state" aria-live="polite">
              {s ? CONN_LABEL[s.state] : '…'}
            </span>
          </div>
          <p className="lg-muted">
            Modo:{' '}
            <strong data-testid="wa-mode" className={s?.mode === 'real' ? 'lg-text-warn' : ''}>
              {s?.mode === 'real' ? 'REAL — mensagens são enviadas' : 'Demonstração — nada é enviado'}
            </strong>{' '}
            · driver {s?.driver}
          </p>
          {s?.state === 'conectado' && s.account && (
            <p data-testid="wa-account">
              Conta conectada: <strong>{s.account.name || 'sem nome'}</strong> · {formatPhone(s.account.number)}
            </p>
          )}
          {s?.state === 'aguardando_qr' && s.qr && (
            <div className="lg-qr">
              <img src={s.qr} alt="QR Code para conectar o WhatsApp" width={240} height={240} data-testid="wa-qr" />
              <ol>
                <li>Abra o WhatsApp no celular.</li>
                <li>
                  Toque em <strong>Mais opções</strong> (Android) ou <strong>Configurações</strong> (iPhone) → <strong>Dispositivos conectados</strong>.
                </li>
                <li>
                  Toque em <strong>Conectar um dispositivo</strong> e aponte a câmera para este QR Code.
                </li>
                <li>O QR Code é atualizado sozinho a cada poucos segundos{s.qrUpdatedAt ? ` (último: ${new Date(s.qrUpdatedAt).toLocaleTimeString('pt-BR')})` : ''}.</li>
              </ol>
            </div>
          )}
          {s?.state === 'reconectando' && <p className="lg-muted">Tentativa {s.reconnectAttempts} · próxima às {s.nextRetryAt ? new Date(s.nextRetryAt).toLocaleTimeString('pt-BR') : '—'}</p>}
          {s?.lastError && (
            <p className="lg-error" role="alert">
              {s.lastError}
            </p>
          )}
          {w.error && (
            <p className="lg-error" role="alert" data-testid="wa-error">
              {w.error}
            </p>
          )}
          <div className="lg-actions lg-actions--start">
            {(!s || s.state === 'desconectado' || s.state === 'falha') && (
              <button type="button" className="lg-btn lg-btn--primary" disabled={busy} onClick={() => void run(api.wa.connect)}>
                Conectar WhatsApp
              </button>
            )}
            {s && s.state !== 'desconectado' && (
              <button type="button" className="lg-btn lg-btn--outline" disabled={busy} onClick={() => void run(() => api.wa.disconnect(false))}>
                Desconectar (manter sessão)
              </button>
            )}
            {s && s.state !== 'iniciando' && (
              <button type="button" className="lg-btn lg-btn--warn" disabled={busy} onClick={() => void run(() => api.wa.disconnect(true))}>
                Desconectar e apagar sessão
              </button>
            )}
            <button type="button" className="lg-btn lg-btn--ghost" onClick={() => void reloadWa()}>
              Atualizar
            </button>
          </div>
        </section>
        <ModeCard settings={w.settings} mode={s?.mode ?? 'demo'} connected={s?.state === 'conectado'} />
      </div>
      {w.settings && <SettingsCard settings={w.settings} />}
      <HistoryCard />
    </div>
  );
}

function ModeCard({ settings, mode, connected }: { settings: WaSettings | null; mode: 'demo' | 'real'; connected: boolean }) {
  const { waAct } = useLogistics();
  const [consent, setConsent] = useState(false);
  const [open, setOpen] = useState(false);
  const [phrase, setPhrase] = useState('');
  const [risk, setRisk] = useState(false);
  const [err, setErr] = useState('');
  const [list, setList] = useState('');
  const [testTo, setTestTo] = useState('');
  const [testMsg, setTestMsg] = useState('');
  useEffect(() => {
    if (settings) setList(settings.allowlist.map(formatPhone).join('\n'));
  }, [settings]);
  const nums = list
    .split(/[\n,;]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const invalid = nums.filter((n) => !normalizePhoneE164(n));
  return (
    <section className="lg-card" aria-labelledby="wa-mode-title">
      <h3 id="wa-mode-title">Modo e números autorizados</h3>
      <Field id="wa-allow" label="Números autorizados para testes reais (um por linha)" error={invalid.length ? `Inválido(s): ${invalid.join(', ')}` : undefined} hint="Só estes números recebem mensagens no modo real. Use números de pessoas que concordaram.">
        <textarea id="wa-allow" rows={3} value={list} onChange={(e) => setList(e.target.value)} />
      </Field>
      <label className="lg-check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Cada número novo pertence a alguém que autorizou receber mensagens de teste
      </label>
      <div className="lg-actions lg-actions--start">
        <button
          type="button"
          className="lg-btn lg-btn--outline"
          disabled={!!invalid.length}
          onClick={async () => {
            setErr('');
            const r = await waAct(() => api.wa.saveSettings({ allowlist: nums, consent }));
            if (r) setConsent(false);
          }}
        >
          Salvar lista
        </button>
        {mode === 'demo' ? (
          <button type="button" className="lg-btn lg-btn--warn" disabled={!settings?.allowlist.length} onClick={() => setOpen(true)} data-testid="wa-real-open">
            Ativar modo real…
          </button>
        ) : (
          <button type="button" className="lg-btn lg-btn--primary" onClick={() => void waAct(() => api.wa.setMode('demo'))} data-testid="wa-demo">
            Voltar ao modo demonstração
          </button>
        )}
      </div>
      <form
        className="lg-row lg-row--test"
        onSubmit={async (e) => {
          e.preventDefault();
          setTestMsg('');
          const r = await waAct(() => api.wa.test(testTo));
          if (r) setTestMsg(r.duplicate ? 'Teste igual enviado há menos de 1 minuto — ignorado.' : `Mensagem de teste criada (${r.message.mode === 'real' ? 'modo real' : 'simulada'}). Acompanhe o status no histórico.`);
        }}
      >
        <Field id="wa-test" label="Enviar mensagem de teste para">
          <input id="wa-test" inputMode="tel" value={testTo} onChange={(e) => setTestTo(formatPhone(e.target.value))} placeholder="(11) 9xxxx-xxxx" />
        </Field>
        <button type="submit" className="lg-btn lg-btn--outline" disabled={!normalizePhoneE164(testTo)}>
          Enviar teste
        </button>
      </form>
      {testMsg && (
        <p className="lg-muted" role="status" data-testid="wa-test-result">
          {testMsg}
        </p>
      )}
      {err && (
        <p className="lg-error" role="alert">
          {err}
        </p>
      )}
      <details className="lg-guide" data-testid="wa-guide">
        <summary>Teste guiado do envio real</summary>
        <ol>
          <li className={connected ? 'is-on' : ''}>Conecte uma conta de teste pelo QR Code {connected ? '✓' : ''}</li>
          <li className={settings?.allowlist.length ? 'is-on' : ''}>Cadastre o seu número (com consentimento) na lista acima {settings?.allowlist.length ? '✓' : ''}</li>
          <li className={mode === 'real' ? 'is-on' : ''}>Ative o modo real (confirmação explícita) {mode === 'real' ? '✓' : ''}</li>
          <li>Envie a mensagem de teste para o seu número e acompanhe no histórico: aceita → entregue → lida</li>
          <li>Para notificações de pedido, cadastre em Vendas um “pedido de teste real” com esse telefone; pedidos fictícios nunca recebem mensagem real</li>
          <li>Terminou? Volte ao modo demonstração</li>
        </ol>
      </details>
      <Modal open={open} onClose={() => setOpen(false)} title="Ativar envios reais" testId="wa-real-dialog">
        <p className="lg-warn" role="note">
          No modo real, mensagens de verdade saem da conta conectada para os números autorizados. A whatsapp-web.js não é uma API oficial: o WhatsApp pode restringir ou banir a conta. Use um número de teste.
        </p>
        <label className="lg-check">
          <input type="checkbox" checked={risk} onChange={(e) => setRisk(e.target.checked)} /> Entendo os riscos e uso só números que autorizaram o recebimento
        </label>
        <Field id="wa-phrase" label={`Digite exatamente: ${REAL_MODE_CONFIRMATION}`}>
          <input id="wa-phrase" autoComplete="off" value={phrase} onChange={(e) => setPhrase(e.target.value)} />
        </Field>
        {err && (
          <p className="lg-error" role="alert">
            {err}
          </p>
        )}
        <div className="lg-actions">
          <button type="button" className="lg-btn lg-btn--ghost" onClick={() => setOpen(false)}>
            Cancelar
          </button>
          <button
            type="button"
            className="lg-btn lg-btn--warn"
            disabled={!risk || phrase !== REAL_MODE_CONFIRMATION}
            onClick={async () => {
              setErr('');
              const r = await waAct(() => api.wa.setMode('real', phrase, risk));
              if (r) {
                setOpen(false);
                setPhrase('');
                setRisk(false);
              }
            }}
          >
            Ativar modo real
          </button>
        </div>
      </Modal>
    </section>
  );
}

function SettingsCard({ settings }: { settings: WaSettings }) {
  const { waAct } = useLogistics();
  const [draft, setDraft] = useState(settings);
  const [saved, setSaved] = useState('');
  useEffect(() => setDraft(settings), [settings]);
  const setT = (t: NotificationType, v: string) => setDraft((d) => ({ ...d, templates: { ...d.templates, [t]: v } }));
  const setE = (t: NotificationType, v: boolean) => setDraft((d) => ({ ...d, enabled: { ...d.enabled, [t]: v } }));
  return (
    <section className="lg-card" aria-labelledby="wa-tpl-title">
      <h3 id="wa-tpl-title">Notificações automáticas</h3>
      <p className="lg-muted">
        Variáveis: {TEMPLATE_VARS.map((v) => `{${v}}`).join(' ')}. “previsão” é a janela informada na Expedição, não um horário calculado.
      </p>
      <div className="lg-tpls">
        {NOTIFICATION_TYPES.map((t) => (
          <div key={t} className="lg-tpl">
            <label className="lg-check">
              <input type="checkbox" checked={draft.enabled[t]} onChange={(e) => setE(t, e.target.checked)} /> <strong>{NOTIFICATION_LABELS[t]}</strong>
            </label>
            <textarea aria-label={`Texto: ${NOTIFICATION_LABELS[t]}`} rows={2} maxLength={1000} value={draft.templates[t]} onChange={(e) => setT(t, e.target.value)} disabled={!draft.enabled[t]} />
          </div>
        ))}
      </div>
      <div className="lg-actions lg-actions--start">
        <button
          type="button"
          className="lg-btn lg-btn--primary"
          onClick={async () => {
            if (await waAct(() => api.wa.saveSettings({ enabled: draft.enabled, templates: draft.templates }))) setSaved('Configurações salvas no servidor.');
          }}
        >
          Salvar notificações
        </button>
        {saved && (
          <span className="lg-muted" role="status">
            {saved}
          </span>
        )}
      </div>
    </section>
  );
}

function HistoryCard() {
  const { wa: w, waAct } = useLogistics();
  return (
    <section className="lg-card" aria-labelledby="wa-hist-title">
      <h3 id="wa-hist-title">Histórico de envios</h3>
      {w.messages.length === 0 ? (
        <Empty title="Nenhuma mensagem ainda." />
      ) : (
        <div className="lg-table-wrap">
          <table className="lg-table" data-testid="wa-history">
            <thead>
              <tr>
                <th scope="col">Quando</th>
                <th scope="col">Tipo</th>
                <th scope="col">Para</th>
                <th scope="col">Status</th>
                <th scope="col">Ação</th>
              </tr>
            </thead>
            <tbody>
              {w.messages.map((m) => (
                <tr key={m.id}>
                  <td>{fmtDT(m.createdAt)}</td>
                  <td>
                    {m.kind === 'teste' ? 'Teste' : NOTIFICATION_LABELS[m.kind]} {m.orderCode ? `· ${m.orderCode}` : ''}
                    <span className="lg-muted lg-block" title={m.text}>
                      {m.text.length > 90 ? `${m.text.slice(0, 90)}…` : m.text}
                    </span>
                  </td>
                  <td>{m.to}</td>
                  <td>
                    <span className={`lg-nstatus lg-nstatus--${m.status}`}>{MSG_LABEL[m.status] ?? m.status}</span>
                    <span className="lg-muted lg-block">
                      {m.mode === 'real' ? 'real' : 'demo'} · {m.attempts} tentativa(s)
                      {m.readAt ? ` · lida ${fmtDT(m.readAt)}` : m.deliveredAt ? ` · entregue ${fmtDT(m.deliveredAt)}` : ''}
                    </span>
                    {m.error && <span className="lg-error lg-block">{m.error}</span>}
                  </td>
                  <td>
                    {(m.status === 'falhou' || m.status === 'bloqueado') && (
                      <button type="button" className="lg-btn lg-btn--outline lg-btn--sm" onClick={() => void waAct(() => api.wa.resend(m.id))}>
                        Reenviar
                      </button>
                    )}
                    {m.status === 'incerto' && (
                      <span className="lg-stack">
                        <button type="button" className="lg-btn lg-btn--outline lg-btn--sm" onClick={() => void waAct(() => api.wa.confirmDelivered(m.id))}>
                          Chegou (conferi)
                        </button>
                        <button
                          type="button"
                          className="lg-btn lg-btn--warn lg-btn--sm"
                          onClick={() => {
                            if (window.confirm('Conferiu no celular que a mensagem NÃO chegou? Reenviar pode duplicar se ela tiver saído.')) void waAct(() => api.wa.resend(m.id, true));
                          }}
                        >
                          Não chegou — reenviar
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function WaRisks() {
  return (
    <aside className="lg-card lg-note">
      <h3>Antes de usar envios reais</h3>
      <ul>
        <li>O modo demonstração é o padrão: nenhuma mensagem sai até você ativar o modo real com confirmação.</li>
        <li>Só números da lista autorizada recebem mensagens reais; os clientes fictícios ficam bloqueados.</li>
        <li>whatsapp-web.js automatiza o WhatsApp Web; não é API oficial. Há risco de restrição da conta. A arquitetura permite trocar pelo WhatsApp Business Platform (Cloud API) depois.</li>
        <li>Arquivos de sessão, senhas e chaves ficam só no servidor local, fora do site.</li>
        <li>“Aceita” = o WhatsApp recebeu; “Entregue” = chegou no aparelho; “Lida” = confirmação de leitura (pode estar desativada pelo destinatário). “Envio incerto” nunca é repetido sozinho.</li>
      </ul>
    </aside>
  );
}
