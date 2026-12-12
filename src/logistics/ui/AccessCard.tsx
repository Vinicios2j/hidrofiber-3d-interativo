import { useEffect, useState } from 'react';
import { api, type AccessInfo } from '../api.ts';
import { Field } from './common.tsx';

/** Acesso do celular do motorista pela rede local: IP real, QR da URL /motorista e código de uso único. */
export function AccessCard() {
  const [info, setInfo] = useState<AccessInfo | null>(null);
  const [err, setErr] = useState('');
  const [driver, setDriver] = useState('carlos');
  const [pair, setPair] = useState<{ user: string; expiresAt: string; url: string; qr: string } | null>(null);
  useEffect(() => {
    api.access().then(setInfo, (e: Error) => setErr(e.message));
  }, []);
  const local = typeof location !== 'undefined' && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);
  return (
    <section className="lg-card lg-access" data-testid="access-card" aria-labelledby="lg-access-title">
      <h3 id="lg-access-title">Abrir no celular do motorista</h3>
      {err && (
        <p className="lg-error" role="alert">
          {err}
        </p>
      )}
      {info && (
        <>
          {info.driverUrls.length ? (
            <div className="lg-qr">
              {info.qr && <img src={info.qr} alt="QR Code com o endereço da tela do motorista na rede local" width={180} height={180} data-testid="access-qr" />}
              <div>
                <p>
                  Na mesma rede Wi-Fi, abra no celular: <strong data-testid="access-url">{info.driverUrls[0]}</strong>
                </p>
                {info.driverUrls.length > 1 && <p className="lg-muted">Outros IPs desta máquina: {info.driverUrls.slice(1).join(' · ')}</p>}
                {local && <p className="lg-hint">O site precisa estar rodando com <code>npm run lan</code> para o celular alcançar. O servidor de dados continua só neste computador.</p>}
                <p className="lg-hint">Este QR só leva à página (não é o QR do WhatsApp). O motorista entra com usuário e senha ou com o código de acesso abaixo.</p>
              </div>
            </div>
          ) : (
            <p className="lg-muted">Nenhum IP de rede local encontrado nesta máquina. Conecte o computador ao Wi-Fi.</p>
          )}
          <div className="lg-row lg-row--test">
            <Field id="acc-driver" label="Código de acesso de uso único (10 min) para">
              <select id="acc-driver" value={driver} onChange={(e) => setDriver(e.target.value)}>
                {info.drivers.map((d) => (
                  <option key={d.username} value={d.username}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
            <button
              type="button"
              className="lg-btn lg-btn--outline"
              onClick={() => {
                setErr('');
                api.pairing(driver).then(setPair, (e: Error) => setErr(e.message));
              }}
            >
              Gerar QR de acesso
            </button>
          </div>
          {pair && (
            <div className="lg-qr" data-testid="pairing">
              <img src={pair.qr} alt={`QR Code de acesso de uso único para ${pair.user}`} width={180} height={180} />
              <p>
                Acesso de <strong>{pair.user}</strong>, vale uma vez até {new Date(pair.expiresAt).toLocaleTimeString('pt-BR')}. Leia com a câmera do celular do motorista.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
