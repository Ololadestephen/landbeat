import type { Dispatch, RefObject } from 'react';
import type {
  AppAction,
  AppState,
  RunPhase,
  RunTelemetry,
  RunView,
} from '../core/types';
import { browserClock } from '../lib/clock';
import {
  fallbackLabel,
  formatClock,
  formatMs,
  formatSeconds,
  modeLabel,
} from '../lib/format';
import { useNow } from '../lib/useNow';

type Props = {
  state: AppState;
  dispatch: Dispatch<AppAction>;
  stageRef: RefObject<HTMLElement | null>;
  finishRef: RefObject<HTMLHeadingElement | null>;
};

function closingViaLabel(telemetry: RunTelemetry): string {
  switch (telemetry.decision) {
    case 'adapted':
      return 'after adapted bridge';
    case 'overrun':
      return 'overrun fallback';
    case 'prepared_mode':
      return 'Prepared Close';
    case 'fallback':
      return `fallback: ${fallbackLabel(telemetry.fallbackReason)}`;
    case 'normal_complete':
      return 'no cut';
    default:
      return 'locked close';
  }
}

function viewEyebrow(view: RunView, telemetry: RunTelemetry): string {
  if (view.kind === 'source') {
    return `Active sentence · ${view.label}`;
  }
  if (view.kind === 'bridge') {
    return `Adapted bridge · ${telemetry.bridgeWords ?? 0} words · ~${formatSeconds(
      telemetry.estimatedBridgeReadMs ?? 0,
    )} est. read`;
  }
  return `Locked close · verbatim · ${closingViaLabel(telemetry)}`;
}

function primaryActionLabel(phase: RunPhase): string | null {
  switch (phase) {
    case 'presenting':
      return 'Next cue';
    case 'cut-reading':
      return 'Finish this cue';
    case 'bridge':
      return 'Show locked close';
    case 'closing':
      return 'Finish run';
    default:
      return null;
  }
}

function finishSummary(
  telemetry: RunTelemetry,
  closingWords: number,
  availableWordsAtFinish: number | null,
): string {
  switch (telemetry.decision) {
    case 'adapted':
      return `Adapted bridge · ${telemetry.bridgeWords ?? 0} words · cut→validated ${formatMs(
        telemetry.elapsedCutToValidatedMs,
      )} · served model: ${telemetry.servedModel ?? 'not returned'}.`;
    case 'overrun':
      return `Overrun flagged honestly · locked close needs ${closingWords}w; ${
        availableWordsAtFinish ?? 0
      }w fit at first advance.`;
    case 'fallback':
      return `Prepared Close used · ${fallbackLabel(telemetry.fallbackReason)}.`;
    case 'prepared_mode':
      return 'Prepared Close used · no bridge request in this mode.';
    case 'normal_complete':
      return 'Script completed without a cut.';
    default:
      return 'Run complete.';
  }
}

export function RunStage({ state, dispatch, stageRef, finishRef }: Props) {
  const run = state.run;
  const nowMs = useNow(Boolean(run && run.phase !== 'finished'));
  if (!run) {
    return null;
  }

  const { view, phase, cut, telemetry, staged } = run;
  const remainingMs = cut ? Math.max(0, cut.deadlineAt - nowMs) : null;
  const isOverdue = cut ? nowMs > cut.deadlineAt : false;
  const otherMode = run.mode === 'prepared' ? 'adapt' : 'prepared';
  const primaryLabel = primaryActionLabel(phase);

  let timerChip = 'Cut armed';
  let timerClass = 'chip';
  if (cut && phase === 'cut-reading') {
    timerChip = isOverdue
      ? 'Cut 20s · overdue'
      : `Cut 20s · ${formatClock(remainingMs ?? 0)} left`;
    timerClass = 'chip chip-cut';
  } else if (phase === 'bridge') {
    timerChip = 'Adapted bridge';
    timerClass = 'chip chip-ready';
  } else if (phase === 'closing') {
    timerChip =
      telemetry.decision === 'overrun'
        ? 'Overrun · locked close shown'
        : 'Locked close · verbatim';
    timerClass =
      telemetry.decision === 'overrun' ? 'chip chip-cut' : 'chip chip-close';
  } else if (phase === 'finished') {
    timerChip = 'Run complete';
    timerClass = 'chip chip-ready';
  }

  let statusLine = 'Read naturally. Press C when the cut lands.';
  if (phase === 'cut-reading') {
    if (run.activeRequestId) {
      statusLine =
        'Bridge request is running while you keep reading. First Space shows it only if it still fits; otherwise Prepared Close immediately.';
    } else if (staged?.kind === 'bridge') {
      statusLine =
        'Bridge validated and held privately. First Space shows it only if it still fits; the cue in view stays put.';
    } else if (staged?.kind === 'prepared') {
      statusLine =
        staged.decision === 'prepared_mode'
          ? 'Prepared Close mode. First Space shows the locked close immediately.'
          : `Bridge unavailable (${fallbackLabel(
              staged.reason,
            )}). First Space shows the locked close immediately.`;
    } else if (cut?.noRequestReason) {
      statusLine =
        'No bridge request at cut. First Space shows the locked close immediately.';
    } else {
      statusLine =
        'First Space shows the next content immediately — no wait state.';
    }
  } else if (phase === 'bridge') {
    statusLine =
      'Adapted bridge. Next: the locked closing, appended verbatim by code.';
  } else if (phase === 'closing') {
    statusLine =
      telemetry.decision === 'overrun'
        ? `Overrun: locked close alone needs ${run.closingWords} words; ${
            cut?.readyBudget?.availableWords ?? 0
          } fit at first advance. Showing it verbatim.`
        : 'Locked closing appended by code, never restated by the model.';
  } else if (phase === 'finished') {
    statusLine =
      'Outcome recorded. Run the other mode from the same start and pace to compare.';
  }

  const handleAdvance = (): void => {
    dispatch({ type: 'ADVANCE', now: browserClock.now() });
  };

  const handleRunOtherMode = (): void => {
    dispatch({ type: 'PAIR_PREPARE' });
    dispatch({ type: 'START_RUN', now: browserClock.now() });
  };

  return (
    <section
      ref={stageRef}
      className={`stage-card run-card phase-${phase}`}
      tabIndex={-1}
      aria-live="polite"
      aria-label="Presenter cue"
      data-testid="run-stage"
      data-phase={phase}
      data-view-kind={view.kind}
    >
      <div className="stage-header">
        <div>
          <p className="eyebrow">{viewEyebrow(view, telemetry)}</p>
          <h1 className="run-mode-title">
            {modeLabel(run.mode)}
            {phase === 'cut-reading' ? (
              <span className="frozen-label"> · sentence frozen</span>
            ) : null}
          </h1>
        </div>
        <span className={timerClass} data-testid="cut-timer">
          {timerChip}
        </span>
      </div>

      <div className="cue-focus">
        <div className="cue-focus-topline">
          <span className="eyebrow">
            {view.kind === 'source'
              ? `Cue ${run.sourceCues.findIndex((cue) => cue.id === view.cueId) + 1} of ${run.sourceCues.length}`
              : view.kind === 'bridge'
                ? 'Bridge'
                : 'Locked closing'}
          </span>
          <span className="pill">
            {run.coveredCueIds.length} covered ·{' '}
            {run.sourceCues.length - run.coveredCueIds.length} source left
          </span>
        </div>
        <p className="cue-display" data-testid="stage-cue-text">
          {view.text}
        </p>
        <p className="stage-status" data-testid="stage-status">
          {statusLine}
        </p>
      </div>

      {phase === 'finished' ? (
        <div className="finish-panel">
          <h2
            ref={finishRef}
            tabIndex={-1}
            data-testid="run-finished-heading"
          >
            Run complete · {modeLabel(run.mode)}
          </h2>
          <p className="finish-summary" data-testid="finish-summary">
            {finishSummary(
              telemetry,
              run.closingWords,
              cut?.readyBudget?.availableWords ?? null,
            )}
          </p>
          <div className="finish-actions">
            <button
              type="button"
              className="primary-button"
              data-testid="run-other-mode"
              onClick={handleRunOtherMode}
            >
              Run {modeLabel(otherMode)} from same start
            </button>
            <button
              type="button"
              className="secondary-button"
              data-testid="back-to-setup-finished"
              onClick={() => dispatch({ type: 'BACK_TO_SETUP' })}
            >
              Back to setup
            </button>
          </div>
        </div>
      ) : (
        <div className="stage-actions">
          {primaryLabel ? (
            <button
              type="button"
              className="primary-button"
              data-testid="advance-button"
              onClick={handleAdvance}
            >
              {primaryLabel} <kbd>Space</kbd>
            </button>
          ) : null}
          {phase === 'presenting' ? (
            <button
              type="button"
              className="cut-button"
              data-testid="cut-button"
              onClick={() =>
                dispatch({ type: 'START_CUT', now: browserClock.now() })
              }
            >
              Surprise 20s cut <kbd>C</kbd>
            </button>
          ) : null}
          <button
            type="button"
            className="secondary-button"
            data-testid="back-to-setup"
            onClick={() => dispatch({ type: 'BACK_TO_SETUP' })}
          >
            Back to setup <kbd>Esc</kbd>
          </button>
        </div>
      )}
    </section>
  );
}
