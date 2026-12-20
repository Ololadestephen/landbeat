import type { Decision, FallbackReason, NumericUsage, RunMode } from '../core/types';

export function formatSeconds(ms: number, digits = 1): string {
  return `${(Math.max(0, ms) / 1_000).toFixed(digits)}s`;
}

export function formatClock(ms: number): string {
  const totalTenths = Math.floor(Math.max(0, ms) / 100);
  const minutes = Math.floor(totalTenths / 600);
  const seconds = (totalTenths % 600) / 10;
  return `${String(minutes).padStart(2, '0')}:${seconds.toFixed(1).padStart(4, '0')}`;
}

export function formatSignedMs(ms: number): string {
  const sign = ms >= 0 ? '+' : '−';
  return `${sign}${(Math.abs(ms) / 1_000).toFixed(1)}s`;
}

export function formatUsage(usage: NumericUsage | null): string {
  if (!usage) {
    return '—';
  }
  const prompt = usage.promptTokens ?? '—';
  const completion = usage.completionTokens ?? '—';
  const total = usage.totalTokens ?? '—';
  return `${prompt} / ${completion} / ${total} tok`;
}

export function formatMs(ms: number | null): string {
  if (ms === null) {
    return '—';
  }
  return `${Math.round(ms)}ms`;
}

export function modeLabel(mode: RunMode): string {
  return mode === 'prepared' ? 'Prepared Close' : 'Adapt';
}

export function decisionLabel(decision: Decision): string {
  switch (decision) {
    case 'prepared_mode':
      return 'Prepared Close';
    case 'adapted':
      return 'Adapted bridge';
    case 'overrun':
      return 'Overrun';
    case 'fallback':
      return 'Prepared fallback';
    case 'normal_complete':
      return 'No cut';
    default:
      return 'Pending';
  }
}

export function fallbackLabel(reason: FallbackReason | null): string {
  if (!reason) {
    return 'none';
  }
  const labels: Record<FallbackReason, string> = {
    no_budget: 'no bridge budget',
    overrun: 'overrun — locked close alone does not fit',
    no_remaining_cues: 'no remaining cues',
    timeout: 'timeout',
    provider_error: 'provider error',
    invalid_schema: 'invalid schema',
    envelope_invalid: 'invalid response envelope',
    missing_content: 'missing completion content',
    truncated_completion: 'truncated completion (length)',
    malformed_json: 'malformed JSON completion',
    validator_rejection: 'bridge validator rejection',
    over_budget: 'over budget',
    ungrounded_output: 'unsupported words',
    empty_output: 'empty output',
    early_advance: 'bridge still pending at first advance',
    stale_response: 'stale response ignored',
    aborted: 'request aborted',
    duplicate_request: 'duplicate request',
    server_unavailable: 'server unavailable',
    live_not_approved: 'live not approved',
  };
  return labels[reason];
}
