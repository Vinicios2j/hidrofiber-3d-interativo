import type { Dispatch } from 'react';
import type { QualityLevel, QualityPreference } from '../quality.ts';
import { waterStatus, type SpaAction, type SpaState } from '../state/spaState.ts';
import { IconBubbles, IconDrain, IconMinus, IconPause, IconPerson, IconPlus, IconSwap, IconWater } from './icons.tsx';

const QUALITY_OPTIONS: { value: QualityPreference; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'alto', label: 'Alto' },
  { value: 'economico', label: 'Econômico' },
];

export function ControlsPanel({
  state,
  dispatch,
  qualityLevel,
  onOpenCatalog,
}: {
  state: SpaState;
  dispatch: Dispatch<SpaAction>;
  qualityLevel: QualityLevel | null;
  onOpenCatalog: () => void;
}) {
  // floor/ceil evitam mostrar "100%" antes de encher de fato (ou "0%" com água)
  const raw = state.waterPct;
  const pct = raw > 0 && raw < 1 ? 1 : raw > 99 && raw < 100 ? 99 : Math.round(raw);
  const status = waterStatus(state);
  return (
    <section className="controls" aria-label="Controles do configurador">
      <fieldset className="control-group">
        <legend>
          <IconWater /> Água
        </legend>
        <div className="btn-row">
          <button type="button" className="btn btn--solid" onClick={() => dispatch({ type: 'water/fill' })} aria-pressed={state.waterMode === 'filling'} disabled={raw >= 100}>
            <IconWater /> Ligar água
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => dispatch({ type: 'water/pause' })} disabled={state.waterMode === 'idle'}>
            <IconPause /> Desligar
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => dispatch({ type: 'water/drain' })} aria-pressed={state.waterMode === 'draining'} disabled={raw <= 0}>
            <IconDrain /> Esvaziar
          </button>
        </div>
        <label className="range-label" htmlFor="water-level">
          <span>Nível visual</span>
          <output htmlFor="water-level" aria-live="polite" data-testid="water-output">
            {pct}% · {status}
          </output>
        </label>
        <input
          id="water-level"
          type="range"
          min={0}
          max={100}
          step={1}
          value={pct}
          onChange={(e) => dispatch({ type: 'water/set', pct: Number(e.target.value) })}
          aria-valuetext={`${pct}% do nível visual`}
          style={{ ['--fill' as string]: `${pct}%` }}
        />
        {state.overflowLimited && (
          <p className="control-warning" role="status" data-testid="overflow-warning">
            Nível limitado ao máximo: o deslocamento dos ocupantes ultrapassaria o limite, e o excedente é considerado escoado (simulação ilustrativa).
          </p>
        )}
      </fieldset>

      <fieldset className="control-group">
        <legend>
          <IconBubbles /> Hidromassagem <span className="legend-tag">demonstrativa</span>
        </legend>
        <button
          type="button"
          className={`btn ${state.massage ? 'btn--solid' : 'btn--ghost'} btn--wide`}
          onClick={() => dispatch({ type: 'massage/toggle' })}
          aria-pressed={state.massage}
          data-testid="massage-toggle"
        >
          <IconBubbles /> {state.massage ? 'Desligar hidromassagem' : 'Ligar hidromassagem'}
        </button>
        <p className="control-hint" aria-live="polite" data-testid="massage-output">
          {state.massage
            ? state.waterPct > 0
              ? 'Ligada: bolhas apenas nos jatos cobertos pela água.'
              : 'Ligada, mas sem água: os jatos secos não funcionam.'
            : 'Desligada.'}{' '}
          Posição e número de jatos ilustrativos, não configuração hidráulica oficial.
        </p>
      </fieldset>

      <fieldset className="control-group">
        <legend>
          <IconPerson /> Ocupantes
        </legend>
        <div className="stepper">
          <button type="button" className="btn btn--icon" onClick={() => dispatch({ type: 'occupants/remove' })} disabled={state.occupants <= 0} aria-label="Remover ocupante">
            <IconMinus />
          </button>
          <output className="stepper-value" aria-live="polite" data-testid="occupants-output">
            <strong>{state.occupants}</strong> / {state.maxOccupants}
          </output>
          <button type="button" className="btn btn--icon" onClick={() => dispatch({ type: 'occupants/add' })} disabled={state.occupants >= state.maxOccupants} aria-label="Adicionar ocupante">
            <IconPlus />
          </button>
        </div>
        <label className="sr-only" htmlFor="occupants-range">
          Quantidade de ocupantes
        </label>
        <input
          id="occupants-range"
          type="range"
          min={0}
          max={state.maxOccupants}
          step={1}
          value={state.occupants}
          onChange={(e) => dispatch({ type: 'occupants/set', count: Number(e.target.value) })}
          aria-valuetext={`${state.occupants} de ${state.maxOccupants} ocupantes`}
          style={{ ['--fill' as string]: `${(state.occupants / state.maxOccupants) * 100}%` }}
        />
      </fieldset>

      <fieldset className="control-group">
        <legend>Qualidade gráfica</legend>
        <div className="segmented" role="radiogroup" aria-label="Qualidade gráfica">
          {QUALITY_OPTIONS.map((o) => (
            <label key={o.value} className={`segmented-opt${state.quality === o.value ? ' is-active' : ''}`}>
              <input
                type="radio"
                name="quality"
                value={o.value}
                checked={state.quality === o.value}
                onChange={() => dispatch({ type: 'quality/set', quality: o.value })}
              />
              {o.label}
            </label>
          ))}
        </div>
        <p className="control-hint" data-testid="quality-output">
          Em uso: {qualityLevel === 'economico' ? 'Econômico' : qualityLevel === 'alto' ? 'Alto' : '—'}
          {state.quality === 'auto' ? ' (automático)' : ''}
        </p>
      </fieldset>

      <div className="control-group control-group--model">
        <button type="button" className="btn btn--outline" onClick={onOpenCatalog} aria-haspopup="dialog">
          <IconSwap /> Trocar modelo
        </button>
      </div>
    </section>
  );
}
