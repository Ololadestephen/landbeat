import {
  MAX_BRIDGE_CHARS,
  MAX_BUDGET_WORDS,
  MAX_COVERED_IDS,
  MAX_CUE_CHARS,
  MAX_REMAINING_CUES,
  MAX_SOURCE_CUE_IDS,
  MAX_TOTAL_CUE_CHARS,
  MIN_MAX_CHARS,
} from './constants';
import type {
  AdaptRequest,
  AdaptResponse,
  Cue,
  FallbackReason,
  ProviderMode,
  TestScenario,
} from './types';
import { countWords, normalizeWord, tokenizeWords } from './words';

const ID_PATTERN = /^[A-Za-z0-9_-]{1,48}$/u;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,96}$/u;
const TEST_SCENARIOS = new Set<TestScenario>([
  'ok',
  'slow',
  'provider_error',
  'invalid_schema',
  'ungrounded',
]);
const PROVIDER_MODES = new Set<ProviderMode>(['test', 'replay', 'live']);
const FINISH_REASONS = new Set(['stop', 'length', 'content_filter', 'tool_calls', 'function_call']);

const FAILURE_REASONS = new Set<FallbackReason>([
  'no_budget',
  'overrun',
  'no_remaining_cues',
  'timeout',
  'provider_error',
  'invalid_schema',
  'envelope_invalid',
  'missing_content',
  'truncated_completion',
  'malformed_json',
  'validator_rejection',
  'over_budget',
  'ungrounded_output',
  'empty_output',
  'early_advance',
  'stale_response',
  'aborted',
  'duplicate_request',
  'server_unavailable',
  'live_not_approved',
]);

const FUNCTION_WORDS = new Set([
  'a',
  'about',
  'above',
  'after',
  'again',
  'against',
  'all',
  'also',
  'am',
  'an',
  'and',
  'any',
  'are',
  'as',
  'at',
  'be',
  'because',
  'been',
  'before',
  'being',
  'below',
  'between',
  'both',
  'but',
  'by',
  'can',
  'cannot',
  'could',
  'did',
  'do',
  'does',
  'doing',
  'down',
  'during',
  'each',
  'few',
  'finally',
  'for',
  'from',
  'further',
  'had',
  'has',
  'have',
  'having',
  'he',
  'her',
  'here',
  'hers',
  'herself',
  'him',
  'himself',
  'his',
  'how',
  'i',
  'if',
  'in',
  'into',
  'is',
  'it',
  'its',
  'itself',
  'just',
  'let',
  "let's",
  'me',
  'more',
  'most',
  'must',
  'my',
  'myself',
  'next',
  'no',
  'nor',
  'not',
  'now',
  'of',
  'off',
  'on',
  'once',
  'only',
  'or',
  'other',
  'our',
  'ours',
  'ourselves',
  'out',
  'over',
  'own',
  'same',
  'she',
  'should',
  'so',
  'some',
  'still',
  'such',
  'than',
  'that',
  "that's",
  'the',
  'their',
  'theirs',
  'them',
  'themselves',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'to',
  'too',
  'under',
  'until',
  'up',
  'very',
  'was',
  'we',
  "we're",
  "we've",
  "we'll",
  "we'd",
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'who',
  'whom',
  'why',
  'will',
  'with',
  'within',
  'without',
  'would',
  'yes',
  'you',
  'your',
  'yours',
  'yourself',
  'yourselves',
  'instead',
  "don't",
  "doesn't",
  "didn't",
  "isn't",
  "aren't",
  "wasn't",
  "weren't",
  "can't",
  "won't",
  "wouldn't",
  "shouldn't",
  "couldn't",
  "it's",
  "that's",
]);

type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[],
): boolean {
  const keys = Object.keys(value);
  return keys.length === allowedKeys.length && keys.every((key) => allowedKeys.includes(key));
}

export function bridgeMaxChars(budgetWords: number): number {
  return Math.min(
    MAX_BRIDGE_CHARS,
    Math.max(MIN_MAX_CHARS, Math.floor(budgetWords * 8)),
  );
}

export function validateAdaptRequest(input: unknown): ValidationResult<AdaptRequest> {
  if (!isPlainObject(input)) {
    return { ok: false, error: 'Request must be a JSON object.' };
  }

  const allowedKeys = [
    'requestId',
    'budgetWords',
    'maxChars',
    'paceWpm',
    'transitionMarginMs',
    'remainingCues',
    'coveredCueIds',
    'testScenario',
  ];
  if (!Object.keys(input).every((key) => allowedKeys.includes(key))) {
    return { ok: false, error: 'Request contains an unsupported field.' };
  }

  const requestId = input.requestId;
  if (typeof requestId !== 'string' || !REQUEST_ID_PATTERN.test(requestId)) {
    return { ok: false, error: 'requestId is invalid.' };
  }

  const budgetWords = input.budgetWords;
  if (
    typeof budgetWords !== 'number' ||
    !Number.isInteger(budgetWords) ||
    budgetWords <= 0 ||
    budgetWords > MAX_BUDGET_WORDS
  ) {
    return { ok: false, error: 'budgetWords must be a positive bounded integer.' };
  }

  const maxChars = input.maxChars;
  if (
    typeof maxChars !== 'number' ||
    !Number.isInteger(maxChars) ||
    maxChars < MIN_MAX_CHARS ||
    maxChars > MAX_BRIDGE_CHARS
  ) {
    return { ok: false, error: 'maxChars is out of bounds.' };
  }

  const paceWpm = input.paceWpm;
  if (
    typeof paceWpm !== 'number' ||
    !Number.isFinite(paceWpm) ||
    paceWpm < 40 ||
    paceWpm > 300
  ) {
    return { ok: false, error: 'paceWpm is out of bounds.' };
  }

  const transitionMarginMs = input.transitionMarginMs;
  if (
    typeof transitionMarginMs !== 'number' ||
    !Number.isInteger(transitionMarginMs) ||
    transitionMarginMs < 0 ||
    transitionMarginMs > 10_000
  ) {
    return { ok: false, error: 'transitionMarginMs is out of bounds.' };
  }

  if (!Array.isArray(input.remainingCues)) {
    return { ok: false, error: 'remainingCues must be an array.' };
  }
  if (input.remainingCues.length < 1 || input.remainingCues.length > MAX_REMAINING_CUES) {
    return { ok: false, error: 'remainingCues is outside the allowed count.' };
  }

  const remainingCues: Cue[] = [];
  const remainingIds = new Set<string>();
  let totalChars = 0;

  for (const rawCue of input.remainingCues) {
    if (!isPlainObject(rawCue) || !hasOnlyKeys(rawCue, ['id', 'text'])) {
      return { ok: false, error: 'Each remaining cue must contain only id and text.' };
    }
    const { id, text } = rawCue;
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || remainingIds.has(id)) {
      return { ok: false, error: 'Cue id is invalid or duplicated.' };
    }
    if (typeof text !== 'string') {
      return { ok: false, error: 'Cue text must be a string.' };
    }
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > MAX_CUE_CHARS) {
      return { ok: false, error: 'Cue text is empty or too long.' };
    }
    totalChars += trimmed.length;
    if (totalChars > MAX_TOTAL_CUE_CHARS) {
      return { ok: false, error: 'Total cue text is too long.' };
    }
    remainingIds.add(id);
    remainingCues.push({ id, text: trimmed });
  }

  if (!Array.isArray(input.coveredCueIds)) {
    return { ok: false, error: 'coveredCueIds must be an array.' };
  }
  if (input.coveredCueIds.length > MAX_COVERED_IDS) {
    return { ok: false, error: 'coveredCueIds is outside the allowed count.' };
  }
  const coveredCueIds: string[] = [];
  const coveredIds = new Set<string>();
  for (const id of input.coveredCueIds) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || coveredIds.has(id)) {
      return { ok: false, error: 'coveredCueIds contains an invalid or duplicated id.' };
    }
    if (remainingIds.has(id)) {
      return { ok: false, error: 'A cue cannot be both covered and remaining.' };
    }
    coveredIds.add(id);
    coveredCueIds.push(id);
  }

  let testScenario: TestScenario | undefined;
  if (input.testScenario !== undefined) {
    if (
      typeof input.testScenario !== 'string' ||
      !TEST_SCENARIOS.has(input.testScenario as TestScenario)
    ) {
      return { ok: false, error: 'testScenario is invalid.' };
    }
    testScenario = input.testScenario as TestScenario;
  }

  const value: AdaptRequest = {
    requestId,
    budgetWords,
    maxChars,
    paceWpm,
    transitionMarginMs,
    remainingCues,
    coveredCueIds,
  };
  if (testScenario) {
    value.testScenario = testScenario;
  }
  return { ok: true, value };
}

export type BridgeCandidateResult =
  | {
      ok: true;
      bridge: string;
      sourceCueIds: string[];
      bridgeWords: number;
    }
  | { ok: false; reason: FallbackReason };

export function validateBridgeCandidate(
  candidate: { bridge: unknown; sourceCueIds: unknown },
  remainingCues: Cue[],
  budgetWords: number,
  maxChars: number,
): BridgeCandidateResult {
  if (typeof candidate.bridge !== 'string' || !Array.isArray(candidate.sourceCueIds)) {
    return { ok: false, reason: 'invalid_schema' };
  }

  const bridge = candidate.bridge.trim();
  if (!bridge) {
    return { ok: false, reason: 'empty_output' };
  }

  if (
    candidate.sourceCueIds.length < 1 ||
    candidate.sourceCueIds.length > Math.min(MAX_SOURCE_CUE_IDS, remainingCues.length) ||
    !candidate.sourceCueIds.every((id) => typeof id === 'string')
  ) {
    return { ok: false, reason: 'invalid_schema' };
  }

  const sourceCueIds = candidate.sourceCueIds as string[];
  const remainingById = new Map(remainingCues.map((cue) => [cue.id, cue]));
  const uniqueSourceIds = new Set(sourceCueIds);
  if (
    uniqueSourceIds.size !== sourceCueIds.length ||
    sourceCueIds.some((id) => !remainingById.has(id))
  ) {
    return { ok: false, reason: 'invalid_schema' };
  }

  const bridgeWords = countWords(bridge);
  if (bridgeWords === 0) {
    return { ok: false, reason: 'empty_output' };
  }
  if (bridgeWords > budgetWords || bridge.length > maxChars) {
    return { ok: false, reason: 'over_budget' };
  }

  const citedText = sourceCueIdsToText(sourceCueIds, remainingById);
  const allowedTokens = new Set(
    tokenizeWords(citedText).map((word) => normalizeWord(word)),
  );
  for (const token of tokenizeWords(bridge).map((word) => normalizeWord(word))) {
    if (FUNCTION_WORDS.has(token) || allowedTokens.has(token)) {
      continue;
    }
    return { ok: false, reason: 'ungrounded_output' };
  }

  return {
    ok: true,
    bridge,
    sourceCueIds,
    bridgeWords,
  };
}

function sourceCueIdsToText(
  sourceCueIds: string[],
  remainingById: Map<string, Cue>,
): string {
  return sourceCueIds
    .map((id) => remainingById.get(id)?.text ?? '')
    .join(' ');
}

export function validateModelOutput(
  raw: unknown,
  remainingCues: Cue[],
  budgetWords: number,
  maxChars: number,
): BridgeCandidateResult {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['bridge', 'sourceCueIds'])) {
    return { ok: false, reason: 'invalid_schema' };
  }
  return validateBridgeCandidate(
    { bridge: raw.bridge, sourceCueIds: raw.sourceCueIds },
    remainingCues,
    budgetWords,
    maxChars,
  );
}

function isFiniteNonnegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isProviderCallMeta(input: unknown): boolean {
  if (!isPlainObject(input)) {
    return false;
  }
  if (input.httpStatus !== null && !(typeof input.httpStatus === 'number' && Number.isInteger(input.httpStatus))) {
    return false;
  }
  if (input.servedModel !== null && typeof input.servedModel !== 'string') {
    return false;
  }
  if (input.finishReason !== null && (typeof input.finishReason !== 'string' || !FINISH_REASONS.has(input.finishReason))) {
    return false;
  }
  if (!isFiniteNonnegativeNumber(input.durationMs)) {
    return false;
  }
  if (input.usage !== null) {
    if (!isPlainObject(input.usage)) {
      return false;
    }
    for (const key of ['promptTokens', 'completionTokens', 'totalTokens']) {
      const value = input.usage[key];
      if (value !== null && !isFiniteNonnegativeNumber(value)) {
        return false;
      }
    }
  }
  return true;
}

export function validateAdaptResponseShape(input: unknown): input is AdaptResponse {
  if (!isPlainObject(input)) {
    return false;
  }
  const requestId = input.requestId;
  if (typeof requestId !== 'string' || !REQUEST_ID_PATTERN.test(requestId)) {
    return false;
  }
  if (typeof input.providerMode !== 'string' || !PROVIDER_MODES.has(input.providerMode as ProviderMode)) {
    return false;
  }
  if (typeof input.providerLabel !== 'string') {
    return false;
  }
  if (input.meta !== undefined && input.meta !== null && !isProviderCallMeta(input.meta)) {
    return false;
  }
  if (
    input.validatorDetail !== undefined &&
    input.validatorDetail !== null &&
    (typeof input.validatorDetail !== 'string' ||
      !FAILURE_REASONS.has(input.validatorDetail as FallbackReason))
  ) {
    return false;
  }
  if (input.ok === true) {
    return (
      typeof input.bridge === 'string' &&
      Array.isArray(input.sourceCueIds) &&
      input.sourceCueIds.every((id) => typeof id === 'string') &&
      typeof input.bridgeWords === 'number' &&
      Number.isInteger(input.bridgeWords) &&
      (input.servedModel === null || typeof input.servedModel === 'string')
    );
  }
  if (input.ok === false) {
    return (
      typeof input.reason === 'string' &&
      FAILURE_REASONS.has(input.reason as FallbackReason) &&
      (input.servedModel === undefined ||
        input.servedModel === null ||
        typeof input.servedModel === 'string')
    );
  }
  return false;
}
