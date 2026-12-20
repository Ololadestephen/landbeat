import {
  useEffect,
  useReducer,
  useRef,
  type RefObject,
} from 'react';
import { bridgeMaxChars } from './core/contracts';
import { appReducer, createInitialState } from './core/reducer';
import type {
  AdaptRequest,
  AppState,
  ProviderStatus,
} from './core/types';
import { Header } from './components/Header';
import { KeyHints } from './components/KeyHints';
import { RehearsalStage } from './components/RehearsalStage';
import { RunStage } from './components/RunStage';
import { SetupStage } from './components/SetupStage';
import { RunSidebar, SetupSidebar } from './components/Sidebar';
import { requestBridge } from './lib/adaptClient';
import { browserClock } from './lib/clock';
import { useNow } from './lib/useNow';

type CoarseMode = 'setup' | 'rehearsal' | 'run' | 'finished';

function isProviderStatus(value: unknown): value is ProviderStatus {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.providerMode === 'test' ||
      candidate.providerMode === 'replay' ||
      candidate.providerMode === 'live') &&
    typeof candidate.providerLabel === 'string' &&
    typeof candidate.network === 'boolean' &&
    typeof candidate.liveAvailable === 'boolean' &&
    (candidate.model === null || typeof candidate.model === 'string') &&
    typeof candidate.requestTimeoutMs === 'number' &&
    typeof candidate.liveApprovalRequired === 'boolean'
  );
}

function sessionIdPrefix(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replaceAll('-', '').slice(0, 10);
  }
  return Math.random().toString(36).slice(2, 12);
}

function coarseMode(state: AppState): CoarseMode {
  if (state.rehearsal) {
    return 'rehearsal';
  }
  if (!state.run) {
    return 'setup';
  }
  return state.run.phase === 'finished' ? 'finished' : 'run';
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === 'TEXTAREA' ||
    tag === 'INPUT' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    Boolean(target.closest('button, a, summary, [role="button"]'))
  );
}

export default function App() {
  const [state, dispatch] = useReducer(
    appReducer,
    undefined,
    () => createInitialState(undefined, sessionIdPrefix()),
  );
  const stageRef = useRef<HTMLElement>(null);
  const finishRef = useRef<HTMLHeadingElement>(null);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const scriptRef = useRef<HTMLTextAreaElement>(null);
  const previousCoarse = useRef<CoarseMode>(coarseMode(state));
  const coarse = coarseMode(state);
  const liveNow = useNow(Boolean(state.run && state.run.phase !== 'finished'));

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/status', { cache: 'no-store' })
      .then(async (response) => (response.ok ? response.json() : null))
      .then((body: unknown) => {
        if (!cancelled && isProviderStatus(body)) {
          dispatch({ type: 'SET_PROVIDER_STATUS', status: body });
        }
      })
      .catch(() => {
        // The default provider badge remains TEST / REPLAY if status is unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeRequestId =
    state.run?.phase === 'cut-reading' ? state.run.activeRequestId : null;

  useEffect(() => {
    if (!activeRequestId) {
      return;
    }
    const run = state.run;
    const cut = run?.cut;
    if (!run || !cut) {
      return;
    }

    const remainingCues = run.sourceCues.filter((cue) =>
      cut.remainingSourceCueIdsAtCut.includes(cue.id),
    );
    const budgetWords = cut.requestBudgetWords ?? cut.cutEstimate.bridgeWords;
    if (budgetWords <= 0) {
      return;
    }
    const coveredCueIds = run.coveredCueIds.includes(cut.frozenCueId)
      ? run.coveredCueIds
      : [...run.coveredCueIds, cut.frozenCueId];
    const request: AdaptRequest = {
      requestId: activeRequestId,
      budgetWords,
      maxChars: bridgeMaxChars(budgetWords),
      paceWpm: run.paceWpm,
      transitionMarginMs: run.transitionMarginMs,
      remainingCues,
      coveredCueIds,
    };
    if (state.providerStatus.providerMode !== 'live') {
      request.testScenario = state.testScenario;
    }

    const controller = new AbortController();
    let disposed = false;
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, state.providerStatus.requestTimeoutMs);

    void requestBridge(request, controller.signal, {
      providerMode: state.providerStatus.providerMode,
      providerLabel: state.providerStatus.providerLabel,
    })
      .then((response) => {
        if (disposed) {
          return;
        }
        const receivedAt = browserClock.now();
        if (response.ok) {
          dispatch({
            type: 'BRIDGE_RESOLVED',
            requestId: activeRequestId,
            now: receivedAt,
            result: {
              ok: true,
              requestId: response.requestId,
              bridge: response.bridge,
              sourceCueIds: response.sourceCueIds,
              bridgeWords: response.bridgeWords,
              servedModel: response.servedModel,
              providerMode: response.providerMode,
              meta: response.meta,
              validatorDetail: null,
            },
          });
        } else {
          dispatch({
            type: 'BRIDGE_RESOLVED',
            requestId: activeRequestId,
            now: receivedAt,
            result: {
              ok: false,
              requestId: response.requestId,
              reason: response.reason,
              servedModel: response.servedModel ?? null,
              providerMode: response.providerMode,
              meta: response.meta,
              validatorDetail: response.validatorDetail ?? null,
            },
          });
        }
      })
      .catch((error: unknown) => {
        if (disposed) {
          return;
        }
        const receivedAt = browserClock.now();
        if (timedOut) {
          dispatch({
            type: 'CUT_TIMEOUT',
            requestId: activeRequestId,
            now: receivedAt,
          });
          return;
        }
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        dispatch({
          type: 'BRIDGE_RESOLVED',
          requestId: activeRequestId,
          now: receivedAt,
          result: {
            ok: false,
            requestId: activeRequestId,
            reason: 'server_unavailable',
            providerMode: state.providerStatus.providerMode,
          },
        });
      })
      .finally(() => {
        window.clearTimeout(timeout);
      });

    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [activeRequestId]);

  useEffect(() => {
    if (previousCoarse.current === coarse) {
      return;
    }
    previousCoarse.current = coarse;
    if (coarse === 'run' || coarse === 'rehearsal') {
      stageRef.current?.focus();
    } else if (coarse === 'finished') {
      finishRef.current?.focus();
    } else {
      startButtonRef.current?.focus();
    }
  }, [coarse]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (isTypingTarget(event.target)) {
        return;
      }
      const key = event.key;
      const interactive = isInteractiveTarget(event.target);

      if (state.run && state.run.phase !== 'finished') {
        if (key === 'Escape') {
          event.preventDefault();
          dispatch({ type: 'BACK_TO_SETUP' });
          return;
        }
        if (key === 'c' || key === 'C') {
          event.preventDefault();
          dispatch({ type: 'START_CUT', now: browserClock.now() });
          return;
        }
        if (
          (key === ' ' || key === 'Enter' || key === 'ArrowRight') &&
          !interactive
        ) {
          event.preventDefault();
          dispatch({ type: 'ADVANCE', now: browserClock.now() });
        }
        return;
      }

      if (state.rehearsal) {
        if (key === 'Escape') {
          event.preventDefault();
          dispatch({ type: 'EXIT_REHEARSAL' });
          return;
        }
        if (
          (key === ' ' || key === 'Enter' || key === 'ArrowRight') &&
          !interactive
        ) {
          event.preventDefault();
          dispatch({ type: 'REHEARSAL_NEXT', now: browserClock.now() });
        }
        return;
      }

      if (state.run?.phase === 'finished') {
        if (key === 'Escape') {
          event.preventDefault();
          dispatch({ type: 'BACK_TO_SETUP' });
        }
        return;
      }

      if (key === 'm' || key === 'M') {
        event.preventDefault();
        dispatch({
          type: 'SET_MODE',
          mode: state.mode === 'prepared' ? 'adapt' : 'prepared',
        });
      } else if (key === 'r' || key === 'R') {
        event.preventDefault();
        dispatch({ type: 'START_RUN', now: browserClock.now() });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [state.run, state.rehearsal, state.mode]);

  return (
    <div className="app-shell">
      <Header status={state.providerStatus} />

      {state.error ? (
        <div className="error-banner" role="alert" data-testid="error-banner">
          <span>{state.error}</span>
          <button
            type="button"
            className="ghost-button"
            onClick={() => dispatch({ type: 'DISMISS_ERROR' })}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <main className="workspace">
        <div className="stage-column">
          {coarse === 'setup' ? (
            <SetupStage
              state={state}
              dispatch={dispatch}
              scriptRef={scriptRef as RefObject<HTMLTextAreaElement | null>}
              startButtonRef={
                startButtonRef as RefObject<HTMLButtonElement | null>
              }
            />
          ) : null}
          {coarse === 'rehearsal' ? (
            <RehearsalStage
              state={state}
              dispatch={dispatch}
              stageRef={stageRef as RefObject<HTMLElement | null>}
            />
          ) : null}
          {coarse === 'run' || coarse === 'finished' ? (
            <RunStage
              state={state}
              dispatch={dispatch}
              stageRef={stageRef as RefObject<HTMLElement | null>}
              finishRef={finishRef as RefObject<HTMLHeadingElement | null>}
            />
          ) : null}
        </div>

        <aside className="sidebar" aria-label="Run controls and telemetry">
          {coarse === 'setup' || coarse === 'rehearsal' ? (
            <SetupSidebar state={state} dispatch={dispatch} />
          ) : (
            <RunSidebar state={state} dispatch={dispatch} nowMs={liveNow} />
          )}
        </aside>
      </main>

      <KeyHints mode={coarse} />
    </div>
  );
}
