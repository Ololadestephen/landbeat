import { CLOCK_SOURCE } from './constants';

export type RunMode = 'prepared' | 'adapt';
export type ProviderMode = 'test' | 'replay' | 'live';
export type LiveFinishReason =
  | 'stop'
  | 'length'
  | 'content_filter'
  | 'tool_calls'
  | 'function_call'
  | null;
export type NumericUsage = {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
};
export type ProviderCallMeta = {
  httpStatus: number | null;
  servedModel: string | null;
  finishReason: LiveFinishReason;
  durationMs: number;
  usage: NumericUsage | null;
};
export type RunPhase =
  | 'presenting'
  | 'cut-reading'
  | 'bridge'
  | 'closing'
  | 'finished';

export type Cue = {
  id: string;
  text: string;
};

export type PaceSample = {
  cueId: string;
  words: number;
  elapsedMs: number;
};

export type PaceStats = {
  estimateWpm: number;
  fallbackWpm: number;
  cleanSamples: number;
  pauseSamples: number;
  outlierSamples: number;
  medianWpm: number | null;
  lowerBoundWpm: number;
  upperBoundWpm: number;
  usedFallback: boolean;
};

export type BudgetAtCut = {
  remainingTimeMs: number;
  currentCueTimeMs: number;
  transitionMarginMs: number;
  availableWords: number;
  closingWords: number;
  bridgeWords: number;
  overrun: boolean;
};

export type BudgetAtReady = {
  remainingTimeMs: number;
  transitionMarginMs: number;
  availableWords: number;
  closingWords: number;
  bridgeWords: number;
  overrun: boolean;
};

export type FallbackReason =
  | 'no_budget'
  | 'overrun'
  | 'no_remaining_cues'
  | 'timeout'
  | 'provider_error'
  | 'invalid_schema'
  | 'envelope_invalid'
  | 'missing_content'
  | 'truncated_completion'
  | 'malformed_json'
  | 'validator_rejection'
  | 'over_budget'
  | 'ungrounded_output'
  | 'empty_output'
  | 'early_advance'
  | 'stale_response'
  | 'aborted'
  | 'duplicate_request'
  | 'server_unavailable'
  | 'live_not_approved';

export type Decision =
  | 'pending'
  | 'prepared_mode'
  | 'fallback'
  | 'overrun'
  | 'adapted'
  | 'normal_complete';

export type ClosingSource = 'normal' | 'prepared' | 'adapted' | 'overrun';

export type StagedOutcome =
  | {
      kind: 'bridge';
      text: string;
      words: number;
      sourceCueIds: string[];
      servedModel: string | null;
      providerMode: ProviderMode;
      validatedAt: number;
    }
  | {
      kind: 'prepared';
      reason: FallbackReason | null;
      decision: 'prepared_mode' | 'fallback' | 'overrun';
      overrun: boolean;
      decidedAt: number;
    };

export type RunView = {
  kind: 'source' | 'bridge' | 'closing';
  cueId: string | null;
  text: string;
  label: string;
};

export type CutState = {
  id: string;
  startedAt: number;
  deadlineAt: number;
  durationMs: number;
  frozenCueId: string;
  frozenCueText: string;
  remainingSourceCueIdsAtCut: string[];
  cutEstimate: BudgetAtCut;
  noRequestReason: FallbackReason | null;
  requestBudgetWords: number | null;
  readyAt: number | null;
  readyBudget: BudgetAtReady | null;
  remainingSourceCueIdsAtReady: string[];
  requestId: string | null;
  requestedAt: number | null;
  validatedAt: number | null;
  failedAt: number | null;
  nextAdvanceAt: number | null;
  ignoredRequestIds: string[];
};

export type RunTelemetry = {
  runId: string;
  mode: RunMode;
  providerMode: ProviderMode;
  providerLabel: string;
  clockSource: typeof CLOCK_SOURCE;
  runStartedAt: number;
  decision: Decision;
  fallbackReason: FallbackReason | null;
  overrun: boolean;
  startCueId: string;
  sourceCueIds: string[];
  closingCueId: string;
  closingWords: number;
  fallbackWpm: number;
  paceWpm: number;
  paceStats: PaceStats;
  cutDurationMs: number;
  transitionMarginMs: number;
  cutStartedAt: number | null;
  cutId: string | null;
  frozenCueId: string | null;
  frozenCueWords: number | null;
  cutEstimate: BudgetAtCut | null;
  readyAt: number | null;
  readyBudget: BudgetAtReady | null;
  remainingCueIdsAtReady: string[];
  coveredCueIdsAtReady: string[];
  requestId: string | null;
  requestedAt: number | null;
  validatedAt: number | null;
  elapsedCutToValidatedMs: number | null;
  servedModel: string | null;
  deadlineMarginAtReadyMs: number | null;
  deadlineMarginAtValidatedMs: number | null;
  nextAdvanceAt: number | null;
  nextAdvanceMarginMs: number | null;
  estimatedBridgeReadMs: number | null;
  estimatedClosingReadMs: number;
  bridgeWords: number | null;
  bridgeSourceCueIds: string[];
  httpStatus: number | null;
  finishReason: LiveFinishReason;
  providerDurationMs: number | null;
  usage: NumericUsage | null;
  validatorDetail: FallbackReason | null;
  ignoredRequestIds: string[];
  finishedAt: number | null;
};

export type RunState = {
  runId: string;
  mode: RunMode;
  cues: Cue[];
  closingCueId: string;
  closingText: string;
  closingWords: number;
  sourceCues: Cue[];
  startCueId: string;
  coveredCueIds: string[];
  currentSourceCueId: string | null;
  view: RunView;
  phase: RunPhase;
  paceWpm: number;
  paceStats: PaceStats;
  fallbackWpm: number;
  transitionMarginMs: number;
  cutDurationMs: number;
  cut: CutState | null;
  staged: StagedOutcome | null;
  activeRequestId: string | null;
  telemetry: RunTelemetry;
};

export type RehearsalState = {
  startedAt: number;
  lastCompletedAt: number;
  cueIndex: number;
};

export type ProviderStatus = {
  providerMode: ProviderMode;
  providerLabel: string;
  network: boolean;
  liveAvailable: boolean;
  model: string | null;
  requestTimeoutMs: number;
  liveApprovalRequired: boolean;
};

export type TestScenario =
  | 'ok'
  | 'slow'
  | 'provider_error'
  | 'invalid_schema'
  | 'ungrounded';

export type AppState = {
  scriptText: string;
  scriptDirty: boolean;
  cues: Cue[];
  closingCueId: string;
  fallbackWpm: number;
  transitionMarginMs: number;
  mode: RunMode;
  startCueId: string;
  paceSamples: PaceSample[];
  rehearsal: RehearsalState | null;
  run: RunState | null;
  runHistory: RunTelemetry[];
  providerStatus: ProviderStatus;
  testScenario: TestScenario;
  idPrefix: string;
  nextId: number;
  error: string | null;
};

export type AdaptRequest = {
  requestId: string;
  budgetWords: number;
  maxChars: number;
  paceWpm: number;
  transitionMarginMs: number;
  remainingCues: Cue[];
  coveredCueIds: string[];
  testScenario?: TestScenario;
};

export type AdaptSuccessResponse = {
  ok: true;
  requestId: string;
  bridge: string;
  sourceCueIds: string[];
  bridgeWords: number;
  servedModel: string | null;
  providerMode: ProviderMode;
  providerLabel: string;
  meta: ProviderCallMeta | null;
};

export type AdaptFailureResponse = {
  ok: false;
  requestId: string;
  reason: FallbackReason;
  servedModel?: string | null;
  providerMode: ProviderMode;
  providerLabel: string;
  meta: ProviderCallMeta | null;
  validatorDetail?: FallbackReason | null;
};

export type AdaptResponse = AdaptSuccessResponse | AdaptFailureResponse;

export type BridgeResolution =
  | {
      ok: true;
      requestId: string;
      bridge: string;
      sourceCueIds: string[];
      bridgeWords: number;
      servedModel: string | null;
      providerMode: ProviderMode;
      meta?: ProviderCallMeta | null;
      validatorDetail?: FallbackReason | null;
    }
  | {
      ok: false;
      requestId: string;
      reason: FallbackReason;
      servedModel?: string | null;
      providerMode?: ProviderMode;
      meta?: ProviderCallMeta | null;
      validatorDetail?: FallbackReason | null;
    };

export type AppAction =
  | { type: 'SET_SCRIPT_TEXT'; text: string }
  | { type: 'BREAK_SCRIPT' }
  | { type: 'LOAD_SAMPLE' }
  | { type: 'LOCK_CLOSING'; cueId: string }
  | { type: 'SET_MODE'; mode: RunMode }
  | { type: 'SET_FALLBACK_WPM'; value: number }
  | { type: 'SET_TRANSITION_MARGIN_MS'; value: number }
  | { type: 'SET_START_CUE'; cueId: string }
  | { type: 'SET_TEST_SCENARIO'; scenario: TestScenario }
  | { type: 'SET_PROVIDER_STATUS'; status: ProviderStatus }
  | { type: 'CLEAR_PACE_SAMPLES' }
  | { type: 'START_REHEARSAL'; now: number }
  | { type: 'REHEARSAL_NEXT'; now: number }
  | { type: 'EXIT_REHEARSAL' }
  | { type: 'START_RUN'; now: number }
  | { type: 'START_CUT'; now: number }
  | { type: 'ADVANCE'; now: number }
  | { type: 'CUT_TIMEOUT'; requestId: string; now: number }
  | { type: 'BRIDGE_RESOLVED'; requestId: string; now: number; result: BridgeResolution }
  | { type: 'BACK_TO_SETUP' }
  | { type: 'PAIR_PREPARE' }
  | { type: 'DISMISS_ERROR' };
