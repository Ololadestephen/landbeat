import { REQUEST_TIMEOUT_MS } from '../src/core/constants';
import type { ProviderMode, ProviderStatus } from '../src/core/types';

export type ServerConfig = {
  port: number;
  providerMode: ProviderMode;
  providerLabel: string;
  network: boolean;
  liveAvailable: boolean;
  model: string | null;
  requestTimeoutMs: number;
  liveTimeoutMs: number;
  testSlowDelayMs: number;
  apiKey: string | null;
  baseUrl: string;
  liveRequestedButDisabled: boolean;
};

function parsePort(raw: string | undefined): number {
  const parsed = Number(raw ?? 4173);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65_535) {
    return 4173;
  }
  return parsed;
}

export function readServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const requested = (env.LANDBEAT_PROVIDER ?? 'test').trim().toLowerCase();
  const apiKey = env.FIREWORKS_API_KEY?.trim() || null;
  const model = env.FIREWORKS_MODEL?.trim() || null;
  const liveApproved = env.LANDBEAT_LIVE_APPROVED === '1';
  const liveReady =
    requested === 'live' && liveApproved && Boolean(apiKey) && Boolean(model);
  const providerMode: ProviderMode = liveReady
    ? 'live'
    : requested === 'replay'
      ? 'replay'
      : 'test';
  const requestTimeoutMs = REQUEST_TIMEOUT_MS;

  return {
    port: parsePort(env.PORT),
    providerMode,
    providerLabel: liveReady ? 'LIVE · FIREWORKS' : 'TEST / REPLAY',
    network: liveReady,
    liveAvailable: liveReady,
    model: liveReady ? model : null,
    requestTimeoutMs,
    liveTimeoutMs: Math.max(500, requestTimeoutMs - 500),
    testSlowDelayMs: 6_000,
    apiKey,
    baseUrl: (env.FIREWORKS_BASE_URL ?? 'https://api.fireworks.ai/inference/v1').replace(
      /\/$/u,
      '',
    ),
    liveRequestedButDisabled: requested === 'live' && !liveReady,
  };
}

export function publicProviderStatus(config: ServerConfig): ProviderStatus {
  return {
    providerMode: config.providerMode,
    providerLabel: config.providerLabel,
    network: config.network,
    liveAvailable: config.liveAvailable,
    model: config.model,
    requestTimeoutMs: config.requestTimeoutMs,
    liveApprovalRequired: true,
  };
}
