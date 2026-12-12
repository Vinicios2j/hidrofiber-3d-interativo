import { useRef, useState } from 'react';
import { nowIso, uid, useLogistics } from '../LogisticsContext.tsx';
import { checkReceipt, type ReceiptCheck, type ReceiptInput } from '../store.ts';
import type { Order, Receipt, Route } from '../types.ts';
import { formatCpf, maskCpf, onlyDigits } from '../validation.ts';
import { Field, Modal } from './common.tsx';
import { SignaturePad, type SignaturePadHandle } from './SignaturePad.tsx';

export function ReceiptDialog({ order, route, onClose, onDone }: { order: Order; route: Route; onClose: () => void; onDone: (r: Receipt) => void }) {
  const { state, dispatch, notify } = useLogistics();
  const pad = useRef<SignaturePadHandle>(null);
  const [f, setF] = useState<ReceiptInput>({ receiverName: '', cpf: '', relation: 'titular', authorizedBy: '', authorizationMeans: '', notes: '', hasSignature: false, reviewAcknowledged: false });
  const [check, setCheck] = useState<ReceiptCheck | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const set = <K extends keyof ReceiptInput>(k: K, v: ReceiptInput[K]) => {
    const resetsAck = k === 'receiverName' || k === 'cpf' || k === 'relation';
    const next = { ...f, [k]: v, ...(resetsAck ? { reviewAcknowledged: false } : {}) };
    setF(next);
    if (attempted) setCheck(checkReceipt(next, order, state.cpfs[order.id]));
  };
  const stop = route.stops[order.id];

  const submit = () => {
    setAttempted(true);
    const input = { ...f, hasSignature: !(pad.current?.isEmpty() ?? true) };
    const c = checkReceipt(input, order, state.cpfs[order.id]);
    setCheck(c);
    if (Object.keys(c.errors).length || !confirmed) return;
    const sig = pad.current?.toPng();
    if (!sig) return;
    const receipt: Receipt = {
      id: uid(),
      orderId: order.id,
      orderCode: order.code,
      product: order.product,
      quantity: order.quantity,
      driver: route.driver,
      vehicle: route.vehicle,
      receiverName: f.receiverName.trim().replace(/\s+/g, ' '),
      receiverCpfMasked: maskCpf(f.cpf),
      relation: f.relation,
      authorization: f.relation === 'terceiro' ? { authorizedBy: f.authorizedBy.trim(), means: f.authorizationMeans.trim() } : undefined,
      reviewNotes: c.divergences,
      notes: f.notes.trim().slice(0, 500),
      at: nowIso(),
      location: stop?.location ?? null,
      status: 'entregue',
    };
    dispatch({ type: 'stop/complete', receipt, signature: sig, cpfFull: onlyDigits(f.cpf) });
    void notify('entrega_concluida', order.id);
    onDone(receipt);
  };

  const e = attempted ? (check?.errors ?? {}) : {};
  return (
    <Modal open onClose={onClose} title={`Comprovante de entrega — ${order.code}`} wide testId="receipt-dialog">
      <p className="lg-warn" role="note">
        Comprovante demonstrativo: não confirma titularidade nem autenticidade de documentos e não tem validade jurídica automática. Não fotografe documentos.
      </p>
      <dl className="lg-dl lg-dl--inline">
        <dt>Pedido</dt>
        <dd>
          {order.code} · {order.product} × {order.quantity}
        </dd>
        <dt>Titular no cadastro</dt>
        <dd>
          {order.customer.name} · CPF {order.customer.cpfMasked}
        </dd>
        <dt>Chegada</dt>
        <dd>{stop?.arrivedAt ? new Date(stop.arrivedAt).toLocaleTimeString('pt-BR') : 'não registrada'}</dd>
      </dl>
      <fieldset className="lg-fieldset">
        <legend>Quem está recebendo?</legend>
        <div className="lg-seg" role="radiogroup" aria-label="Relação do recebedor com o pedido">
          {(['titular', 'terceiro'] as const).map((r) => (
            <label key={r} className={`lg-seg-opt${f.relation === r ? ' is-on' : ''}`}>
              <input type="radio" name="relation" value={r} checked={f.relation === r} onChange={() => set('relation', r)} />
              {r === 'titular' ? 'Titular do pedido' : 'Terceiro autorizado'}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="lg-row">
        <Field id="rc-name" label="Nome completo do recebedor" error={e.receiverName}>
          <input id="rc-name" value={f.receiverName} autoComplete="off" aria-invalid={!!e.receiverName} onChange={(ev) => set('receiverName', ev.target.value)} />
        </Field>
        <Field id="rc-cpf" label={f.relation === 'titular' ? 'CPF do recebedor' : 'CPF do próprio recebedor'} error={e.cpf}>
          <input id="rc-cpf" value={f.cpf} inputMode="numeric" maxLength={14} autoComplete="off" aria-invalid={!!e.cpf} onChange={(ev) => set('cpf', formatCpf(ev.target.value))} />
        </Field>
      </div>
      {f.relation === 'terceiro' && (
        <div className="lg-row">
          <Field id="rc-auth-by" label="Quem autorizou" error={e.authorizedBy} hint="Ex.: o titular do pedido">
            <input id="rc-auth-by" value={f.authorizedBy} autoComplete="off" onChange={(ev) => set('authorizedBy', ev.target.value)} />
          </Field>
          <Field id="rc-auth-means" label="Como autorizou" error={e.authorizationMeans} hint="Ex.: mensagem ao vendedor, ligação">
            <input id="rc-auth-means" value={f.authorizationMeans} autoComplete="off" onChange={(ev) => set('authorizationMeans', ev.target.value)} />
          </Field>
        </div>
      )}
      <div className={`lg-field${e.signature ? ' has-error' : ''}`}>
        <span className="lg-label" id="rc-sig-label">
          Assinatura do recebedor
        </span>
        <SignaturePad ref={pad} label="Área de assinatura" onChange={(ink) => set('hasSignature', ink)} />
        {e.signature && (
          <small className="lg-error" role="alert">
            {e.signature}
          </small>
        )}
      </div>
      <Field id="rc-notes" label="Observações (opcional)">
        <textarea id="rc-notes" rows={2} maxLength={500} value={f.notes} onChange={(ev) => set('notes', ev.target.value)} />
      </Field>
      {attempted && check && check.divergences.length > 0 && f.relation === 'titular' && (
        <div className="lg-review lg-review--warn" data-testid="receipt-divergence">
          <strong>Divergências com o cadastro do pedido — revise:</strong>
          <ul>
            {check.divergences.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <p className="lg-muted">Divergência não significa fraude: pode ser erro de digitação ou outra pessoa recebendo. Se for terceiro, troque para “Terceiro autorizado”.</p>
          <label className="lg-check">
            <input type="checkbox" checked={f.reviewAcknowledged} onChange={(ev) => set('reviewAcknowledged', ev.target.checked)} /> Revisei as divergências com o recebedor e quero registrar assim mesmo
          </label>
          {e.review && (
            <small className="lg-error" role="alert">
              {e.review}
            </small>
          )}
        </div>
      )}
      <label className="lg-check">
        <input type="checkbox" checked={confirmed} onChange={(ev) => setConfirmed(ev.target.checked)} /> Confirmo que o recebedor conferiu o produto e assinou
      </label>
      {attempted && !confirmed && (
        <small className="lg-error" role="alert">
          Marque a confirmação para concluir.
        </small>
      )}
      <div className="lg-actions">
        <button type="button" className="lg-btn lg-btn--ghost" onClick={onClose}>
          Voltar
        </button>
        <button type="button" className="lg-btn lg-btn--primary lg-btn--lg" onClick={submit}>
          Concluir entrega
        </button>
      </div>
    </Modal>
  );
}
