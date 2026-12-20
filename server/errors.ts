import type { FallbackReason, ProviderCallMeta } from '../src/core/types';

export class ProviderError extends Error {
  readonly reason: FallbackReason;
  readonly upstreamStatus: number | null;
  readonly servedModel: string | null;
  readonly meta: ProviderCallMeta | null;

  constructor(
    reason: FallbackReason,
    options: {
      upstreamStatus?: number;
      servedModel?: string | null;
      meta?: ProviderCallMeta | null;
      message?: string;
    } = {},
  ) {
    super(options.message ?? reason);
    this.name = 'ProviderError';
    this.reason = reason;
    this.upstreamStatus = options.upstreamStatus ?? options.meta?.httpStatus ?? null;
    this.servedModel = options.servedModel ?? options.meta?.servedModel ?? null;
    this.meta = options.meta ?? null;
  }
}
