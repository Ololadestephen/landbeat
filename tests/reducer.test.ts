import { describe, expect, it } from 'vitest';
import { computePaceStats } from '../src/core/pace';
import { appReducer, createInitialState } from '../src/core/reducer';
import { SAMPLE_SCRIPT } from '../src/core/sampleScript';
import type { AppState, RunMode } from '../src/core/types';
import { countWords } from '../src/core/words';

const CUSTOM_SCRIPT = [
  'This cue has just a few words.',
  'The next source cue carries another point.',
  'We close with exactly ten words in this final line.',
].join('\n');

function setupState(
  options: {
    script?: string;
    mode?: RunMode;
    fallbackWpm?: number;
    marginMs?: number;
    startCueId?: string;
  } = {},
): AppState {
  let state = createInitialState();
  state = appReducer(state, {
    type: 'SET_SCRIPT_TEXT',
    text: options.script ?? SAMPLE_SCRIPT,
  });
  state = appReducer(state, { type: 'BREAK_SCRIPT' });
  state = appReducer(state, { type: 'SET_MODE', mode: options.mode ?? 'adapt' });
  state = appReducer(state, {
    type: 'SET_FALLBACK_WPM',
    value: options.fallbackWpm ?? 140,
  });
  state = appReducer(state, {
    type: 'SET_TRANSITION_MARGIN_MS',
    value: options.marginMs ?? 1_500,
  });
  if (options.startCueId) {
    state = appReducer(state, {
      type: 'SET_START_CUE',
      cueId: options.startCueId,
    });
  }
  return state;
}

function beginCut(state: AppState, cutAt = 2_000): AppState {
  let next = appReducer(state, { type: 'START_RUN', now: 1_000 });
  next = appReducer(next, { type: 'START_CUT', now: cutAt });
  return next;
}

function bridgeForCue(state: AppState, cueId: string) {
  const cue = state.run?.sourceCues.find((item) => item.id === cueId);
  if (!cue) {
    throw new Error(`Missing cue ${cueId}`);
  }
  return {
    ok: true as const,
    requestId: state.run?.activeRequestId ?? 'missing-request',
    bridge: cue.text,
    sourceCueIds: [cue.id],
    bridgeWords: countWords(cue.text),
    servedModel: 'served-model-test',
    providerMode: 'test' as const,
  };
}

describe('Landbeat reducer', () => {
  it('starts Adapt on C, stages the validated bridge privately, and hands off on first Space', () => {
    let state = beginCut(setupState());
    const frozenText = state.run?.view.text ?? '';
    const frozenCueId = state.run?.view.cueId;
    expect(state.run?.phase).toBe('cut-reading');
    expect(state.run?.activeRequestId).toBe('req-3');
    expect(state.run?.cut?.requestId).toBe('req-3');
    expect(state.run?.cut?.requestedAt).toBe(2_000);
    expect(state.run?.cut?.requestBudgetWords).toBeGreaterThan(0);
    expect(state.run?.view.text).toBe(frozenText);
    expect(state.run?.cut?.cutEstimate.currentCueTimeMs).toBe(
      Math.round((countWords(frozenText) / 140) * 60_000 * 10) / 10,
    );

    state = appReducer(state, {
      type: 'BRIDGE_RESOLVED',
      requestId: 'req-3',
      now: 2_500,
      result: bridgeForCue(state, 'cue-2'),
    });
    expect(state.run?.phase).toBe('cut-reading');
    expect(state.run?.view.text).toBe(frozenText);
    expect(state.run?.view.cueId).toBe(frozenCueId);
    expect(state.run?.activeRequestId).toBeNull();
    expect(state.run?.staged?.kind).toBe('bridge');
    expect(state.run?.telemetry.validatedAt).toBe(2_500);
    expect(state.run?.telemetry.elapsedCutToValidatedMs).toBe(500);
    expect(state.run?.telemetry.deadlineMarginAtValidatedMs).toBe(19_500);
    expect(state.run?.telemetry.servedModel).toBe('served-model-test');
    expect(state.run?.telemetry.decision).toBe('pending');
    expect(state.run?.telemetry.fallbackReason).toBeNull();

    state = appReducer(state, { type: 'ADVANCE', now: 4_000 });
    expect(state.run?.phase).toBe('bridge');
    expect(state.run?.view.text).toBe(state.run?.sourceCues[1]?.text);
    expect(state.run?.telemetry.decision).toBe('adapted');
    expect(state.run?.telemetry.nextAdvanceMarginMs).toBe(18_000);
    expect(state.run?.telemetry.deadlineMarginAtReadyMs).toBe(18_000);
    expect(state.run?.telemetry.coveredCueIdsAtReady).toEqual(['cue-1']);
    expect(state.run?.telemetry.remainingCueIdsAtReady).toEqual([
      'cue-2',
      'cue-3',
      'cue-4',
      'cue-5',
      'cue-6',
      'cue-7',
      'cue-8',
    ]);

    state = appReducer(state, { type: 'ADVANCE', now: 5_000 });
    expect(state.run?.phase).toBe('closing');
    expect(state.run?.view.text).toBe(state.run?.closingText);
    expect(state.run?.view.label).toBe('Locked close');

    state = appReducer(state, { type: 'ADVANCE', now: 6_000 });
    expect(state.run?.phase).toBe('finished');
    expect(state.run?.view.text).toBe(state.run?.closingText);
    expect(state.runHistory).toHaveLength(1);
    expect(state.runHistory[0]?.decision).toBe('adapted');
    expect(state.runHistory[0]?.fallbackReason).toBeNull();
  });

  it('Prepared Close never requests the provider and first Space shows the exact closing', () => {
    let state = beginCut(setupState({ mode: 'prepared' }));
    expect(state.run?.phase).toBe('cut-reading');
    expect(state.run?.activeRequestId).toBeNull();
    expect(state.run?.cut?.requestId).toBeNull();
    expect(state.run?.cut?.requestBudgetWords).toBeNull();
    expect(state.run?.telemetry.requestId).toBeNull();
    const frozenText = state.run?.view.text;

    state = appReducer(state, { type: 'ADVANCE', now: 3_000 });
    expect(state.run?.phase).toBe('closing');
    expect(state.run?.view.text).toBe(state.run?.closingText);
    expect(state.run?.view.text).not.toBe(frozenText);
    expect(state.run?.telemetry.decision).toBe('prepared_mode');
    expect(state.run?.telemetry.fallbackReason).toBeNull();
    expect(state.run?.telemetry.nextAdvanceMarginMs).toBe(19_000);

    state = appReducer(state, { type: 'ADVANCE', now: 3_500 });
    expect(state.run?.phase).toBe('finished');
    expect(state.runHistory[0]?.decision).toBe('prepared_mode');
    expect(state.runHistory[0]?.requestId).toBeNull();
  });

  it('first Space while the request is pending shows Prepared Close immediately and ignores late completion', () => {
    let state = beginCut(setupState());
    const frozenText = state.run?.view.text ?? '';
    state = appReducer(state, { type: 'ADVANCE', now: 3_000 });

    expect(state.run?.phase).toBe('closing');
    expect(state.run?.view.text).toBe(state.run?.closingText);
    expect(state.run?.activeRequestId).toBeNull();
    expect(state.run?.telemetry.decision).toBe('fallback');
    expect(state.run?.telemetry.fallbackReason).toBe('early_advance');
    expect(state.run?.telemetry.nextAdvanceMarginMs).toBe(19_000);
    expect(state.run?.telemetry.ignoredRequestIds).toContain('req-3');

    const frozen = state;
    const late = appReducer(frozen, {
      type: 'BRIDGE_RESOLVED',
      requestId: 'req-3',
      now: 4_000,
      result: {
        ok: true,
        requestId: 'req-3',
        bridge: 'The product model is the first anchor.',
        sourceCueIds: ['cue-3'],
        bridgeWords: 8,
        servedModel: 'late-model',
        providerMode: 'test',
      },
    });
    expect(late).toBe(frozen);
    expect(late.run?.view.text).toBe(frozen.run?.closingText);
    expect(late.run?.view.text).not.toBe(frozenText);
    expect(late.run?.telemetry.servedModel).toBeNull();
  });

  it('revalidates a staged bridge at first advance and falls back immediately when it no longer fits', () => {
    let state = beginCut(setupState());
    state = appReducer(state, {
      type: 'BRIDGE_RESOLVED',
      requestId: 'req-3',
      now: 2_500,
      result: bridgeForCue(state, 'cue-2'),
    });
    expect(state.run?.staged?.kind).toBe('bridge');
    expect(state.run?.view.text).toBe(state.run?.cut?.frozenCueText);

    state = appReducer(state, { type: 'ADVANCE', now: 10_000 });
    expect(state.run?.phase).toBe('closing');
    expect(state.run?.view.text).toBe(state.run?.closingText);
    expect(state.run?.staged).toBeNull();
    expect(state.run?.telemetry.decision).toBe('fallback');
    expect(state.run?.telemetry.fallbackReason).toBe('over_budget');
    expect(state.run?.telemetry.overrun).toBe(false);
    expect(state.run?.cut?.readyBudget?.bridgeWords).toBe(11);
  });

  it('flags overrun at first advance and invalidates the pending request', () => {
    let state = beginCut(
      setupState({
        script: CUSTOM_SCRIPT,
        fallbackWpm: 60,
        marginMs: 1_500,
      }),
    );
    expect(state.run?.activeRequestId).toBe('req-3');
    const frozenText = state.run?.view.text ?? '';
    state = appReducer(state, { type: 'ADVANCE', now: 16_000 });

    expect(state.run?.phase).toBe('closing');
    expect(state.run?.view.text).toBe(state.run?.closingText);
    expect(state.run?.view.text).not.toBe(frozenText);
    expect(state.run?.cut?.readyBudget).toMatchObject({
      remainingTimeMs: 6_000,
      availableWords: 4,
      closingWords: 10,
      bridgeWords: -6,
      overrun: true,
    });
    expect(state.run?.telemetry.decision).toBe('overrun');
    expect(state.run?.telemetry.fallbackReason).toBe('overrun');
    expect(state.run?.telemetry.overrun).toBe(true);
    expect(state.run?.activeRequestId).toBeNull();
    expect(state.run?.telemetry.ignoredRequestIds).toContain('req-3');
  });

  it('does not request at cut when the conservative budget is nonpositive, then hands off immediately', () => {
    let state = beginCut(setupState({ fallbackWpm: 60, marginMs: 1_500 }));
    expect(state.run?.phase).toBe('cut-reading');
    expect(state.run?.activeRequestId).toBeNull();
    expect(state.run?.cut?.requestId).toBeNull();
    expect(state.run?.cut?.noRequestReason).toBe('overrun');
    expect(state.run?.cut?.cutEstimate.overrun).toBe(true);

    state = appReducer(state, { type: 'ADVANCE', now: 3_000 });
    expect(state.run?.phase).toBe('closing');
    expect(state.run?.view.text).toBe(state.run?.closingText);
    expect(state.run?.cut?.readyBudget).toMatchObject({
      remainingTimeMs: 19_000,
      availableWords: 17,
      closingWords: 13,
      bridgeWords: 4,
      overrun: false,
    });
    expect(state.run?.telemetry.decision).toBe('fallback');
    expect(state.run?.telemetry.fallbackReason).toBe('no_budget');
    expect(state.run?.telemetry.overrun).toBe(false);
  });

  it('rejects a zero ready-time bridge budget without a wait state', () => {
    let state = beginCut(
      setupState({
        script: CUSTOM_SCRIPT,
        fallbackWpm: 60,
        marginMs: 1_500,
      }),
    );
    expect(state.run?.activeRequestId).toBe('req-3');
    state = appReducer(state, { type: 'ADVANCE', now: 10_500 });

    expect(state.run?.phase).toBe('closing');
    expect(state.run?.cut?.readyBudget).toMatchObject({
      remainingTimeMs: 11_500,
      availableWords: 10,
      closingWords: 10,
      bridgeWords: 0,
      overrun: false,
    });
    expect(state.run?.telemetry.decision).toBe('fallback');
    expect(state.run?.telemetry.fallbackReason).toBe('no_budget');
    expect(state.run?.activeRequestId).toBeNull();
    expect(state.run?.telemetry.ignoredRequestIds).toContain('req-3');
  });

  it('stages timeout privately while reading, then shows Prepared Close on first Space', () => {
    let state = beginCut(setupState());
    const frozenText = state.run?.view.text ?? '';
    state = appReducer(state, {
      type: 'CUT_TIMEOUT',
      requestId: 'req-3',
      now: 6_100,
    });

    expect(state.run?.phase).toBe('cut-reading');
    expect(state.run?.view.text).toBe(frozenText);
    expect(state.run?.activeRequestId).toBeNull();
    expect(state.run?.staged).toMatchObject({
      kind: 'prepared',
      reason: 'timeout',
      decision: 'fallback',
    });
    expect(state.run?.telemetry.fallbackReason).toBe('timeout');
    expect(state.run?.telemetry.decision).toBe('pending');

    const timedOut = state;
    const late = appReducer(timedOut, {
      type: 'BRIDGE_RESOLVED',
      requestId: 'req-3',
      now: 6_200,
      result: bridgeForCue(timedOut, 'cue-2'),
    });
    expect(late).toBe(timedOut);

    state = appReducer(state, { type: 'ADVANCE', now: 7_000 });
    expect(state.run?.phase).toBe('closing');
    expect(state.run?.view.text).toBe(state.run?.closingText);
    expect(state.run?.telemetry.decision).toBe('fallback');
    expect(state.run?.telemetry.fallbackReason).toBe('timeout');
  });

  it.each([
    'provider_error',
    'invalid_schema',
    'envelope_invalid',
    'missing_content',
    'truncated_completion',
    'malformed_json',
    'validator_rejection',
    'over_budget',
    'ungrounded_output',
  ] as const)(
    'stages %s privately and hands off to Prepared Close immediately',
    (reason) => {
      let state = beginCut(setupState());
      const frozenText = state.run?.view.text ?? '';
      state = appReducer(state, {
        type: 'BRIDGE_RESOLVED',
        requestId: 'req-3',
        now: 2_500,
        result: { ok: false, requestId: 'req-3', reason, providerMode: 'test' },
      });

      expect(state.run?.phase).toBe('cut-reading');
      expect(state.run?.view.text).toBe(frozenText);
      expect(state.run?.activeRequestId).toBeNull();
      expect(state.run?.staged).toMatchObject({
        kind: 'prepared',
        reason,
        decision: 'fallback',
      });
      expect(state.run?.telemetry.fallbackReason).toBe(reason);
      expect(state.run?.telemetry.decision).toBe('pending');

      state = appReducer(state, { type: 'ADVANCE', now: 3_000 });
      expect(state.run?.phase).toBe('closing');
      expect(state.run?.view.text).toBe(state.run?.closingText);
      expect(state.run?.telemetry.decision).toBe('fallback');
      expect(state.run?.telemetry.fallbackReason).toBe(reason);
    },
  );

  it('rejects a response that arrives at or after the monotonic deadline', () => {
    let state = beginCut(setupState());
    const frozenText = state.run?.view.text ?? '';
    state = appReducer(state, {
      type: 'BRIDGE_RESOLVED',
      requestId: 'req-3',
      now: 22_000,
      result: bridgeForCue(state, 'cue-2'),
    });

    expect(state.run?.phase).toBe('cut-reading');
    expect(state.run?.view.text).toBe(frozenText);
    expect(state.run?.activeRequestId).toBeNull();
    expect(state.run?.staged).toMatchObject({
      kind: 'prepared',
      reason: 'timeout',
    });
    expect(state.run?.telemetry.ignoredRequestIds).toContain('req-3');

    state = appReducer(state, { type: 'ADVANCE', now: 22_100 });
    expect(state.run?.phase).toBe('closing');
    expect(state.run?.telemetry.decision).toBe('overrun');
    expect(state.run?.telemetry.fallbackReason).toBe('overrun');
  });

  it('ignores duplicate cuts, issues fresh request ids, and ignores stale or duplicate results', () => {
    let state = beginCut(setupState());
    const firstCutId = state.run?.cut?.id;
    const firstRequestId = state.run?.activeRequestId ?? '';
    const duplicateCut = appReducer(state, { type: 'START_CUT', now: 2_100 });
    expect(duplicateCut).toBe(state);
    expect(duplicateCut.run?.cut?.id).toBe(firstCutId);
    expect(duplicateCut.run?.activeRequestId).toBe(firstRequestId);

    state = appReducer(state, { type: 'ADVANCE', now: 3_000 });
    expect(state.run?.phase).toBe('closing');
    state = appReducer(state, { type: 'BACK_TO_SETUP' });

    state = appReducer(state, { type: 'START_RUN', now: 4_000 });
    state = appReducer(state, { type: 'START_CUT', now: 5_000 });
    const secondRequestId = state.run?.activeRequestId ?? '';
    expect(secondRequestId).not.toBe(firstRequestId);
    expect(state.run?.cut?.id).not.toBe(firstCutId);

    const stillReading = state;
    const stale = appReducer(stillReading, {
      type: 'BRIDGE_RESOLVED',
      requestId: firstRequestId,
      now: 5_500,
      result: {
        ok: true,
        requestId: firstRequestId,
        bridge: 'The product model is the first anchor.',
        sourceCueIds: ['cue-2'],
        bridgeWords: 8,
        servedModel: null,
        providerMode: 'test',
      },
    });
    expect(stale).toBe(stillReading);
    expect(stale.run?.activeRequestId).toBe(secondRequestId);

    const staged = appReducer(stillReading, {
      type: 'BRIDGE_RESOLVED',
      requestId: secondRequestId,
      now: 5_600,
      result: bridgeForCue(stillReading, 'cue-2'),
    });
    expect(staged.run?.staged?.kind).toBe('bridge');
    const duplicate = appReducer(staged, {
      type: 'BRIDGE_RESOLVED',
      requestId: secondRequestId,
      now: 5_700,
      result: bridgeForCue(stillReading, 'cue-2'),
    });
    expect(duplicate).toBe(staged);
  });

  it('reduces the cut-time request budget when rehearsal reveals a slower clean pace', () => {
    const fallbackOnly = beginCut(setupState());
    const fallbackBudget = fallbackOnly.run?.cut?.requestBudgetWords ?? 0;
    expect(fallbackOnly.run?.activeRequestId).not.toBeNull();

    let slow = setupState();
    slow = appReducer(slow, { type: 'START_REHEARSAL', now: 0 });
    slow = appReducer(slow, { type: 'REHEARSAL_NEXT', now: 9_000 });
    slow = appReducer(slow, { type: 'REHEARSAL_NEXT', now: 18_000 });
    slow = appReducer(slow, { type: 'EXIT_REHEARSAL' });
    expect(slow.paceSamples).toHaveLength(2);

    slow = appReducer(slow, { type: 'START_RUN', now: 20_000 });
    expect(slow.run?.paceWpm).toBe(110);
    slow = appReducer(slow, { type: 'START_CUT', now: 21_000 });
    expect(slow.run?.activeRequestId).not.toBeNull();
    expect(slow.run?.cut?.requestBudgetWords).toBe(9);
    expect(slow.run?.cut?.requestBudgetWords).toBeLessThan(fallbackBudget);
  });

  it('excludes pause-length gaps from rehearsal pace samples', () => {
    let state = setupState();
    state = appReducer(state, { type: 'START_REHEARSAL', now: 0 });
    state = appReducer(state, { type: 'REHEARSAL_NEXT', now: 20_000 });
    state = appReducer(state, { type: 'REHEARSAL_NEXT', now: 29_000 });
    state = appReducer(state, { type: 'EXIT_REHEARSAL' });

    const stats = computePaceStats(state.paceSamples, state.fallbackWpm);
    expect(stats.pauseSamples).toBe(1);
    expect(stats.cleanSamples).toBe(1);
    expect(stats.usedFallback).toBe(false);
    expect(stats.estimateWpm).toBeLessThan(140);
  });

  it('marks cues before the start cue as covered and excludes them and the closing from the request set', () => {
    let state = setupState({ startCueId: 'cue-3' });
    state = beginCut(state);
    expect(state.run?.cut?.remainingSourceCueIdsAtCut).toEqual([
      'cue-4',
      'cue-5',
      'cue-6',
      'cue-7',
      'cue-8',
    ]);
    expect(state.run?.activeRequestId).not.toBeNull();

    state = appReducer(state, {
      type: 'BRIDGE_RESOLVED',
      requestId: state.run?.activeRequestId ?? '',
      now: 2_500,
      result: bridgeForCue(state, 'cue-4'),
    });
    state = appReducer(state, { type: 'ADVANCE', now: 3_000 });
    expect(state.run?.phase).toBe('bridge');
    expect(state.run?.telemetry.coveredCueIdsAtReady).toEqual([
      'cue-1',
      'cue-2',
      'cue-3',
    ]);
    expect(state.run?.telemetry.remainingCueIdsAtReady).toEqual([
      'cue-4',
      'cue-5',
      'cue-6',
      'cue-7',
      'cue-8',
    ]);
    expect(state.run?.telemetry.remainingCueIdsAtReady).not.toContain('cue-9');
  });

  it('completes without a cut when the script runs straight through', () => {
    let state = setupState();
    state = appReducer(state, { type: 'START_RUN', now: 1_000 });
    for (let index = 0; index < 8; index += 1) {
      state = appReducer(state, { type: 'ADVANCE', now: 2_000 + index * 1_000 });
    }
    expect(state.run?.phase).toBe('closing');
    state = appReducer(state, { type: 'ADVANCE', now: 10_000 });
    expect(state.run?.phase).toBe('finished');
    expect(state.runHistory[0]?.decision).toBe('normal_complete');
    expect(state.runHistory[0]?.requestId).toBeNull();
  });

  it('prepares the other mode with the same start and rehearsal pace', () => {
    let state = setupState();
    state = appReducer(state, { type: 'START_REHEARSAL', now: 0 });
    state = appReducer(state, { type: 'REHEARSAL_NEXT', now: 8_000 });
    state = appReducer(state, { type: 'EXIT_REHEARSAL' });
    const samples = state.paceSamples;
    const startCueId = state.startCueId;

    state = beginCut(state, 12_000);
    state = appReducer(state, {
      type: 'BRIDGE_RESOLVED',
      requestId: state.run?.activeRequestId ?? '',
      now: 12_500,
      result: bridgeForCue(state, 'cue-2'),
    });
    state = appReducer(state, { type: 'ADVANCE', now: 13_000 });
    state = appReducer(state, { type: 'ADVANCE', now: 13_100 });
    state = appReducer(state, { type: 'ADVANCE', now: 13_200 });
    expect(state.run?.phase).toBe('finished');

    state = appReducer(state, { type: 'PAIR_PREPARE' });
    expect(state.run).toBeNull();
    expect(state.mode).toBe('prepared');
    expect(state.startCueId).toBe(startCueId);
    expect(state.paceSamples).toBe(samples);

    state = appReducer(state, { type: 'START_RUN', now: 20_000 });
    expect(state.run?.mode).toBe('prepared');
    expect(state.run?.startCueId).toBe(startCueId);
    expect(state.run?.paceWpm).toBe(computePaceStats(samples, 140).estimateWpm);
  });

  it('requires breaking an edited script before a run or rehearsal', () => {
    let state = setupState();
    state = appReducer(state, {
      type: 'SET_SCRIPT_TEXT',
      text: 'A brand new sentence.\nA second brand new sentence.',
    });
    expect(state.scriptDirty).toBe(true);

    const blockedRun = appReducer(state, { type: 'START_RUN', now: 1_000 });
    expect(blockedRun.run).toBeNull();
    expect(blockedRun.error).toContain('Break the script into cues');

    const blockedRehearsal = appReducer(state, {
      type: 'START_REHEARSAL',
      now: 1_000,
    });
    expect(blockedRehearsal.rehearsal).toBeNull();
    expect(blockedRehearsal.error).toContain('Break the script into cues');

    state = appReducer(state, { type: 'BREAK_SCRIPT' });
    expect(state.scriptDirty).toBe(false);
    state = appReducer(state, { type: 'START_RUN', now: 1_000 });
    expect(state.run?.phase).toBe('presenting');
  });

  it('scopes run, cut, and request ids with a browser-session prefix', () => {
    let state = createInitialState(undefined, 'session42');
    state = appReducer(state, { type: 'START_RUN', now: 1_000 });
    expect(state.run?.runId).toBe('run-session42-1');
    state = appReducer(state, { type: 'START_CUT', now: 2_000 });
    expect(state.run?.cut?.id).toBe('cut-session42-2');
    expect(state.run?.activeRequestId).toBe('req-session42-3');
  });

  it('preserves allowed live finish_reason, HTTP status, served model, duration, and numeric usage on success', () => {
    let state = beginCut(setupState());
    const cue = state.run?.sourceCues[1];
    if (!cue) {
      throw new Error('Missing cue-2');
    }
    const meta = {
      httpStatus: 200,
      servedModel: 'deepseek-v4p1-flash-1214-ultrafast',
      finishReason: 'stop' as const,
      durationMs: 1_760.3,
      usage: { promptTokens: 120, completionTokens: 40, totalTokens: 160 },
    };
    state = appReducer(state, {
      type: 'BRIDGE_RESOLVED',
      requestId: 'req-3',
      now: 2_500,
      result: {
        ok: true,
        requestId: 'req-3',
        bridge: cue.text,
        sourceCueIds: [cue.id],
        bridgeWords: countWords(cue.text),
        servedModel: meta.servedModel,
        providerMode: 'live',
        meta,
        validatorDetail: null,
      },
    });

    expect(state.run?.telemetry.providerMode).toBe('live');
    expect(state.run?.telemetry.providerLabel).toBe('LIVE · FIREWORKS');
    expect(state.run?.telemetry.servedModel).toBe(meta.servedModel);
    expect(state.run?.telemetry.httpStatus).toBe(200);
    expect(state.run?.telemetry.finishReason).toBe('stop');
    expect(state.run?.telemetry.providerDurationMs).toBe(1_760.3);
    expect(state.run?.telemetry.usage).toEqual(meta.usage);
    expect(state.run?.telemetry.validatorDetail).toBeNull();

    state = appReducer(state, { type: 'ADVANCE', now: 4_000 });
    expect(state.run?.phase).toBe('bridge');
    expect(state.run?.telemetry.decision).toBe('adapted');
    expect(state.run?.telemetry.finishReason).toBe('stop');
  });

  it('preserves validator_rejection detail and safe live metadata on fallback', () => {
    let state = beginCut(setupState());
    const frozenText = state.run?.view.text;
    const meta = {
      httpStatus: 200,
      servedModel: 'deepseek-v4p1-flash-1214-ultrafast',
      finishReason: 'stop' as const,
      durationMs: 1_760.3,
      usage: { promptTokens: 120, completionTokens: 48, totalTokens: 168 },
    };
    state = appReducer(state, {
      type: 'BRIDGE_RESOLVED',
      requestId: 'req-3',
      now: 2_500,
      result: {
        ok: false,
        requestId: 'req-3',
        reason: 'validator_rejection',
        servedModel: meta.servedModel,
        providerMode: 'live',
        meta,
        validatorDetail: 'ungrounded_output',
      },
    });

    expect(state.run?.phase).toBe('cut-reading');
    expect(state.run?.view.text).toBe(frozenText);
    expect(state.run?.staged).toMatchObject({
      kind: 'prepared',
      reason: 'validator_rejection',
    });
    expect(state.run?.telemetry.fallbackReason).toBe('validator_rejection');
    expect(state.run?.telemetry.validatorDetail).toBe('ungrounded_output');
    expect(state.run?.telemetry.finishReason).toBe('stop');
    expect(state.run?.telemetry.httpStatus).toBe(200);
    expect(state.run?.telemetry.providerDurationMs).toBe(1_760.3);
    expect(state.run?.telemetry.usage).toEqual(meta.usage);

    state = appReducer(state, { type: 'ADVANCE', now: 3_000 });
    expect(state.run?.phase).toBe('closing');
    expect(state.run?.telemetry.decision).toBe('fallback');
    expect(state.run?.telemetry.fallbackReason).toBe('validator_rejection');
    expect(state.run?.telemetry.validatorDetail).toBe('ungrounded_output');
  });

  it('finishes a rehearsal after all presentation cues and returns to setup', () => {
    let state = setupState();
    state = appReducer(state, { type: 'START_REHEARSAL', now: 0 });
    for (let index = 0; index < state.cues.length; index += 1) {
      state = appReducer(state, {
        type: 'REHEARSAL_NEXT',
        now: (index + 1) * 5_000,
      });
    }
    expect(state.rehearsal).toBeNull();
    expect(state.paceSamples).toHaveLength(9);
    expect(state.run).toBeNull();
  });
});
