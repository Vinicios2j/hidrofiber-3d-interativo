import { useState, type FormEvent, type InputHTMLAttributes } from 'react';
import { nowIso, uid, useLogistics } from '../LogisticsContext.tsx';
import { PRODUCTS, SELLERS } from '../seed.ts';
import { validateOrder, type OrderField, type OrderInput } from '../store.ts';
import type { Order } from '../types.ts';
import { formatAddress, formatCep, formatCpf, formatPhone, UFS } from '../validation.ts';
import { Empty, Field, fmtDT, Modal, StatusBadge } from './common.tsx';

const EMPTY: OrderInput = { product: '', quantity: 1, seller: '', customerName: '', phone: '', cpf: '', cep: '', street: '', number: '', complement: '', district: '', city: '', uf: 'SP' };

export function SalesTab() {
  const { state, dispatch, notify, mode, auth } = useLogistics();
  const isAdmin = mode === 'servidor' && auth.session?.user.role === 'admin';
  const [ext, setExt] = useState(false);
  const [extConsent, setExtConsent] = useState(false);
  const [form, setForm] = useState<OrderInput>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<OrderField, string>>>({});
  const [review, setReview] = useState(false);
  const [confirming, setConfirming] = useState<Order | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  const set = <K extends OrderField>(k: K, v: OrderInput[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const input = (k: OrderField, label: string, extra: InputHTMLAttributes<HTMLInputElement> = {}, fmt?: (s: string) => string) => (
    <Field id={`lg-${k}`} label={label} error={errors[k]}>
      <input
        id={`lg-${k}`}
        name={k}
        value={String(form[k])}
        aria-invalid={!!errors[k]}
        aria-describedby={errors[k] ? `lg-${k}-err` : undefined}
        onChange={(e) => set(k, (fmt ? fmt(e.target.value) : e.target.value) as never)}
        {...extra}
      />
    </Field>
  );

  const goReview = (e: FormEvent) => {
    e.preventDefault();
    const errs = validateOrder(form);
    setErrors(errs);
    const first = Object.keys(errs)[0];
    if (first) {
      document.getElementById(`lg-${first}`)?.focus();
      return;
    }
    setReview(true);
  };

  const register = async () => {
    const id = uid();
    const ok = await dispatch({ type: 'order/create', input: form, id, at: nowIso(), externalTest: isAdmin && ext, externalConsent: isAdmin && ext && extConsent });
    if (!ok) return;
    setReview(false);
    setForm(EMPTY);
    setExt(false);
    setExtConsent(false);
    setCreated(id);
  };

  const pending = state.orders.filter((o) => o.status === 'aguardando');
  const createdOrder = state.orders.find((o) => o.id === created);

  return (
    <div className="lg-grid lg-grid--sales">
      <section className="lg-card" aria-labelledby="lg-sale-title">
        <h3 id="lg-sale-title">Novo pedido (cliente comprou)</h3>
        <p className="lg-muted">Use apenas dados fictícios. Não há pagamento: a venda é só registrada para a demonstração.</p>
        <form onSubmit={goReview} noValidate className="lg-form" data-testid="sale-form">
          <div className="lg-row">
            <Field id="lg-product" label="Produto" error={errors.product}>
              <select id="lg-product" value={form.product} aria-invalid={!!errors.product} onChange={(e) => set('product', e.target.value)}>
                <option value="">Selecione…</option>
                {PRODUCTS.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </Field>
            {input('quantity', 'Quantidade', { type: 'number', min: 1, max: 20, inputMode: 'numeric', value: String(form.quantity), onChange: (e) => set('quantity', Number(e.target.value)) })}
          </div>
          <Field id="lg-seller" label="Vendedor responsável" error={errors.seller}>
            <select id="lg-seller" value={form.seller} aria-invalid={!!errors.seller} onChange={(e) => set('seller', e.target.value)}>
              <option value="">Selecione…</option>
              {SELLERS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
          <div className="lg-row">
            {input('customerName', 'Cliente (fictício)', { autoComplete: 'off' })}
            {input('phone', 'Telefone com DDD', { inputMode: 'tel', autoComplete: 'off', placeholder: '(11) 9xxxx-xxxx' }, formatPhone)}
          </div>
          <div className="lg-row">
            {input('cpf', 'CPF fictício', { inputMode: 'numeric', autoComplete: 'off', maxLength: 14 }, formatCpf)}
            {input('cep', 'CEP', { inputMode: 'numeric', autoComplete: 'off', maxLength: 9 }, formatCep)}
          </div>
          <div className="lg-row lg-row--street">
            {input('street', 'Rua', { autoComplete: 'off' })}
            {input('number', 'Número', { autoComplete: 'off' })}
          </div>
          <div className="lg-row">
            {input('complement', 'Complemento (opcional)', { autoComplete: 'off' })}
            {input('district', 'Bairro', { autoComplete: 'off' })}
          </div>
          <div className="lg-row lg-row--city">
            {input('city', 'Cidade', { autoComplete: 'off' })}
            <Field id="lg-uf" label="UF" error={errors.uf}>
              <select id="lg-uf" value={form.uf} onChange={(e) => set('uf', e.target.value)}>
                {UFS.map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="lg-actions">
            <button type="button" className="lg-btn lg-btn--ghost" onClick={() => (setForm(EMPTY), setErrors({}))}>
              Limpar
            </button>
            <button type="submit" className="lg-btn lg-btn--primary">
              Revisar pedido
            </button>
          </div>
          {createdOrder && (
            <p className="lg-success" role="status">
              Pedido {createdOrder.code} registrado e aguardando o vendedor confirmar.
            </p>
          )}
        </form>
      </section>

      <section className="lg-card" aria-labelledby="lg-pending-title">
        <h3 id="lg-pending-title">Aguardando confirmação do vendedor</h3>
        {pending.length === 0 ? (
          <Empty title="Nenhum pedido aguardando.">Novos pedidos aparecem aqui para o vendedor assumir e confirmar.</Empty>
        ) : (
          <ul className="lg-list" data-testid="pending-orders">
            {pending.map((o) => (
              <li key={o.id} className="lg-list-item">
                <div>
                  <strong>{o.code}</strong> · {o.customer.name}
                  <div className="lg-muted">
                    {o.product} × {o.quantity} · {o.address.city}/{o.address.uf}
                  </div>
                </div>
                <button type="button" className="lg-btn lg-btn--primary lg-btn--sm" onClick={() => setConfirming(o)}>
                  Assumir e confirmar
                </button>
              </li>
            ))}
          </ul>
        )}
        <h3 className="lg-mt">Todos os pedidos</h3>
        <div className="lg-table-wrap">
          <table className="lg-table" data-testid="orders-table">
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
                <tr key={o.id} data-order={o.code}>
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

      <Modal open={review} onClose={() => setReview(false)} title="Revisar pedido" testId="sale-review">
        <dl className="lg-dl">
          <dt>Produto</dt>
          <dd>
            {form.product} × {form.quantity}
          </dd>
          <dt>Vendedor</dt>
          <dd>{form.seller}</dd>
          <dt>Cliente</dt>
          <dd>
            {form.customerName} · {formatPhone(form.phone)} · CPF {formatCpf(form.cpf).replace(/^\d{3}\.\d{3}/, '***.***')}
          </dd>
          <dt>Endereço de entrega</dt>
          <dd data-testid="review-address">{formatAddress(form)}</dd>
        </dl>
        <p className="lg-muted">Confira o endereço com o cliente. O pedido fica aguardando a confirmação do vendedor.</p>
        {isAdmin && (
          <div className="lg-review lg-review--warn" data-testid="external-test">
            <label className="lg-check">
              <input type="checkbox" checked={ext} onChange={(e) => setExt(e.target.checked)} /> <strong>Pedido de teste real</strong> (libera WhatsApp real para números autorizados, ligação e navegação no celular)
            </label>
            {ext && (
              <label className="lg-check">
                <input type="checkbox" checked={extConsent} onChange={(e) => setExtConsent(e.target.checked)} /> O titular deste telefone e endereço autorizou o uso para teste
              </label>
            )}
            <p className="lg-muted">Sem esta marcação o pedido é tratado como fictício: nada real é enviado, discado ou aberto.</p>
          </div>
        )}
        <div className="lg-actions">
          <button type="button" className="lg-btn lg-btn--ghost" onClick={() => setReview(false)}>
            Corrigir
          </button>
          <button type="button" className="lg-btn lg-btn--primary" disabled={ext && !extConsent} onClick={() => void register()}>
            Registrar pedido
          </button>
        </div>
      </Modal>

      {confirming && (
        <ConfirmSale
          order={confirming}
          onClose={() => setConfirming(null)}
          onConfirm={(seller) => {
            dispatch({ type: 'order/confirm', orderId: confirming.id, seller, at: nowIso() });
            void notify('pedido_confirmado', confirming.id);
            setConfirming(null);
          }}
        />
      )}
    </div>
  );
}

function ConfirmSale({ order, onClose, onConfirm }: { order: Order; onClose: () => void; onConfirm: (seller: string) => void }) {
  const [seller, setSeller] = useState(order.seller ?? '');
  const [checked, setChecked] = useState(false);
  const [explicit, setExplicit] = useState(false);
  return (
    <Modal open onClose={onClose} title={`Confirmar venda ${order.code}`} testId="confirm-sale">
      <dl className="lg-dl">
        <dt>Cliente</dt>
        <dd>
          {order.customer.name} · {formatPhone(order.customer.phone)} · CPF {order.customer.cpfMasked}
        </dd>
        <dt>Produto</dt>
        <dd>
          {order.product} × {order.quantity}
        </dd>
        <dt>Endereço</dt>
        <dd>{formatAddress(order.address)}</dd>
        <dt>Registrado em</dt>
        <dd>{fmtDT(order.createdAt)}</dd>
      </dl>
      <Field id="lg-confirm-seller" label="Vendedor que assume">
        <select id="lg-confirm-seller" value={seller} onChange={(e) => setSeller(e.target.value)}>
          <option value="">Selecione…</option>
          {SELLERS.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </Field>
      <label className="lg-check">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> Revisei o endereço de entrega com o cliente
      </label>
      <label className="lg-check">
        <input type="checkbox" checked={explicit} onChange={(e) => setExplicit(e.target.checked)} /> Confirmo a venda (demonstração — sem pagamento real)
      </label>
      <div className="lg-actions">
        <button type="button" className="lg-btn lg-btn--ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="lg-btn lg-btn--primary" disabled={!seller || !checked || !explicit} onClick={() => onConfirm(seller)}>
          Confirmar venda
        </button>
      </div>
    </Modal>
  );
}
