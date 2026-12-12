import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { OrderStatus } from '../types.ts';
import { STATUS_LABEL } from '../types.ts';

export function Modal({ open, onClose, title, children, wide, testId }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; testId?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`lg-modal${wide ? ' lg-modal--wide' : ''}`} aria-labelledby={id} onClose={onClose} data-testid={testId}>
      {open && (
        <div className="lg-modal-inner">
          <header className="lg-modal-head">
            <h3 id={id}>{title}</h3>
            <button type="button" className="lg-icon-btn" onClick={onClose} aria-label="Fechar">
              ×
            </button>
          </header>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function StatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`lg-badge lg-badge--${status}`}>{STATUS_LABEL[status]}</span>;
}

export function Field({ label, error, children, hint, id }: { label: string; error?: string; children: ReactNode; hint?: string; id: string }) {
  return (
    <div className={`lg-field${error ? ' has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && !error && <small className="lg-hint">{hint}</small>}
      {error && (
        <small className="lg-error" id={`${id}-err`} role="alert">
          {error}
        </small>
      )}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="lg-empty" role="status">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—');
export const fmtDT = (iso?: string) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
