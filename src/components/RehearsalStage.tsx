import type { Dispatch, RefObject } from 'react';
import { computePaceStats } from '../core/pace';
import type { AppAction, AppState, Cue } from '../core/types';
import { browserClock } from '../lib/clock';
import { formatSeconds } from '../lib/format';
import { useNow } from '../lib/useNow';

type Props = {
  state: AppState;
  dispatch: Dispatch<AppAction>;
  stageRef: RefObject<HTMLElement | null>;
};

function presentationCues(state: AppState): Cue[] {
  const closing = state.cues.find((cue) => cue.id === state.closingCueId);
  const source = state.cues.filter((cue) => cue.id !== state.closingCueId);
  return closing ? [...source, closing] : source;
}

export function RehearsalStage({ state, dispatch, stageRef }: Props) {
  const rehearsal = state.rehearsal;
  const now = useNow(Boolean(rehearsal));
  if (!rehearsal) {
    return null;
  }

  const cues = presentationCues(state);
  const cue = cues[rehearsal.cueIndex] ?? cues[0];
  if (!cue) {
    return null;
  }

  const elapsed = Math.max(0, now - rehearsal.lastCompletedAt);
  const paceStats = computePaceStats(state.paceSamples, state.fallbackWpm);
  const isLast = rehearsal.cueIndex >= cues.length - 1;

  return (
    <section
      ref={stageRef}
      className="stage-card rehearsal-card"
      tabIndex={-1}
      aria-live="polite"
      aria-label="Pace rehearsal"
      data-testid="rehearsal-stage"
    >
      <div className="stage-header">
        <div>
          <p className="eyebrow">Pace rehearsal · no cut</p>
          <h1>Read naturally, then advance</h1>
          <p className="lede">
            Landbeat times the gap between completed cues. That is a pace proxy,
            not speech tracking.
          </p>
        </div>
        <div className="rehearsal-meter" aria-label="Current rehearsal gap">
          <div className="meter-chip">
            <span className="meter-label">Current gap</span>
            <span className="meter-value" data-testid="rehearsal-gap">
              {formatSeconds(elapsed)}
            </span>
          </div>
          <div className="meter-chip">
            <span className="meter-label">Pace proxy</span>
            <span className="meter-value" data-testid="rehearsal-proxy">
              {paceStats.estimateWpm} <small>wpm</small>
            </span>
          </div>
        </div>
      </div>

      <div className="cue-focus">
        <div className="cue-focus-topline">
          <span className="eyebrow">
            Cue {rehearsal.cueIndex + 1} of {cues.length}
          </span>
          <span className="pill">
            {paceStats.cleanSamples} clean gap
            {paceStats.cleanSamples === 1 ? '' : 's'}
            {paceStats.pauseSamples > 0
              ? ` · ${paceStats.pauseSamples} pause excluded`
              : ''}
          </span>
        </div>
        <p className="cue-display" data-testid="rehearsal-cue-text">
          {cue.text}
        </p>
        <p className="stage-status">
          Press Space when you finish the sentence. Pauses over 2.5× expected
          (minimum 12s) are excluded from the proxy.
        </p>
      </div>

      <div className="stage-actions">
        <button
          type="button"
          className="primary-button"
          data-testid="rehearsal-next"
          onClick={() =>
            dispatch({ type: 'REHEARSAL_NEXT', now: browserClock.now() })
          }
        >
          {isLast ? 'Finish rehearsal' : 'Next cue'} <kbd>Space</kbd>
        </button>
        <button
          type="button"
          className="secondary-button"
          data-testid="rehearsal-exit"
          onClick={() => dispatch({ type: 'EXIT_REHEARSAL' })}
        >
          Finish rehearsal <kbd>Esc</kbd>
        </button>
      </div>
    </section>
  );
}
