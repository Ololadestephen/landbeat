import { describe, expect, it } from 'vitest';
import { clampFallbackWpm, computePaceStats } from '../src/core/pace';

describe('pace proxy estimator', () => {
  it('uses the configured fallback when there are no samples', () => {
    const stats = computePaceStats([], 140);
    expect(stats.estimateWpm).toBe(140);
    expect(stats.usedFallback).toBe(true);
    expect(stats.cleanSamples).toBe(0);
    expect(stats.lowerBoundWpm).toBe(77);
    expect(stats.upperBoundWpm).toBe(245);
  });

  it('moves down for slow clean cue gaps but stays bounded', () => {
    const stats = computePaceStats(
      [
        { cueId: 'cue-1', words: 14, elapsedMs: 10_000 },
        { cueId: 'cue-2', words: 14, elapsedMs: 10_000 },
      ],
      140,
    );

    expect(stats.cleanSamples).toBe(2);
    expect(stats.medianWpm).toBe(84);
    expect(stats.estimateWpm).toBe(112);
    expect(stats.estimateWpm).toBeLessThan(140);
    expect(stats.estimateWpm).toBeGreaterThanOrEqual(stats.lowerBoundWpm);
  });

  it('excludes pause-length gaps and falls back when no clean gaps remain', () => {
    const paused = computePaceStats(
      [{ cueId: 'cue-1', words: 14, elapsedMs: 16_000 }],
      140,
    );
    expect(paused.pauseSamples).toBe(1);
    expect(paused.cleanSamples).toBe(0);
    expect(paused.usedFallback).toBe(true);
    expect(paused.estimateWpm).toBe(140);

    const mixed = computePaceStats(
      [
        { cueId: 'cue-1', words: 14, elapsedMs: 10_000 },
        { cueId: 'cue-2', words: 14, elapsedMs: 16_000 },
      ],
      140,
    );
    expect(mixed.cleanSamples).toBe(1);
    expect(mixed.pauseSamples).toBe(1);
    expect(mixed.estimateWpm).toBe(121.3);
  });

  it('excludes too-fast and too-short outlier samples', () => {
    const stats = computePaceStats(
      [
        { cueId: 'cue-1', words: 14, elapsedMs: 1_000 },
        { cueId: 'cue-2', words: 14, elapsedMs: 900 },
        { cueId: 'cue-3', words: 0, elapsedMs: 5_000 },
      ],
      140,
    );
    expect(stats.outlierSamples).toBe(3);
    expect(stats.cleanSamples).toBe(0);
    expect(stats.usedFallback).toBe(true);
  });

  it('clamps extreme clean medians to the bounded range', () => {
    const slow = computePaceStats(
      Array.from({ length: 10 }, (_, index) => ({
        cueId: `cue-${index}`,
        words: 50,
        elapsedMs: 50_000,
      })),
      140,
    );
    expect(slow.estimateWpm).toBe(77);

    const fast = computePaceStats(
      Array.from({ length: 10 }, (_, index) => ({
        cueId: `cue-${index}`,
        words: 50,
        elapsedMs: 9_000,
      })),
      140,
    );
    expect(fast.estimateWpm).toBe(245);
  });

  it('clamps the configured fallback to a safe range', () => {
    expect(clampFallbackWpm(20)).toBe(60);
    expect(clampFallbackWpm(999)).toBe(240);
    expect(clampFallbackWpm(Number.NaN)).toBe(140);
  });
});
