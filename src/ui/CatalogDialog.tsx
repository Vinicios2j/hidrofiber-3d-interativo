import { useEffect, useRef } from 'react';
import { CATALOG } from '../catalog/catalog.ts';
import { formatMeters } from './format.ts';

export function CatalogDialog({ open, currentId, onClose, onSelect }: { open: boolean; currentId: string; onClose: () => void; onSelect: (id: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="catalog"
      aria-labelledby="catalog-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // clique no fundo fecha
      }}
    >
      <div className="catalog-inner">
        <header className="catalog-head">
          <h2 id="catalog-title">Escolha o modelo</h2>
          <button type="button" className="icon-btn icon-btn--dark" onClick={onClose} aria-label="Fechar seletor de modelos">
            ×
          </button>
        </header>
        <ul className="catalog-list">
          {CATALOG.map((m) => {
            const selected = m.id === currentId;
            return (
              <li key={m.id}>
                <button
                  type="button"
                  className={`catalog-item${selected ? ' is-selected' : ''}`}
                  onClick={() => onSelect(m.id)}
                  disabled={!m.available}
                  aria-pressed={selected}
                >
                  <span className="catalog-name">{m.name}</span>
                  <span className="catalog-meta">
                    {formatMeters(m.dimensions.length)} × {formatMeters(m.dimensions.width)} × {formatMeters(m.dimensions.height)} · capacidade informada {m.informedCapacity} pessoas
                  </span>
                  <span className="badge">{selected ? 'Em exibição' : 'Disponível'}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="catalog-note">
          Nesta demonstração apenas o Spa New Vancouver está disponível. Novos modelos poderão ser adicionados a partir dos dados técnicos do fabricante.
        </p>
      </div>
    </dialog>
  );
}
