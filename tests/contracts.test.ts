import { describe, expect, it } from 'vitest';
import {
  bridgeMaxChars,
  validateAdaptRequest,
  validateAdaptResponseShape,
  validateBridgeCandidate,
  validateModelOutput,
} from '../src/core/contracts';
import type { Cue } from '../src/core/types';

const cues: Cue[] = [
  { id: 'cue-1', text: 'The product model is the first anchor.' },
  { id: 'cue-2', text: 'Streaming is the second anchor.' },
  { id: 'cue-3', text: 'The testnet is the third anchor.' },
];

const validRequest = {
  requestId: 'req-1',
  budgetWords: 12,
  maxChars: 96,
  paceWpm: 140,
  transitionMarginMs: 1_500,
  remainingCues: cues,
  coveredCueIds: ['cue-0'],
  testScenario: 'ok',
};

describe('adapt request contract', () => {
  it('accepts a bounded request', () => {
    const result = validateAdaptRequest(validRequest);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.remainingCues).toHaveLength(3);
      expect(result.value.coveredCueIds).toEqual(['cue-0']);
    }
  });

  it('rejects nonpositive budgets and unbounded inputs', () => {
    expect(validateAdaptRequest({ ...validRequest, budgetWords: 0 }).ok).toBe(false);
    expect(validateAdaptRequest({ ...validRequest, budgetWords: -1 }).ok).toBe(false);
    expect(validateAdaptRequest({ ...validRequest, budgetWords: 241 }).ok).toBe(false);
    expect(validateAdaptRequest({ ...validRequest, extra: true }).ok).toBe(false);
    expect(validateAdaptRequest({ ...validRequest, remainingCues: [] }).ok).toBe(false);
    expect(
      validateAdaptRequest({
        ...validRequest,
        remainingCues: Array.from({ length: 65 }, (_, index) => ({
          id: `cue-${index}`,
          text: 'Short cue.',
        })),
      }).ok,
    ).toBe(false);
  });

  it('rejects duplicate, overlapping, and unknown ids', () => {
    expect(
      validateAdaptRequest({
        ...validRequest,
        coveredCueIds: ['cue-1'],
      }).ok,
    ).toBe(false);
    expect(
      validateAdaptRequest({
        ...validRequest,
        coveredCueIds: ['cue-0', 'cue-0'],
      }).ok,
    ).toBe(false);
    expect(
      validateAdaptRequest({
        ...validRequest,
        remainingCues: [cues[0], cues[0]],
      }).ok,
    ).toBe(false);
    expect(
      validateAdaptRequest({
        ...validRequest,
        remainingCues: [{ id: 'bad id', text: 'Nope.' }],
      }).ok,
    ).toBe(false);
  });
});

describe('bridge output validation', () => {
  it('accepts an extractive bridge with simple function-word connectors', () => {
    const result = validateBridgeCandidate(
      {
        bridge: 'The product model is the first anchor and streaming is the second anchor.',
        sourceCueIds: ['cue-1', 'cue-2'],
      },
      cues,
      20,
      200,
    );
    expect(result).toEqual({
      ok: true,
      bridge:
        'The product model is the first anchor and streaming is the second anchor.',
      sourceCueIds: ['cue-1', 'cue-2'],
      bridgeWords: 13,
    });
  });

  it('rejects empty, over-budget, schema-invalid, and ungrounded outputs', () => {
    expect(
      validateBridgeCandidate(
        { bridge: '   ', sourceCueIds: ['cue-1'] },
        cues,
        10,
        80,
      ),
    ).toEqual({ ok: false, reason: 'empty_output' });

    expect(
      validateBridgeCandidate(
        { bridge: 'The product model is the first anchor.', sourceCueIds: ['cue-1'] },
        cues,
        3,
        80,
      ),
    ).toEqual({ ok: false, reason: 'over_budget' });

    expect(
      validateBridgeCandidate(
        { bridge: 'The product model.', sourceCueIds: ['cue-1', 'cue-1'] },
        cues,
        10,
        80,
      ),
    ).toEqual({ ok: false, reason: 'invalid_schema' });

    expect(
      validateBridgeCandidate(
        { bridge: 'The product model.', sourceCueIds: ['cue-0'] },
        cues,
        10,
        80,
      ),
    ).toEqual({ ok: false, reason: 'invalid_schema' });

    expect(
      validateBridgeCandidate(
        { bridge: 'Xylophone product model.', sourceCueIds: ['cue-1'] },
        cues,
        10,
        80,
      ),
    ).toEqual({ ok: false, reason: 'ungrounded_output' });

    expect(
      validateBridgeCandidate(
        { bridge: 'Streaming is the second anchor.', sourceCueIds: ['cue-1'] },
        cues,
        10,
        80,
      ),
    ).toEqual({ ok: false, reason: 'ungrounded_output' });
  });

  it('requires exact top-level model fields', () => {
    expect(
      validateModelOutput(
        {
          bridge: 'The product model is the first anchor.',
          sourceCueIds: ['cue-1'],
          extra: true,
        },
        cues,
        20,
        200,
      ),
    ).toEqual({ ok: false, reason: 'invalid_schema' });

    expect(validateModelOutput(null, cues, 20, 200)).toEqual({
      ok: false,
      reason: 'invalid_schema',
    });
  });

  it('is a lexical provenance check, not a semantic truth proof', () => {
    const reorderedClaim = validateBridgeCandidate(
      {
        bridge: 'Streaming is the testnet.',
        sourceCueIds: ['cue-2', 'cue-3'],
      },
      cues,
      10,
      80,
    );
    expect(reorderedClaim.ok).toBe(true);
  });

  it('bounds generated character budgets', () => {
    expect(bridgeMaxChars(1)).toBe(24);
    expect(bridgeMaxChars(12)).toBe(96);
    expect(bridgeMaxChars(999)).toBe(1_800);
  });
});

describe('adapt response shape', () => {
  it('accepts safe live metadata on success and validator detail on failure', () => {
    const meta = {
      httpStatus: 200,
      servedModel: 'deepseek-v4p1-flash-1214-ultrafast',
      finishReason: 'stop',
      durationMs: 1_760.3,
      usage: { promptTokens: 120, completionTokens: 48, totalTokens: 168 },
    };
    expect(
      validateAdaptResponseShape({
        ok: true,
        requestId: 'req-1',
        bridge: 'The product model is the first anchor.',
        sourceCueIds: ['cue-1'],
        bridgeWords: 7,
        servedModel: meta.servedModel,
        providerMode: 'live',
        providerLabel: 'LIVE · FIREWORKS',
        meta,
      }),
    ).toBe(true);
    expect(
      validateAdaptResponseShape({
        ok: false,
        requestId: 'req-1',
        reason: 'validator_rejection',
        servedModel: meta.servedModel,
        providerMode: 'live',
        providerLabel: 'LIVE · FIREWORKS',
        meta,
        validatorDetail: 'ungrounded_output',
      }),
    ).toBe(true);
  });

  it('rejects malformed metadata and unknown finish reasons', () => {
    expect(
      validateAdaptResponseShape({
        ok: true,
        requestId: 'req-1',
        bridge: 'The product model is the first anchor.',
        sourceCueIds: ['cue-1'],
        bridgeWords: 7,
        servedModel: null,
        providerMode: 'test',
        providerLabel: 'TEST / REPLAY',
        meta: {
          httpStatus: 200,
          servedModel: null,
          finishReason: 'raw_reasoning',
          durationMs: 10,
          usage: null,
        },
      }),
    ).toBe(false);
  });
});
