import {
  CLOCK_SOURCE,
  CUT_DURATION_MS,
  DEFAULT_FALLBACK_WPM,
  DEFAULT_TRANSITION_MARGIN_MS,
  HISTORY_LIMIT,
  MAX_TRANSITION_MARGIN_MS,
  MIN_TRANSITION_MARGIN_MS,
  REQUEST_TIMEOUT_MS,
} from './constants';
import { computeBudgetAtCut, computeBudgetAtReady } from './budget';
import { bridgeMaxChars, validateBridgeCandidate } from './contracts';
import { clampFallbackWpm, computePaceStats } from './pace';
import { breakScriptIntoCues } from './sentences';
import { SAMPLE_SCRIPT } from './sampleScript';
import type {
  AppAction,
  AppState,
  Cue,
  CutState,
  FallbackReason,
  PaceSample,
  ProviderMode,
  ProviderStatus,
  RunMode,
  RunState,
  RunTelemetry,
  RunView,
  StagedOutcome,
} from './types';
import { countWords } from './words';

export const DEFAULT_PROVIDER_STATUS: ProviderStatus = {
  providerMode: 'test',
  providerLabel: 'TEST / REPLAY',
  network: false,
  liveAvailable: false,
  model: null,
  requestTimeoutMs: REQUEST_TIMEOUT_MS,
  liveApprovalRequired: true,
};

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

function scopedId(prefix: string, kind: string, id: number): string {
  return prefix ? `${kind}-${prefix}-${id}` : `${kind}-${id}`;
}

function addUnique(values: string[], value: string): string[] {
  return values.includes(value) ? values : [...values, value];
}

function getClosingCue(cues: Cue[], closingCueId: string): Cue | undefined {
  return cues.find((cue) => cue.id === closingCueId);
}

function getSourceCues(cues: Cue[], closingCueId: string): Cue[] {
  return cues.filter((cue) => cue.id !== closingCueId);
}

function getPresentationCues(state: AppState): Cue[] {
  const closing = getClosingCue(state.cues, state.closingCueId);
  const source = getSourceCues(state.cues, state.closingCueId);
  return closing ? [...source, closing] : source;
}

function closingView(run: Pick<RunState, 'closingCueId' | 'closingText'>): RunView {
  return {
    kind: 'closing',
    cueId: run.closingCueId,
    text: run.closingText,
    label: 'Locked close',
  };
}

function sourceView(run: Pick<RunState, 'sourceCues'>, cue: Cue): RunView {
  const index = run.sourceCues.findIndex((candidate) => candidate.id === cue.id);
  return {
    kind: 'source',
    cueId: cue.id,
    text: cue.text,
    label: `Cue ${index + 1} of ${run.sourceCues.length}`,
  };
}

function remainingCuesAfterFrozen(run: RunState, cut: CutState): Cue[] {
  const frozenIndex = run.sourceCues.findIndex((cue) => cue.id === cut.frozenCueId);
  const covered = new Set(run.coveredCueIds);
  return run.sourceCues
    .slice(frozenIndex + 1)
    .filter((cue) => !covered.has(cue.id));
}

function providerLabel(mode: ProviderMode, fallback: string): string {
  if (mode === 'live') {
    return 'LIVE · FIREWORKS';
  }
  if (mode === 'replay') {
    return 'REPLAY / TEST';
  }
  return fallback || 'TEST / REPLAY';
}

function makeTelemetry(input: {
  runId: string;
  now: number;
  mode: RunMode;
  providerStatus: ProviderStatus;
  sourceCues: Cue[];
  closingCueId: string;
  closingWords: number;
  fallbackWpm: number;
  paceWpm: number;
  paceStats: RunTelemetry['paceStats'];
  transitionMarginMs: number;
  cutDurationMs: number;
  startCueId: string;
}): RunTelemetry {
  return {
    runId: input.runId,
    mode: input.mode,
    providerMode: input.providerStatus.providerMode,
    providerLabel: input.providerStatus.providerLabel,
    clockSource: CLOCK_SOURCE,
    runStartedAt: input.now,
    decision: 'pending',
    fallbackReason: null,
    overrun: false,
    startCueId: input.startCueId,
    sourceCueIds: input.sourceCues.map((cue) => cue.id),
    closingCueId: input.closingCueId,
    closingWords: input.closingWords,
    fallbackWpm: input.fallbackWpm,
    paceWpm: input.paceWpm,
    paceStats: input.paceStats,
    cutDurationMs: input.cutDurationMs,
    transitionMarginMs: input.transitionMarginMs,
    cutStartedAt: null,
    cutId: null,
    frozenCueId: null,
    frozenCueWords: null,
    cutEstimate: null,
    readyAt: null,
    readyBudget: null,
    remainingCueIdsAtReady: [],
    coveredCueIdsAtReady: [],
    requestId: null,
    requestedAt: null,
    validatedAt: null,
    elapsedCutToValidatedMs: null,
    servedModel: null,
    deadlineMarginAtReadyMs: null,
    deadlineMarginAtValidatedMs: null,
    nextAdvanceAt: null,
    nextAdvanceMarginMs: null,
    estimatedBridgeReadMs: null,
    estimatedClosingReadMs: input.paceWpm > 0 ? (input.closingWords / input.paceWpm) * 60_000 : 0,
    bridgeWords: null,
    bridgeSourceCueIds: [],
    httpStatus: null,
    finishReason: null,
    providerDurationMs: null,
    usage: null,
    validatorDetail: null,
    ignoredRequestIds: [],
    finishedAt: null,
  };
}

export function createInitialState(
  providerStatus?: ProviderStatus,
  idPrefix = '',
): AppState {
  const cues = breakScriptIntoCues(SAMPLE_SCRIPT);
  const closingCueId = cues[cues.length - 1]?.id ?? '';
  const sourceCues = getSourceCues(cues, closingCueId);
  const startCueId = sourceCues[0]?.id ?? '';

  return {
    scriptText: SAMPLE_SCRIPT,
    scriptDirty: false,
    cues,
    closingCueId,
    fallbackWpm: DEFAULT_FALLBACK_WPM,
    transitionMarginMs: DEFAULT_TRANSITION_MARGIN_MS,
    mode: 'adapt',
    startCueId,
    paceSamples: [],
    rehearsal: null,
    run: null,
    runHistory: [],
    providerStatus: providerStatus ?? DEFAULT_PROVIDER_STATUS,
    testScenario: 'ok',
    idPrefix,
    nextId: 1,
    error: null,
  };
}

function breakScript(state: AppState): AppState {
  const nextCues = breakScriptIntoCues(state.scriptText);
  if (nextCues.length === 0) {
    return {
      ...state,
      error: 'Paste a script with at least one sentence, then break it into cues.',
    };
  }

  const previousClosingIndex = state.cues.findIndex(
    (cue) => cue.id === state.closingCueId,
  );
  const nextClosingCueId =
    nextCues[previousClosingIndex]?.id ?? nextCues[nextCues.length - 1]?.id ?? '';
  const nextSourceCues = getSourceCues(nextCues, nextClosingCueId);

  return {
    ...state,
    scriptDirty: false,
    cues: nextCues,
    closingCueId: nextClosingCueId,
    startCueId: nextSourceCues[0]?.id ?? '',
    paceSamples: [],
    rehearsal: null,
    run: null,
    error:
      nextCues.length < 2
        ? 'Add at least two cues: one source cue and one locked close.'
        : null,
  };
}

function startRehearsal(state: AppState, now: number): AppState {
  if (state.scriptDirty) {
    return {
      ...state,
      error: 'Break the script into cues before rehearsing pace.',
    };
  }
  const closing = getClosingCue(state.cues, state.closingCueId);
  if (!closing || getSourceCues(state.cues, state.closingCueId).length === 0) {
    return {
      ...state,
      error: 'Add at least two cues: one source cue and one locked close.',
    };
  }
  return {
    ...state,
    paceSamples: [],
    rehearsal: {
      startedAt: now,
      lastCompletedAt: now,
      cueIndex: 0,
    },
    run: null,
    error: null,
  };
}

function rehearsalNext(state: AppState, now: number): AppState {
  if (!state.rehearsal) {
    return state;
  }
  const cues = getPresentationCues(state);
  const cue = cues[state.rehearsal.cueIndex];
  if (!cue) {
    return { ...state, rehearsal: null };
  }

  const sample: PaceSample = {
    cueId: cue.id,
    words: countWords(cue.text),
    elapsedMs: Math.max(0, now - state.rehearsal.lastCompletedAt),
  };
  const paceSamples = [...state.paceSamples, sample];
  const nextIndex = state.rehearsal.cueIndex + 1;

  return {
    ...state,
    paceSamples,
    rehearsal:
      nextIndex >= cues.length
        ? null
        : {
            ...state.rehearsal,
            cueIndex: nextIndex,
            lastCompletedAt: now,
          },
  };
}

function startRun(state: AppState, now: number): AppState {
  if (state.run) {
    return state;
  }
  if (state.scriptDirty) {
    return {
      ...state,
      error: 'Break the script into cues before starting a run.',
    };
  }

  const closing = getClosingCue(state.cues, state.closingCueId);
  const sourceCues = getSourceCues(state.cues, state.closingCueId);
  if (!closing || sourceCues.length === 0) {
    return {
      ...state,
      error: 'Add at least two cues: one source cue and one locked close.',
    };
  }

  const startCue = sourceCues.find((cue) => cue.id === state.startCueId) ?? sourceCues[0];
  if (!startCue) {
    return {
      ...state,
      error: 'Choose a starting cue before running.',
    };
  }

  const paceStats = computePaceStats(state.paceSamples, state.fallbackWpm);
  const paceWpm = paceStats.estimateWpm;
  const startIndex = sourceCues.findIndex((cue) => cue.id === startCue.id);
  const coveredCueIds = sourceCues.slice(0, startIndex).map((cue) => cue.id);
  const runId = scopedId(state.idPrefix, 'run', state.nextId);
  const closingWords = countWords(closing.text);
  const view = sourceView({ sourceCues }, startCue);
  const telemetry = makeTelemetry({
    runId,
    now,
    mode: state.mode,
    providerStatus: state.providerStatus,
    sourceCues,
    closingCueId: closing.id,
    closingWords,
    fallbackWpm: state.fallbackWpm,
    paceWpm,
    paceStats,
    transitionMarginMs: state.transitionMarginMs,
    cutDurationMs: CUT_DURATION_MS,
    startCueId: startCue.id,
  });

  const run: RunState = {
    runId,
    mode: state.mode,
    cues: state.cues.map((cue) => ({ ...cue })),
    closingCueId: closing.id,
    closingText: closing.text,
    closingWords,
    sourceCues: sourceCues.map((cue) => ({ ...cue })),
    startCueId: startCue.id,
    coveredCueIds,
    currentSourceCueId: startCue.id,
    view,
    phase: 'presenting',
    paceWpm,
    paceStats,
    fallbackWpm: state.fallbackWpm,
    transitionMarginMs: state.transitionMarginMs,
    cutDurationMs: CUT_DURATION_MS,
    cut: null,
    staged: null,
    activeRequestId: null,
    telemetry,
  };

  return {
    ...state,
    run,
    rehearsal: null,
    nextId: state.nextId + 1,
    error: null,
  };
}

function startCut(state: AppState, now: number): AppState {
  const run = state.run;
  if (!run || run.phase !== 'presenting' || !run.currentSourceCueId) {
    return state;
  }

  const frozenCue = run.sourceCues.find(
    (cue) => cue.id === run.currentSourceCueId,
  );
  if (!frozenCue) {
    return state;
  }

  const frozenIndex = run.sourceCues.findIndex((cue) => cue.id === frozenCue.id);
  const covered = new Set(run.coveredCueIds);
  const remainingSourceCueIdsAtCut = run.sourceCues
    .slice(frozenIndex + 1)
    .filter((cue) => !covered.has(cue.id))
    .map((cue) => cue.id);
  const cutEstimate = computeBudgetAtCut({
    remainingTimeMs: run.cutDurationMs,
    currentCueWords: countWords(frozenCue.text),
    closingWords: run.closingWords,
    paceWpm: run.paceWpm,
    transitionMarginMs: run.transitionMarginMs,
  });
  const cutId = scopedId(state.idPrefix, 'cut', state.nextId);
  let nextId = state.nextId + 1;

  let requestId: string | null = null;
  let requestedAt: number | null = null;
  let requestBudgetWords: number | null = null;
  let noRequestReason: FallbackReason | null = null;
  let activeRequestId: string | null = null;

  if (run.mode === 'adapt') {
    if (cutEstimate.overrun) {
      noRequestReason = 'overrun';
    } else if (cutEstimate.bridgeWords <= 0) {
      noRequestReason = 'no_budget';
    } else if (remainingSourceCueIdsAtCut.length === 0) {
      noRequestReason = 'no_remaining_cues';
    } else {
      requestId = scopedId(state.idPrefix, 'req', nextId);
      nextId += 1;
      requestedAt = now;
      requestBudgetWords = cutEstimate.bridgeWords;
      activeRequestId = requestId;
    }
  }

  const cut: CutState = {
    id: cutId,
    startedAt: now,
    deadlineAt: now + run.cutDurationMs,
    durationMs: run.cutDurationMs,
    frozenCueId: frozenCue.id,
    frozenCueText: frozenCue.text,
    remainingSourceCueIdsAtCut,
    cutEstimate,
    noRequestReason,
    requestBudgetWords,
    readyAt: null,
    readyBudget: null,
    remainingSourceCueIdsAtReady: [],
    requestId,
    requestedAt,
    validatedAt: null,
    failedAt: null,
    nextAdvanceAt: null,
    ignoredRequestIds: [],
  };

  return {
    ...state,
    nextId,
    run: {
      ...run,
      phase: 'cut-reading',
      cut,
      staged: null,
      activeRequestId,
      telemetry: {
        ...run.telemetry,
        cutStartedAt: now,
        cutId,
        frozenCueId: frozenCue.id,
        frozenCueWords: countWords(frozenCue.text),
        cutEstimate,
        requestId,
        requestedAt,
        decision: 'pending',
        fallbackReason: null,
      },
    },
  };
}

function preparedOutcome(
  state: AppState,
  run: RunState,
  cut: CutState,
  baseTelemetry: RunTelemetry,
  outcome: {
    decision: 'prepared_mode' | 'fallback' | 'overrun';
    reason: FallbackReason | null;
    overrun: boolean;
  },
  now: number,
): AppState {
  const ignoredRequestIds = run.activeRequestId
    ? addUnique(cut.ignoredRequestIds, run.activeRequestId)
    : cut.ignoredRequestIds;
  const finalCut =
    ignoredRequestIds === cut.ignoredRequestIds
      ? cut
      : { ...cut, ignoredRequestIds, failedAt: now };

  return {
    ...state,
    run: {
      ...run,
      coveredCueIds: baseTelemetry.coveredCueIdsAtReady,
      cut: finalCut,
      staged: null,
      activeRequestId: null,
      phase: 'closing',
      view: closingView(run),
      telemetry: {
        ...baseTelemetry,
        decision: outcome.decision,
        fallbackReason: outcome.reason,
        overrun: outcome.overrun,
        ignoredRequestIds,
      },
    },
  };
}

function resolveCutReady(
  state: AppState,
  run: RunState,
  cut: CutState,
  now: number,
): AppState {
  const coveredCueIds = addUnique(run.coveredCueIds, cut.frozenCueId);
  const remainingTimeMs = Math.max(0, cut.deadlineAt - now);
  const readyBudget = computeBudgetAtReady({
    remainingTimeMs,
    closingWords: run.closingWords,
    paceWpm: run.paceWpm,
    transitionMarginMs: run.transitionMarginMs,
  });
  const nextRunSnapshot: RunState = { ...run, coveredCueIds };
  const remainingCues = remainingCuesAfterFrozen(nextRunSnapshot, cut);
  const remainingCueIdsAtReady = remainingCues.map((cue) => cue.id);
  const baseCut: CutState = {
    ...cut,
    readyAt: now,
    readyBudget,
    remainingSourceCueIdsAtReady: remainingCueIdsAtReady,
    nextAdvanceAt: now,
  };
  const baseTelemetry: RunTelemetry = {
    ...run.telemetry,
    readyAt: now,
    readyBudget,
    remainingCueIdsAtReady,
    coveredCueIdsAtReady: coveredCueIds,
    deadlineMarginAtReadyMs: cut.deadlineAt - now,
    nextAdvanceAt: now,
    nextAdvanceMarginMs: cut.deadlineAt - now,
  };

  if (readyBudget.overrun) {
    return preparedOutcome(
      state,
      run,
      baseCut,
      baseTelemetry,
      { decision: 'overrun', reason: 'overrun', overrun: true },
      now,
    );
  }

  if (run.mode === 'prepared' && !run.staged) {
    return preparedOutcome(
      state,
      run,
      baseCut,
      baseTelemetry,
      { decision: 'prepared_mode', reason: null, overrun: false },
      now,
    );
  }

  if (run.staged?.kind === 'bridge') {
    if (readyBudget.bridgeWords <= 0) {
      return preparedOutcome(
        state,
        run,
        baseCut,
        baseTelemetry,
        { decision: 'fallback', reason: 'no_budget', overrun: false },
        now,
      );
    }
    const candidate = validateBridgeCandidate(
      {
        bridge: run.staged.text,
        sourceCueIds: run.staged.sourceCueIds,
      },
      remainingCues,
      readyBudget.bridgeWords,
      bridgeMaxChars(readyBudget.bridgeWords),
    );
    if (candidate.ok) {
      const estimatedBridgeReadMs =
        run.paceWpm > 0
          ? roundOne((candidate.bridgeWords / run.paceWpm) * 60_000)
          : 0;
      return {
        ...state,
        run: {
          ...run,
          coveredCueIds,
          cut: baseCut,
          staged: null,
          activeRequestId: null,
          phase: 'bridge',
          view: {
            kind: 'bridge',
            cueId: null,
            text: candidate.bridge,
            label: 'Adapted bridge',
          },
          telemetry: {
            ...baseTelemetry,
            decision: 'adapted',
            fallbackReason: null,
            bridgeWords: candidate.bridgeWords,
            bridgeSourceCueIds: candidate.sourceCueIds,
            estimatedBridgeReadMs,
            servedModel: run.staged.servedModel,
            providerMode: run.staged.providerMode,
            providerLabel: providerLabel(
              run.staged.providerMode,
              baseTelemetry.providerLabel,
            ),
          },
        },
      };
    }
    return preparedOutcome(
      state,
      run,
      baseCut,
      baseTelemetry,
      {
        decision: 'fallback',
        reason:
          readyBudget.bridgeWords <= 0 ? 'no_budget' : 'over_budget',
        overrun: false,
      },
      now,
    );
  }

  if (run.staged?.kind === 'prepared') {
    if (run.staged.decision === 'prepared_mode') {
      return preparedOutcome(
        state,
        run,
        baseCut,
        baseTelemetry,
        { decision: 'prepared_mode', reason: null, overrun: false },
        now,
      );
    }
    return preparedOutcome(
      state,
      run,
      baseCut,
      baseTelemetry,
      {
        decision: 'fallback',
        reason:
          run.staged.reason === 'overrun'
            ? 'no_budget'
            : (run.staged.reason ?? 'no_budget'),
        overrun: false,
      },
      now,
    );
  }

  if (readyBudget.bridgeWords <= 0) {
    return preparedOutcome(
      state,
      run,
      baseCut,
      baseTelemetry,
      { decision: 'fallback', reason: 'no_budget', overrun: false },
      now,
    );
  }

  if (cut.noRequestReason) {
    return preparedOutcome(
      state,
      run,
      baseCut,
      baseTelemetry,
      {
        decision: 'fallback',
        reason:
          cut.noRequestReason === 'no_remaining_cues'
            ? 'no_remaining_cues'
            : 'no_budget',
        overrun: false,
      },
      now,
    );
  }

  if (run.activeRequestId) {
    return preparedOutcome(
      state,
      run,
      baseCut,
      baseTelemetry,
      { decision: 'fallback', reason: 'early_advance', overrun: false },
      now,
    );
  }

  return preparedOutcome(
    state,
    run,
    baseCut,
    baseTelemetry,
    { decision: 'fallback', reason: 'no_budget', overrun: false },
    now,
  );
}

function advanceRun(state: AppState, now: number): AppState {
  const run = state.run;
  if (!run || run.phase === 'finished') {
    return state;
  }

  switch (run.phase) {
    case 'presenting': {
      if (!run.currentSourceCueId) {
        return state;
      }
      const coveredCueIds = addUnique(run.coveredCueIds, run.currentSourceCueId);
      const currentIndex = run.sourceCues.findIndex(
        (cue) => cue.id === run.currentSourceCueId,
      );
      const nextCue = run.sourceCues
        .slice(currentIndex + 1)
        .find((cue) => !coveredCueIds.includes(cue.id));

      if (nextCue) {
        return {
          ...state,
          run: {
            ...run,
            coveredCueIds,
            currentSourceCueId: nextCue.id,
            view: sourceView(run, nextCue),
          },
        };
      }

      return {
        ...state,
        run: {
          ...run,
          coveredCueIds,
          currentSourceCueId: null,
          view: closingView(run),
          phase: 'closing',
        },
      };
    }

    case 'cut-reading': {
      if (!run.cut) {
        return state;
      }
      return resolveCutReady(state, run, run.cut, now);
    }

    case 'bridge': {
      return {
        ...state,
        run: {
          ...run,
          phase: 'closing',
          view: closingView(run),
        },
      };
    }

    case 'closing': {
      const finishedTelemetry: RunTelemetry = {
        ...run.telemetry,
        decision:
          run.telemetry.cutStartedAt === null
            ? 'normal_complete'
            : run.telemetry.decision,
        finishedAt: now,
      };
      return {
        ...state,
        runHistory: [...state.runHistory, finishedTelemetry].slice(-HISTORY_LIMIT),
        run: {
          ...run,
          phase: 'finished',
          activeRequestId: null,
          staged: null,
          telemetry: finishedTelemetry,
        },
      };
    }

    default:
      return state;
  }
}

function cutTimeout(state: AppState, requestId: string, now: number): AppState {
  const run = state.run;
  if (
    !run ||
    run.phase !== 'cut-reading' ||
    run.activeRequestId !== requestId ||
    !run.cut
  ) {
    return state;
  }
  const ignoredRequestIds = addUnique(run.cut.ignoredRequestIds, requestId);
  const staged: StagedOutcome = {
    kind: 'prepared',
    reason: 'timeout',
    decision: 'fallback',
    overrun: false,
    decidedAt: now,
  };
  return {
    ...state,
    run: {
      ...run,
      cut: {
        ...run.cut,
        failedAt: now,
        ignoredRequestIds,
      },
      activeRequestId: null,
      staged,
      telemetry: {
        ...run.telemetry,
        fallbackReason: 'timeout',
        ignoredRequestIds,
      },
    },
  };
}

function bridgeResolved(
  state: AppState,
  action: Extract<AppAction, { type: 'BRIDGE_RESOLVED' }>,
): AppState {
  const run = state.run;
  const { requestId, result, now } = action;
  if (
    !run ||
    run.phase !== 'cut-reading' ||
    run.activeRequestId !== requestId ||
    run.cut?.requestId !== requestId
  ) {
    return state;
  }

  const cut = run.cut;
  const remainingCues = remainingCuesAfterFrozen(run, cut);
  const budgetWords = cut.requestBudgetWords ?? cut.cutEstimate.bridgeWords;

  if (now >= cut.deadlineAt) {
    const ignoredRequestIds = addUnique(cut.ignoredRequestIds, requestId);
    const staged: StagedOutcome = {
      kind: 'prepared',
      reason: 'timeout',
      decision: 'fallback',
      overrun: false,
      decidedAt: now,
    };
    return {
      ...state,
      run: {
        ...run,
        cut: {
          ...cut,
          failedAt: now,
          ignoredRequestIds,
        },
        activeRequestId: null,
        staged,
        telemetry: {
          ...run.telemetry,
          fallbackReason: 'timeout',
          ignoredRequestIds,
        },
      },
    };
  }

  const candidate = result.ok
    ? validateBridgeCandidate(
        { bridge: result.bridge, sourceCueIds: result.sourceCueIds },
        remainingCues,
        budgetWords,
        bridgeMaxChars(Math.max(budgetWords, 1)),
      )
    : null;

  if (result.ok && candidate?.ok) {
    const staged: StagedOutcome = {
      kind: 'bridge',
      text: candidate.bridge,
      words: candidate.bridgeWords,
      sourceCueIds: candidate.sourceCueIds,
      servedModel: result.servedModel,
      providerMode: result.providerMode,
      validatedAt: now,
    };
    const providerMode = result.providerMode;
    const estimatedBridgeReadMs =
      run.paceWpm > 0
        ? roundOne((candidate.bridgeWords / run.paceWpm) * 60_000)
        : 0;
    return {
      ...state,
      run: {
        ...run,
        cut: { ...cut, validatedAt: now },
        activeRequestId: null,
        staged,
        telemetry: {
          ...run.telemetry,
          validatedAt: now,
          elapsedCutToValidatedMs: roundOne(now - cut.startedAt),
          servedModel: result.servedModel,
          providerMode,
          providerLabel: providerLabel(providerMode, run.telemetry.providerLabel),
          deadlineMarginAtValidatedMs: cut.deadlineAt - now,
          estimatedBridgeReadMs,
          bridgeWords: candidate.bridgeWords,
          bridgeSourceCueIds: candidate.sourceCueIds,
          httpStatus: result.meta?.httpStatus ?? null,
          finishReason: result.meta?.finishReason ?? null,
          providerDurationMs: result.meta?.durationMs ?? null,
          usage: result.meta?.usage ?? null,
          validatorDetail: null,
          fallbackReason: null,
        },
      },
    };
  }

  const reason: FallbackReason = result.ok
    ? candidate && !candidate.ok
      ? candidate.reason
      : 'invalid_schema'
    : result.reason;
  const ignoredRequestIds = addUnique(cut.ignoredRequestIds, requestId);
  const staged: StagedOutcome = {
    kind: 'prepared',
    reason,
    decision: 'fallback',
    overrun: false,
    decidedAt: now,
  };
  const providerMode = result.providerMode ?? run.telemetry.providerMode;

  return {
    ...state,
    run: {
      ...run,
      cut: {
        ...cut,
        failedAt: now,
        ignoredRequestIds,
      },
      activeRequestId: null,
      staged,
      telemetry: {
        ...run.telemetry,
        providerMode,
        providerLabel: providerLabel(providerMode, run.telemetry.providerLabel),
        fallbackReason: reason,
        servedModel: result.servedModel ?? null,
        httpStatus: result.meta?.httpStatus ?? null,
        finishReason: result.meta?.finishReason ?? null,
        providerDurationMs: result.meta?.durationMs ?? null,
        usage: result.meta?.usage ?? null,
        validatorDetail: result.validatorDetail ?? null,
        ignoredRequestIds,
      },
    },
  };
}

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'SET_SCRIPT_TEXT':
      return {
        ...state,
        scriptText: action.text,
        scriptDirty: true,
        run: null,
        rehearsal: null,
        error: null,
      };

    case 'BREAK_SCRIPT':
      return breakScript(state);

    case 'LOAD_SAMPLE':
      return {
        ...breakScript({
          ...state,
          scriptText: SAMPLE_SCRIPT,
          closingCueId: '',
          cues: [],
        }),
        runHistory: [],
      };

    case 'LOCK_CLOSING': {
      const nextClosing = getClosingCue(state.cues, action.cueId);
      if (!nextClosing) {
        return state;
      }
      const sourceCues = getSourceCues(state.cues, action.cueId);
      const nextStartCueId = sourceCues.some((cue) => cue.id === state.startCueId)
        ? state.startCueId
        : (sourceCues[0]?.id ?? '');
      return {
        ...state,
        closingCueId: action.cueId,
        startCueId: nextStartCueId,
        run: null,
        rehearsal: null,
        error:
          sourceCues.length === 0
            ? 'Add at least two cues: one source cue and one locked close.'
            : null,
      };
    }

    case 'SET_MODE':
      return state.run ? state : { ...state, mode: action.mode, error: null };

    case 'SET_FALLBACK_WPM':
      return {
        ...state,
        fallbackWpm: clampFallbackWpm(action.value),
        run: null,
        error: null,
      };

    case 'SET_TRANSITION_MARGIN_MS':
      return {
        ...state,
        transitionMarginMs: Math.min(
          MAX_TRANSITION_MARGIN_MS,
          Math.max(MIN_TRANSITION_MARGIN_MS, Math.round(action.value)),
        ),
        run: null,
        error: null,
      };

    case 'SET_START_CUE': {
      const isSourceCue = getSourceCues(state.cues, state.closingCueId).some(
        (cue) => cue.id === action.cueId,
      );
      return isSourceCue
        ? {
            ...state,
            startCueId: action.cueId,
            run: null,
            rehearsal: null,
            error: null,
          }
        : state;
    }

    case 'SET_TEST_SCENARIO':
      return { ...state, testScenario: action.scenario };

    case 'SET_PROVIDER_STATUS':
      return { ...state, providerStatus: action.status };

    case 'CLEAR_PACE_SAMPLES':
      return {
        ...state,
        paceSamples: [],
        rehearsal: null,
        run: null,
        error: null,
      };

    case 'START_REHEARSAL':
      return startRehearsal(state, action.now);

    case 'REHEARSAL_NEXT':
      return rehearsalNext(state, action.now);

    case 'EXIT_REHEARSAL':
      return { ...state, rehearsal: null };

    case 'START_RUN':
      return startRun(state, action.now);

    case 'START_CUT':
      return startCut(state, action.now);

    case 'ADVANCE':
      return advanceRun(state, action.now);

    case 'CUT_TIMEOUT':
      return cutTimeout(state, action.requestId, action.now);

    case 'BRIDGE_RESOLVED':
      return bridgeResolved(state, action);

    case 'BACK_TO_SETUP':
      return { ...state, run: null, rehearsal: null, error: null };

    case 'PAIR_PREPARE': {
      if (!state.run || state.run.phase !== 'finished') {
        return state;
      }
      return {
        ...state,
        mode: state.run.mode === 'prepared' ? 'adapt' : 'prepared',
        run: null,
        rehearsal: null,
        error: null,
      };
    }

    case 'DISMISS_ERROR':
      return { ...state, error: null };

    default:
      return state;
  }
}
