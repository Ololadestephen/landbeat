import { validateAdaptResponseShape } from '../core/contracts';
import type {
  AdaptRequest,
  AdaptResponse,
  ProviderMode,
} from '../core/types';

export async function requestBridge(
  request: AdaptRequest,
  signal: AbortSignal,
  fallbackProvider: { providerMode: ProviderMode; providerLabel: string },
): Promise<AdaptResponse> {
  const response = await fetch('/api/adapt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
    cache: 'no-store',
  });

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    return {
      ok: false,
      requestId: request.requestId,
      reason: response.status === 409 ? 'duplicate_request' : 'invalid_schema',
      providerMode: fallbackProvider.providerMode,
      providerLabel: fallbackProvider.providerLabel,
      meta: null,
      validatorDetail: null,
    };
  }

  if (!validateAdaptResponseShape(body)) {
    return {
      ok: false,
      requestId: request.requestId,
      reason: response.status === 409 ? 'duplicate_request' : 'invalid_schema',
      providerMode: fallbackProvider.providerMode,
      providerLabel: fallbackProvider.providerLabel,
      meta: null,
      validatorDetail: null,
    };
  }

  if (body.requestId !== request.requestId) {
    return {
      ok: false,
      requestId: request.requestId,
      reason: 'invalid_schema',
      providerMode: body.providerMode,
      providerLabel: body.providerLabel,
      meta: null,
      validatorDetail: null,
    };
  }

  if (!response.ok && body.ok) {
    return {
      ok: false,
      requestId: request.requestId,
      reason:
        response.status === 409 ? 'duplicate_request' : 'server_unavailable',
      providerMode: body.providerMode,
      providerLabel: body.providerLabel,
      meta: null,
      validatorDetail: null,
    };
  }

  return body;
}
