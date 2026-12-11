import type { Dispatch } from 'react';
import type { SpaAction, SpaState } from '../state/spaState.ts';
import { IconDrain, IconMinus, IconPause, IconPerson, IconPlus, IconSwap, IconWater } from './icons.tsx';

export function ControlsPanel({ state, dispatch, onOpenCatalog }: { state: SpaState; dispatch: Dispatch<SpaAction>; onOpenCatalog: () => void }) {
  const pct = Math.round(state.waterPct);
  const status = state.waterMode === 'filling' ? 'Enchendo…' : state.waterMode === 'draining' ? 'Esvaziando…' : pct === 0 ? 'Vazio' : pct === 100 ? 'Cheio' : 'Pausado';
  return (
    <section className="controls" aria-label="Controles do configurador">
      <fieldset className="control-group">
        <legend>
          <IconWater /> Água
        </legend>
        <div className="btn-row">
          <button type="button" className="btn btn--solid" onClick={() => dispatch({ type: 'water/fill' })} aria-pressed={state.waterMode === 'filling'} disabled={pct >= 100}>
            <IconWater /> Ligar água
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => dispatch({ type: 'water/pause' })} disabled={state.waterMode === 'idle'}>
            <IconPause /> Desligar
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => dispatch({ type: 'water/drain' })} aria-pressed={state.waterMode === 'draining'} disabled={pct <= 0}>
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

      <div className="control-group control-group--model">
        <button type="button" className="btn btn--outline" onClick={onOpenCatalog} aria-haspopup="dialog">
          <IconSwap /> Trocar modelo
        </button>
      </div>
    </section>
  );
}
