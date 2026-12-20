import type { Dispatch, RefObject } from 'react';
import type { AppAction, AppState } from '../core/types';
import { countWords } from '../core/words';
import { modeLabel } from '../lib/format';

type Props = {
  state: AppState;
  dispatch: Dispatch<AppAction>;
  scriptRef: RefObject<HTMLTextAreaElement | null>;
  startButtonRef: RefObject<HTMLButtonElement | null>;
};

export function SetupStage({
  state,
  dispatch,
  scriptRef,
  startButtonRef,
}: Props) {
  const sourceCount = state.cues.filter(
    (cue) => cue.id !== state.closingCueId,
  ).length;
  const closingCue = state.cues.find((cue) => cue.id === state.closingCueId);
  const canRun =
    !state.scriptDirty && state.cues.length >= 2 && Boolean(closingCue) && sourceCount > 0;
  const scriptWords = countWords(state.scriptText);

  return (
    <section
      className="stage-card setup-card"
      aria-labelledby="setup-title"
      data-testid="setup-stage"
    >
      <div className="stage-header">
        <div>
          <p className="eyebrow">01 / Script</p>
          <h1 id="setup-title">Build the cue card</h1>
          <p className="lede">
            Paste the pitch, break it into sentence cues, and lock exactly one
            closing line. Landbeat holds that closing line back and appends it
            verbatim at the end.
          </p>
        </div>
        <div className="stage-stat-block" aria-label="Script statistics">
          <div>
            <span className="stat-number">{state.cues.length}</span>
            <span className="stat-label">cues</span>
          </div>
          <div>
            <span className="stat-number">{scriptWords}</span>
            <span className="stat-label">words</span>
          </div>
          <div>
            <span className="stat-number">
              {closingCue ? countWords(closingCue.text) : 0}
            </span>
            <span className="stat-label">close words</span>
          </div>
        </div>
      </div>

      <div className="script-block">
        <div className="field-heading">
          <label htmlFor="script-input">Pitch script</label>
          <span id="script-help">
            One sentence per cue · <kbd>⌘/Ctrl</kbd> + <kbd>Enter</kbd> breaks
            cues
          </span>
        </div>
        <textarea
          id="script-input"
          ref={scriptRef}
          className="script-input"
          data-testid="script-input"
          value={state.scriptText}
          rows={6}
          spellCheck={false}
          aria-describedby="script-help"
          onChange={(event) =>
            dispatch({ type: 'SET_SCRIPT_TEXT', text: event.target.value })
          }
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault();
              dispatch({ type: 'BREAK_SCRIPT' });
            }
          }}
        />
        <div className="button-row">
          <button
            type="button"
            className="primary-button"
            data-testid="break-script"
            onClick={() => dispatch({ type: 'BREAK_SCRIPT' })}
          >
            Break into cues
          </button>
          <button
            type="button"
            className="secondary-button"
            data-testid="load-sample"
            onClick={() => dispatch({ type: 'LOAD_SAMPLE' })}
          >
            Load Meter sample
          </button>
          <span className="inline-note">
            {state.scriptDirty
              ? 'Script changed — break into cues before running.'
              : 'Sample uses only the three supplied Meter topic anchors; no metrics.'}
          </span>
        </div>
      </div>

      <div className="cue-section">
        <div className="cue-section-heading">
          <div>
            <h2>Cues</h2>
            <p>
              Exactly one cue is locked as the closing. The locked close is read
              last, not in its original script position.
            </p>
          </div>
          <span className="pill">
            {sourceCount} source + {closingCue ? 1 : 0} locked
          </span>
        </div>

        {state.cues.length > 0 ? (
          <ol className="cue-list" aria-label="Script cues" data-testid="cue-list">
            {state.cues.map((cue, index) => {
              const isClosing = cue.id === state.closingCueId;
              return (
                <li
                  key={cue.id}
                  className={`cue-row${isClosing ? ' is-closing' : ''}`}
                  data-cue-id={cue.id}
                  data-closing={isClosing ? 'true' : 'false'}
                >
                  <span className="cue-number" aria-hidden="true">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <div className="cue-copy">
                    <p>{cue.text}</p>
                    <span className="cue-meta">
                      {countWords(cue.text)} words
                      {isClosing ? ' · held for verbatim closing' : ' · source cue'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`lock-button${isClosing ? ' is-locked' : ''}`}
                    data-testid={`lock-${cue.id}`}
                    aria-pressed={isClosing}
                    title="Exactly one cue is always locked as the closing."
                    onClick={() =>
                      dispatch({ type: 'LOCK_CLOSING', cueId: cue.id })
                    }
                  >
                    <span className="lock-mark" aria-hidden="true" />
                    {isClosing ? 'Locked close' : 'Lock as close'}
                  </button>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="empty-state">
            No cues yet. Paste a script above, then press{' '}
            <strong>Break into cues</strong>.
          </div>
        )}
      </div>

      <div className="setup-footer">
        <div>
          <span className="eyebrow">Ready</span>
          <p className="setup-footer-copy">
            Start at cue{' '}
            <strong>
              {Math.max(
                1,
                state.cues
                  .filter((cue) => cue.id !== state.closingCueId)
                  .findIndex((cue) => cue.id === state.startCueId) + 1,
              )}
            </strong>{' '}
            in <strong>{modeLabel(state.mode)}</strong> mode.
          </p>
        </div>
        <button
          type="button"
          ref={startButtonRef}
          id="start-run-btn"
          className="start-button"
          data-testid="start-run"
          disabled={!canRun}
          onClick={() =>
            dispatch({ type: 'START_RUN', now: performance.now() })
          }
        >
          {state.scriptDirty ? 'Break cues first' : `Start run · ${modeLabel(state.mode)}`}
          <kbd>R</kbd>
        </button>
      </div>
    </section>
  );
}
