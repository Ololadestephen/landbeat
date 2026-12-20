import { useEffect, useState, type Dispatch } from 'react';
import {
  MAX_FALLBACK_WPM,
  MIN_FALLBACK_WPM,
} from '../core/constants';
import { computePaceStats } from '../core/pace';
import type {
  AppAction,
  AppState,
  RunTelemetry,
  TestScenario,
} from '../core/types';
import { countWords } from '../core/words';
import { browserClock } from '../lib/clock';
import {
  decisionLabel,
  fallbackLabel,
  formatClock,
  formatMs,
  formatSeconds,
  formatSignedMs,
  formatUsage,
  modeLabel,
} from '../lib/format';

function NumberField({
  id,
  testId,
  label,
  value,
  min,
  max,
  step,
  suffix,
  onCommit,
}: {
  id: string;
  testId: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = (): void => {
    const parsed = Number(draft);
    if (draft.trim() !== '' && Number.isFinite(parsed)) {
      onCommit(parsed);
    } else {
      setDraft(String(value));
    }
  };

  return (
    <label className="number-field" htmlFor={id}>
      <span>{label}</span>
      <span className="number-input-wrap">
        <input
          id={id}
          data-testid={testId}
          type="number"
          min={min}
          max={max}
          step={step}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur();
            }
          }}
        />
        <span className="number-suffix">{suffix}</span>
      </span>
    </label>
  );
}

function MetricRow({
  label,
  value,
  tone,
  testId,
}: {
  label: string;
  value: string;
  tone?: 'good' | 'warn' | 'bad';
  testId?: string;
}) {
  return (
    <div className={`metric-row${tone ? ` tone-${tone}` : ''}`}>
      <span>{label}</span>
      <strong data-testid={testId}>{value}</strong>
    </div>
  );
}

export function SetupSidebar({
  state,
  dispatch,
}: {
  state: AppState;
  dispatch: Dispatch<AppAction>;
}) {
  const sourceCues = state.cues.filter(
    (cue) => cue.id !== state.closingCueId,
  );
  const closingCue = state.cues.find((cue) => cue.id === state.closingCueId);
  const closingWords = closingCue ? countWords(closingCue.text) : 0;
  const paceStats = computePaceStats(state.paceSamples, state.fallbackWpm);
  const marginSeconds = state.transitionMarginMs / 1_000;
  const isTest = state.providerStatus.providerMode !== 'live';
  const canRehearse = !state.scriptDirty && sourceCues.length > 0 && Boolean(closingCue);

  return (
    <div className="sidebar-stack">
      <section className="side-card" aria-labelledby="mode-heading">
        <div className="side-card-heading">
          <p className="eyebrow">Mode</p>
          <h2 id="mode-heading">What follows the active cue?</h2>
        </div>
        <div className="segmented-control" role="group" aria-label="Run mode">
          <button
            type="button"
            className={`segmented-button${state.mode === 'prepared' ? ' is-active' : ''}`}
            data-testid="mode-prepared"
            aria-pressed={state.mode === 'prepared'}
            onClick={() => dispatch({ type: 'SET_MODE', mode: 'prepared' })}
          >
            Prepared Close
          </button>
          <button
            type="button"
            className={`segmented-button${state.mode === 'adapt' ? ' is-active' : ''}`}
            data-testid="mode-adapt"
            aria-pressed={state.mode === 'adapt'}
            onClick={() => dispatch({ type: 'SET_MODE', mode: 'adapt' })}
          >
            Adapt
          </button>
        </div>
        <p className="side-copy">
          {state.mode === 'prepared'
            ? 'After the active cue, show the locked close verbatim.'
            : 'Start one bounded bridge when the cut lands, while you keep reading. First Space shows it only if it still fits; otherwise show the locked close immediately.'}
        </p>
        <p className="shortcut-note">
          <kbd>M</kbd> toggles mode
        </p>
      </section>

      <section className="side-card" aria-labelledby="timing-heading">
        <div className="side-card-heading">
          <p className="eyebrow">Timing</p>
          <h2 id="timing-heading">Start, pace, margin</h2>
        </div>
        <label className="select-field" htmlFor="start-cue">
          <span>Start at cue</span>
          <select
            id="start-cue"
            data-testid="start-cue-select"
            value={state.startCueId}
            disabled={sourceCues.length === 0}
            onChange={(event) =>
              dispatch({ type: 'SET_START_CUE', cueId: event.target.value })
            }
          >
            {sourceCues.map((cue, index) => (
              <option key={cue.id} value={cue.id}>
                Cue {index + 1} · {countWords(cue.text)}w
              </option>
            ))}
          </select>
        </label>

        <div className="field-grid">
          <NumberField
            id="fallback-wpm"
            testId="fallback-wpm"
            label="Rehearsal fallback"
            value={state.fallbackWpm}
            min={MIN_FALLBACK_WPM}
            max={MAX_FALLBACK_WPM}
            step={1}
            suffix="wpm"
            onCommit={(value) =>
              dispatch({ type: 'SET_FALLBACK_WPM', value })
            }
          />
          <NumberField
            id="margin-seconds"
            testId="margin-seconds"
            label="Transition margin"
            value={marginSeconds}
            min={0}
            max={5}
            step={0.25}
            suffix="sec"
            onCommit={(value) =>
              dispatch({
                type: 'SET_TRANSITION_MARGIN_MS',
                value: value * 1_000,
              })
            }
          />
        </div>
      </section>

      <section className="side-card pace-card" aria-labelledby="pace-heading">
        <div className="side-card-heading">
          <p className="eyebrow">Pace proxy</p>
          <h2 id="pace-heading">Elapsed cue gaps only</h2>
        </div>
        <div className="pace-hero">
          <span className="pace-number" data-testid="pace-estimate">
            {paceStats.estimateWpm}
          </span>
          <span className="pace-unit">
            wpm
            <small>
              {paceStats.usedFallback
                ? 'fallback'
                : `${paceStats.cleanSamples} clean gap${paceStats.cleanSamples === 1 ? '' : 's'}`}
            </small>
          </span>
        </div>
        <p className="side-copy">
          {paceStats.usedFallback
            ? `Using configured fallback ${paceStats.fallbackWpm} wpm.`
            : `Fallback ${paceStats.fallbackWpm} wpm · median ${paceStats.medianWpm} wpm`}
          {paceStats.pauseSamples > 0
            ? ` · ${paceStats.pauseSamples} pause excluded`
            : ''}
          {paceStats.outlierSamples > 0
            ? ` · ${paceStats.outlierSamples} outlier excluded`
            : ''}
        </p>
        <p className="fine-print">
          Bounded to {paceStats.lowerBoundWpm}–{paceStats.upperBoundWpm} wpm.
          This is a pace proxy, not speech tracking. Pauses over 2.5× expected
          (minimum 12s) and samples outside 40–360 wpm are excluded.
        </p>
        <div className="button-row">
          <button
            type="button"
            className="secondary-button"
            data-testid="rehearse-button"
            disabled={!canRehearse}
            onClick={() =>
              dispatch({ type: 'START_REHEARSAL', now: browserClock.now() })
            }
          >
            Rehearse pace
          </button>
          {state.paceSamples.length > 0 ? (
            <button
              type="button"
              className="ghost-button"
              data-testid="clear-pace"
              onClick={() => dispatch({ type: 'CLEAR_PACE_SAMPLES' })}
            >
              Clear proxy
            </button>
          ) : null}
        </div>
      </section>

      <section className="side-card formula-card" aria-labelledby="formula-heading">
        <div className="side-card-heading">
          <p className="eyebrow">Cut lab</p>
          <h2 id="formula-heading">20s cut budget</h2>
        </div>
        <p className="formula">
          floor(max(0, remaining − cue − margin) × pace ÷ 60) − close words
        </p>
        <p className="fine-print">
          Adapt starts its request on <kbd>C</kbd> with the entire active cue
          reserved. First <kbd>Space</kbd> is the handoff gate: bridge if it
          still fits, otherwise Prepared Close immediately.
        </p>
        <div className="metric-list">
          <MetricRow label="Cut duration" value="20.0s" />
          <MetricRow label="Transition margin" value={`${marginSeconds.toFixed(2)}s`} />
          <MetricRow label="Locked close" value={`${closingWords}w`} />
          <MetricRow label="Recomputed at first advance" value="actual time + covered cues" />
        </div>
      </section>

      <section className="side-card privacy-card" aria-labelledby="provider-heading">
        <div className="side-card-heading">
          <p className="eyebrow">Provider</p>
          <h2 id="provider-heading">{state.providerStatus.providerLabel}</h2>
        </div>
        {isTest ? (
          <>
            <p className="side-copy">
              Offline baseline: the mock provider makes no network call and is
              permanently labeled <strong>TEST / REPLAY</strong>.
            </p>
            <label className="select-field" htmlFor="mock-scenario">
              <span>Mock scenario</span>
              <select
                id="mock-scenario"
                data-testid="mock-scenario"
                value={state.testScenario}
                onChange={(event) =>
                  dispatch({
                    type: 'SET_TEST_SCENARIO',
                    scenario: event.target.value as TestScenario,
                  })
                }
              >
                <option value="ok">Healthy mock</option>
                <option value="slow">Slow mock (6s → timeout)</option>
                <option value="provider_error">Provider error</option>
                <option value="invalid_schema">Invalid schema</option>
                <option value="ungrounded">Unsupported words</option>
              </select>
            </label>
          </>
        ) : (
          <p className="side-copy">
            Live Fireworks provider configured server-side. Only remaining
            source cue text and IDs are eligible; the locked closing text is
            never sent.
          </p>
        )}
        <p className="fine-print">
          No prompt or body logging. Runtime keys stay server-side. One bounded
          request per cut, no retry.
        </p>
      </section>
    </div>
  );
}

function samePairSetup(left: RunTelemetry, right: RunTelemetry): boolean {
  return (
    left.startCueId === right.startCueId &&
    left.paceWpm === right.paceWpm &&
    left.fallbackWpm === right.fallbackWpm &&
    left.transitionMarginMs === right.transitionMarginMs &&
    left.closingCueId === right.closingCueId &&
    left.sourceCueIds.join('|') === right.sourceCueIds.join('|')
  );
}

function PairRow({ telemetry }: { telemetry: RunTelemetry }) {
  const outcome =
    telemetry.decision === 'fallback'
      ? `Prepared · ${fallbackLabel(telemetry.fallbackReason)}`
      : telemetry.decision === 'prepared_mode'
        ? 'Prepared Close'
        : decisionLabel(telemetry.decision);
  return (
    <tr>
      <th>{modeLabel(telemetry.mode)}</th>
      <td>{outcome}</td>
      <td>{telemetry.readyBudget?.bridgeWords ?? '—'}</td>
      <td>{telemetry.bridgeWords ?? '—'}</td>
      <td>{formatMs(telemetry.elapsedCutToValidatedMs)}</td>
      <td>
        {telemetry.estimatedBridgeReadMs !== null
          ? formatSeconds(telemetry.estimatedBridgeReadMs)
          : '—'}
      </td>
    </tr>
  );
}

function downloadTelemetry(telemetry: RunTelemetry): void {
  const blob = new Blob([JSON.stringify(telemetry, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `landbeat-${telemetry.runId}.json`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function RunSidebar({
  state,
  dispatch,
  nowMs,
}: {
  state: AppState;
  dispatch: Dispatch<AppAction>;
  nowMs: number;
}) {
  const run = state.run;
  if (!run) {
    return null;
  }

  const { cut, telemetry, phase, staged } = run;
  const remainingMs = cut ? Math.max(0, cut.deadlineAt - nowMs) : null;
  const isOverdue = cut ? nowMs > cut.deadlineAt : false;
  const cutHistory = state.runHistory.filter(
    (item) => item.cutStartedAt !== null,
  );
  const lastPrepared = [...cutHistory]
    .reverse()
    .find((item) => item.mode === 'prepared');
  const lastAdapt = [...cutHistory]
    .reverse()
    .find((item) => item.mode === 'adapt');
  const pairSame =
    lastPrepared && lastAdapt ? samePairSetup(lastPrepared, lastAdapt) : null;

  let headline = 'No cut yet';
  if (phase === 'cut-reading' && cut) {
    if (run.activeRequestId) {
      headline = `Request ${cut.requestId} in flight`;
    } else if (staged?.kind === 'bridge') {
      headline = 'Bridge validated early · held privately';
    } else if (staged?.kind === 'prepared') {
      headline =
        staged.decision === 'prepared_mode'
          ? 'Prepared Close mode'
          : `Prepared fallback staged · ${fallbackLabel(staged.reason)}`;
    } else if (cut.noRequestReason) {
      headline =
        cut.noRequestReason === 'no_remaining_cues'
          ? 'No remaining source cues'
          : cut.noRequestReason === 'overrun'
            ? 'No bridge request at cut · conservative overrun'
            : 'No bridge budget at cut';
    } else if (run.mode === 'prepared') {
      headline = 'Prepared Close mode';
    } else {
      headline = 'Cut active · sentence frozen';
    }
  } else if (telemetry.decision === 'adapted') {
    headline = 'Adapted bridge validated';
  } else if (telemetry.decision === 'overrun') {
    headline = 'Overrun flagged';
  } else if (telemetry.decision === 'fallback') {
    headline = `Prepared fallback · ${fallbackLabel(telemetry.fallbackReason)}`;
  } else if (telemetry.decision === 'prepared_mode') {
    headline = 'Prepared Close mode';
  } else if (telemetry.decision === 'normal_complete') {
    headline = 'Script completed without a cut';
  }

  return (
    <div className="sidebar-stack">
      <section
        className="side-card telemetry-card"
        aria-labelledby="cut-telemetry-heading"
      >
        <div className="side-card-heading">
          <p className="eyebrow">Cut telemetry</p>
          <h2 id="cut-telemetry-heading" data-testid="telemetry-headline">
            {headline}
          </h2>
        </div>
        <div className="provider-line">
          <span
            className={`provider-dot${state.providerStatus.network ? ' is-live' : ''}`}
            aria-hidden="true"
          />
          <span>
            {state.providerStatus.providerLabel} ·{' '}
            {state.providerStatus.network ? 'live' : 'no network'}
          </span>
        </div>
        <p className="side-copy">
          Pace proxy <strong>{run.paceWpm} wpm</strong> · fallback{' '}
          {run.fallbackWpm} · {run.paceStats.cleanSamples} clean gap
          {run.paceStats.cleanSamples === 1 ? '' : 's'}
          {run.paceStats.pauseSamples > 0
            ? ` · ${run.paceStats.pauseSamples} pause excluded`
            : ''}
          {run.paceStats.outlierSamples > 0
            ? ` · ${run.paceStats.outlierSamples} outlier excluded`
            : ''}
        </p>

        {cut ? (
          <>
            <div className="metric-list">
              <MetricRow
                label="Clock"
                value={
                  phase === 'finished'
                    ? 'ended'
                    : isOverdue
                      ? `overdue · ${formatClock(nowMs - cut.deadlineAt)}`
                      : `${formatClock(remainingMs ?? 0)} left`
                }
                tone={phase !== 'finished' && isOverdue ? 'bad' : undefined}
                testId="cut-clock"
              />
              <MetricRow
                label="Cue time at cut (entire cue)"
                value={formatSeconds(cut.cutEstimate.currentCueTimeMs)}
              />
              <MetricRow
                label="Transition margin"
                value={formatSeconds(cut.cutEstimate.transitionMarginMs)}
              />
              <MetricRow
                label="Available words at cut"
                value={`${cut.cutEstimate.availableWords}w`}
              />
              <MetricRow
                label="Locked close"
                value={`${cut.cutEstimate.closingWords}w`}
              />
              <MetricRow
                label="Bridge budget at cut"
                value={`${cut.cutEstimate.bridgeWords}w`}
                tone={cut.cutEstimate.bridgeWords <= 0 ? 'bad' : 'good'}
                testId="budget-at-cut"
              />
              {cut.requestBudgetWords !== null ? (
                <MetricRow
                  label="Requested bridge budget"
                  value={`${cut.requestBudgetWords}w`}
                  testId="requested-budget"
                />
              ) : null}
              {cut.readyBudget ? (
                <>
                  <MetricRow
                    label="Remaining at first advance"
                    value={formatSeconds(cut.readyBudget.remainingTimeMs)}
                  />
                  <MetricRow
                    label="Available words at first advance"
                    value={`${cut.readyBudget.availableWords}w`}
                  />
                  <MetricRow
                    label="Bridge budget at first advance"
                    value={`${cut.readyBudget.bridgeWords}w`}
                    tone={cut.readyBudget.bridgeWords <= 0 ? 'bad' : 'good'}
                    testId="budget-at-ready"
                  />
                </>
              ) : null}
            </div>

            {phase === 'cut-reading' && run.activeRequestId ? (
              <p className="request-note">
                Request <code>{cut.requestId}</code> started on <kbd>C</kbd> and
                runs while you keep reading. One bounded call, no retry.
              </p>
            ) : null}

            {phase === 'cut-reading' && staged?.kind === 'bridge' ? (
              <p className="request-note ready-note">
                Bridge validated for request <code>{cut.requestId}</code> in{' '}
                {formatMs(telemetry.elapsedCutToValidatedMs)}. Held privately;
                the cue in view has not changed.
              </p>
            ) : null}

            {phase === 'cut-reading' &&
            staged?.kind === 'prepared' &&
            staged.decision !== 'prepared_mode' ? (
              <p className="request-note">
                Bridge unavailable ({fallbackLabel(staged.reason)}). First
                Space shows Prepared Close immediately.
              </p>
            ) : null}

            {phase === 'cut-reading' && cut.noRequestReason ? (
              <p className="request-note">
                No bridge request: {fallbackLabel(cut.noRequestReason)}. First
                Space shows Prepared Close immediately.
              </p>
            ) : null}

            {phase === 'cut-reading' &&
            run.mode === 'prepared' &&
            !run.activeRequestId ? (
              <p className="request-note">
                Prepared Close mode never calls the provider. First Space shows
                the locked close immediately.
              </p>
            ) : null}

            {telemetry.elapsedCutToValidatedMs !== null ? (
              <div className="metric-list">
                <MetricRow
                  label="Cut → validated cue"
                  value={formatMs(telemetry.elapsedCutToValidatedMs)}
                  tone="good"
                  testId="cut-to-validated"
                />
                <MetricRow
                  label="Served model"
                  value={telemetry.servedModel ?? 'not returned'}
                  testId="served-model"
                />
                <MetricRow
                  label="Estimated bridge read"
                  value={
                    telemetry.estimatedBridgeReadMs !== null
                      ? formatSeconds(telemetry.estimatedBridgeReadMs)
                      : '—'
                  }
                />
              </div>
            ) : null}

            <div className="metric-list secondary-metrics">
              <MetricRow
                label="Ready margin"
                value={
                  telemetry.deadlineMarginAtReadyMs !== null
                    ? formatSignedMs(telemetry.deadlineMarginAtReadyMs)
                    : '—'
                }
              />
              <MetricRow
                label="Validation margin"
                value={
                  telemetry.deadlineMarginAtValidatedMs !== null
                    ? formatSignedMs(telemetry.deadlineMarginAtValidatedMs)
                    : '—'
                }
              />
              <MetricRow
                label="Next-advance margin"
                value={
                  telemetry.nextAdvanceMarginMs !== null
                    ? formatSignedMs(telemetry.nextAdvanceMarginMs)
                    : 'after first advance'
                }
                testId="next-advance-margin"
              />
              <MetricRow
                label="Estimated closing read"
                value={formatSeconds(telemetry.estimatedClosingReadMs)}
              />
              <MetricRow
                label="Finish reason"
                value={telemetry.finishReason ?? '—'}
                testId="finish-reason"
              />
              <MetricRow
                label="HTTP status"
                value={
                  telemetry.httpStatus !== null
                    ? String(telemetry.httpStatus)
                    : '—'
                }
                testId="http-status"
              />
              <MetricRow
                label="Provider duration"
                value={
                  telemetry.providerDurationMs !== null
                    ? formatMs(telemetry.providerDurationMs)
                    : '—'
                }
                testId="provider-duration"
              />
              <MetricRow
                label="Usage (in/out/total)"
                value={formatUsage(telemetry.usage)}
                testId="usage"
              />
              {telemetry.validatorDetail ? (
                <MetricRow
                  label="Validator detail"
                  value={fallbackLabel(telemetry.validatorDetail)}
                  testId="validator-detail"
                />
              ) : null}
              <MetricRow
                label="Request ID"
                value={telemetry.requestId ?? 'none'}
              />
              <MetricRow
                label="Bridge source cues"
                value={
                  telemetry.bridgeSourceCueIds.length > 0
                    ? telemetry.bridgeSourceCueIds.join(', ')
                    : '—'
                }
              />
              <MetricRow
                label="Fallback reason"
                value={fallbackLabel(telemetry.fallbackReason)}
                tone={
                  telemetry.fallbackReason === null
                    ? undefined
                    : telemetry.fallbackReason === 'overrun'
                      ? 'bad'
                      : 'warn'
                }
                testId="fallback-reason"
              />
            </div>

            {telemetry.ignoredRequestIds.length > 0 ? (
              <p className="ignored-note">
                Ignored stale/aborted request
                {telemetry.ignoredRequestIds.length === 1 ? '' : 's'}:{' '}
                <code>{telemetry.ignoredRequestIds.join(', ')}</code>
              </p>
            ) : null}
          </>
        ) : (
          <p className="side-copy">
            Press <kbd>C</kbd> when surprised. The active sentence freezes in
            view, and Adapt starts its one bounded request while you keep
            reading. First Space is the immediate handoff.
          </p>
        )}
      </section>

      <section
        className="side-card comparison-card"
        aria-labelledby="comparison-heading"
      >
        <div className="side-card-heading">
          <p className="eyebrow">Same-cut comparison</p>
          <h2 id="comparison-heading">Prepared Close vs Adapt</h2>
        </div>
        {lastPrepared || lastAdapt ? (
          <>
            {pairSame === true ? (
              <span className="pill pill-good" data-testid="pair-same">
                Same start &amp; pace
              </span>
            ) : pairSame === false ? (
              <span className="pill pill-warn" data-testid="pair-different">
                Different setup — rerun from the same start
              </span>
            ) : (
              <p className="side-copy">
                One mode recorded. Run the other from the same start to complete
                the pair.
              </p>
            )}
            <div className="table-wrap">
              <table className="pair-table">
                <thead>
                  <tr>
                    <th>Mode</th>
                    <th>Outcome</th>
                    <th>Budget</th>
                    <th>Bridge</th>
                    <th>Cut→valid</th>
                    <th>Read</th>
                  </tr>
                </thead>
                <tbody>
                  {lastPrepared ? <PairRow telemetry={lastPrepared} /> : null}
                  {lastAdapt ? <PairRow telemetry={lastAdapt} /> : null}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="side-copy">
            Finish one cut run in each mode. Use “Run other mode from same
            start” to keep starting cue, timing, and rehearsal pace identical.
          </p>
        )}
      </section>

      {phase === 'finished' ? (
        <section className="side-card log-card" aria-labelledby="log-heading">
          <div className="side-card-heading">
            <p className="eyebrow">Run log</p>
            <h2 id="log-heading">Telemetry, no script text</h2>
          </div>
          <p className="side-copy">
            Download this run’s metrics. The log contains IDs and counts, never
            cue text, closing text, prompts, or bridge text.
          </p>
          <button
            type="button"
            className="secondary-button"
            data-testid="download-telemetry"
            onClick={() => downloadTelemetry(telemetry)}
          >
            Download run log JSON
          </button>
          <details className="telemetry-details">
            <summary>Show telemetry JSON</summary>
            <pre data-testid="telemetry-json">
              {JSON.stringify(telemetry, null, 2)}
            </pre>
          </details>
        </section>
      ) : null}

      <section
        className="side-card privacy-card"
        aria-labelledby="limits-heading"
      >
        <div className="side-card-heading">
          <p className="eyebrow">Limits</p>
          <h2 id="limits-heading">What Landbeat does not claim</h2>
        </div>
        <p className="fine-print">
          Cue time is a conservative word-count estimate, not speech tracking.
          Schema plus lexical provenance checks do not prove semantic truth;
          the human truth test remains required. No cache hit is inferred from
          latency.
        </p>
        <button
          type="button"
          className="ghost-button"
          data-testid="back-to-setup-side"
          onClick={() => dispatch({ type: 'BACK_TO_SETUP' })}
        >
          Back to setup <kbd>Esc</kbd>
        </button>
      </section>
    </div>
  );
}
