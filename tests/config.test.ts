import { describe, expect, it } from 'vitest';
import { readServerConfig, publicProviderStatus } from '../server/config';
import { runLiveFireworksProvider } from '../server/liveFireworks';
import { ProviderError } from '../server/errors';

describe('server provider gates', () => {
  it('defaults to the permanently labeled TEST / REPLAY provider', () => {
    const config = readServerConfig({});
    expect(config.providerMode).toBe('test');
    expect(config.providerLabel).toBe('TEST / REPLAY');
    expect(config.network).toBe(false);
    expect(config.liveAvailable).toBe(false);
    expect(config.model).toBeNull();
  });

  it('keeps live disabled when approval, key, or model is missing', () => {
    const missingApproval = readServerConfig({
      LANDBEAT_PROVIDER: 'live',
      FIREWORKS_API_KEY: 'test-key-not-real',
      FIREWORKS_MODEL: 'test-model',
    });
    expect(missingApproval.providerMode).toBe('test');
    expect(missingApproval.liveRequestedButDisabled).toBe(true);

    const missingModel = readServerConfig({
      LANDBEAT_PROVIDER: 'live',
      LANDBEAT_LIVE_APPROVED: '1',
      FIREWORKS_API_KEY: 'test-key-not-real',
    });
    expect(missingModel.providerMode).toBe('test');
    expect(missingModel.liveRequestedButDisabled).toBe(true);
  });

  it('enables live only with explicit approval, key, and model, and never exposes the key', () => {
    const config = readServerConfig({
      LANDBEAT_PROVIDER: 'live',
      LANDBEAT_LIVE_APPROVED: '1',
      FIREWORKS_API_KEY: 'secret-key-never-public',
      FIREWORKS_MODEL: 'auto',
    });
    expect(config.providerMode).toBe('live');
    expect(config.providerLabel).toBe('LIVE · FIREWORKS');
    expect(config.network).toBe(true);
    expect(config.model).toBe('auto');

    const status = JSON.stringify(publicProviderStatus(config));
    expect(status).not.toContain('secret-key-never-public');
    expect(status).not.toContain('FIREWORKS_API_KEY');
  });

  it('keeps replay offline and labeled test/replay', () => {
    const config = readServerConfig({ LANDBEAT_PROVIDER: 'replay' });
    expect(config.providerMode).toBe('replay');
    expect(config.providerLabel).toBe('TEST / REPLAY');
    expect(config.network).toBe(false);
  });

  it('refuses to call live provider when live gates are not configured', async () => {
    const config = readServerConfig({});
    await expect(
      runLiveFireworksProvider(
        {
          requestId: 'req-no-live',
          budgetWords: 4,
          maxChars: 32,
          paceWpm: 140,
          transitionMarginMs: 1_500,
          remainingCues: [{ id: 'cue-1', text: 'One cue only.' }],
          coveredCueIds: [],
        },
        config,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ reason: 'live_not_approved' } satisfies Partial<ProviderError>);
  });
});
