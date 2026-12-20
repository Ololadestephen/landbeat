import { describe, expect, it } from 'vitest';
import { computeBudgetAtCut, computeBudgetAtReady } from '../src/core/budget';

describe('cut budget math', () => {
  it('subtracts the entire active cue and margin, then the locked close', () => {
    const result = computeBudgetAtCut({
      remainingTimeMs: 20_000,
      currentCueWords: 10,
      closingWords: 12,
      paceWpm: 140,
      transitionMarginMs: 1_500,
    });

    expect(result.currentCueTimeMs).toBe(4_285.7);
    expect(result.availableWords).toBe(33);
    expect(result.bridgeWords).toBe(21);
    expect(result.overrun).toBe(false);
  });

  it('returns zero or negative bridge budgets without hiding overrun', () => {
    const exactClosing = computeBudgetAtReady({
      remainingTimeMs: 6_500,
      closingWords: 10,
      paceWpm: 120,
      transitionMarginMs: 1_500,
    });
    expect(exactClosing.availableWords).toBe(10);
    expect(exactClosing.bridgeWords).toBe(0);
    expect(exactClosing.overrun).toBe(false);

    const overrun = computeBudgetAtReady({
      remainingTimeMs: 5_000,
      closingWords: 10,
      paceWpm: 120,
      transitionMarginMs: 1_500,
    });
    expect(overrun.availableWords).toBe(7);
    expect(overrun.bridgeWords).toBe(-3);
    expect(overrun.overrun).toBe(true);
  });

  it('recomputes at ready time with actual remaining time and no cue time', () => {
    const result = computeBudgetAtReady({
      remainingTimeMs: 10_000,
      closingWords: 10,
      paceWpm: 120,
      transitionMarginMs: 1_500,
    });

    expect(result.availableWords).toBe(17);
    expect(result.bridgeWords).toBe(7);
    expect(result.overrun).toBe(false);
  });

  it('flags overrun when the clock is already past the deadline', () => {
    const result = computeBudgetAtReady({
      remainingTimeMs: 0,
      closingWords: 8,
      paceWpm: 140,
      transitionMarginMs: 1_500,
    });

    expect(result.availableWords).toBe(0);
    expect(result.bridgeWords).toBe(-8);
    expect(result.overrun).toBe(true);
  });

  it('handles exact floating-point boundaries deterministically', () => {
    const result = computeBudgetAtReady({
      remainingTimeMs: 6_000,
      closingWords: 0,
      paceWpm: 120,
      transitionMarginMs: 0,
    });

    expect(result.availableWords).toBe(12);
  });
});
