import { test as base, expect, type Page } from '@playwright/test';

const test = base.extend<{ externalRequests: string[] }>({
  externalRequests: async ({ page }, use) => {
    const externalRequests: string[] = [];
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
        await route.continue();
      } else {
        externalRequests.push(url.href);
        await route.abort();
      }
    });
    await use(externalRequests);
    expect(
      externalRequests,
      'Automated E2E tests must not contact external hosts.',
    ).toEqual([]);
  },
});

const CUSTOM_SCRIPT = [
  'This cue has just a few words.',
  'The next source cue carries another point.',
  'We close with exactly ten words in this final line.',
].join('\n');

async function loadApp(page: Page): Promise<void> {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('setup-stage')).toBeVisible();
  await expect(page.getByTestId('provider-badge')).toContainText('TEST / REPLAY');
  await expect(page.getByTestId('provider-badge')).toContainText('NO NETWORK');
}

async function closingTextFromSetup(page: Page): Promise<string> {
  const text = await page
    .locator('[data-closing="true"] .cue-copy p')
    .textContent();
  return text?.trim() ?? '';
}

async function stageText(page: Page): Promise<string> {
  return (await page.getByTestId('stage-cue-text').textContent())?.trim() ?? '';
}

async function activeTestId(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      (document.activeElement as HTMLElement | null)?.getAttribute('data-testid') ??
      document.activeElement?.tagName ??
      null,
  );
}

function trackAdaptRequests(page: Page): string[] {
  const adaptRequests: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/adapt'
    ) {
      adaptRequests.push(request.url());
    }
  });
  return adaptRequests;
}

async function waitForStagedBridge(page: Page): Promise<void> {
  await expect(page.getByTestId('telemetry-headline')).toContainText(
    'Bridge validated early · held privately',
    { timeout: 4_000 },
  );
}

test('Adapt starts the request on C before Space, stages privately, and first Space yields the bridge', async ({
  page,
}) => {
  await loadApp(page);
  const closingText = await closingTextFromSetup(page);
  const adaptRequests = trackAdaptRequests(page);
  await expect(page.getByTestId('mode-adapt')).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('r');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'presenting');
  expect(await activeTestId(page)).toBe('run-stage');
  const frozenText = await stageText(page);

  await page.keyboard.press('c');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
  await expect(page.getByTestId('cut-timer')).toContainText('Cut 20s');
  expect(await stageText(page)).toBe(frozenText);
  await expect.poll(() => adaptRequests.length).toBe(1);

  // The response may validate while the speaker is still reading. The cue stays frozen.
  await waitForStagedBridge(page);
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
  expect(await stageText(page)).toBe(frozenText);
  await expect(page.getByTestId('cut-to-validated')).toHaveText(/\d+ms/);
  await expect(page.getByTestId('served-model')).toHaveText('not returned');
  await expect(page.getByTestId('fallback-reason')).toHaveText('none');
  const budgetAtCut = parseInt(
    (await page.getByTestId('budget-at-cut').textContent()) ?? '0',
    10,
  );
  expect(budgetAtCut).toBeGreaterThan(0);

  // First Space is the gate: no wait state, bridge appears immediately.
  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'bridge');
  const bridgeText = await stageText(page);
  expect(bridgeText).not.toBe(frozenText);
  expect(bridgeText).toContain('product model');
  await expect(page.getByTestId('next-advance-margin')).toHaveText(/^[+−]\d+\.\ds$/);
  const readyBudget = parseInt(
    (await page.getByTestId('budget-at-ready').textContent()) ?? '0',
    10,
  );
  expect(readyBudget).toBeGreaterThan(0);

  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'closing');
  expect(await stageText(page)).toBe(closingText);

  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'finished');
  expect(await activeTestId(page)).toBe('run-finished-heading');
  await expect(page.getByTestId('finish-summary')).toContainText('Adapted bridge');
  await expect(page.getByTestId('finish-summary')).toContainText(
    'served model: not returned',
  );

  await page.locator('.telemetry-details summary').click();
  const telemetryText = (await page.getByTestId('telemetry-json').textContent()) ?? '';
  const telemetry = JSON.parse(telemetryText) as Record<string, unknown>;
  expect(telemetry.providerMode).toBe('test');
  expect(telemetry.providerLabel).toBe('TEST / REPLAY');
  expect(telemetry.servedModel).toBeNull();
  expect(telemetry.decision).toBe('adapted');
  expect(telemetry.fallbackReason).toBeNull();
  expect(telemetry.requestId).not.toBeNull();
  expect(telemetry.elapsedCutToValidatedMs).toBeGreaterThanOrEqual(0);
  expect(telemetry.nextAdvanceMarginMs).not.toBeNull();
  expect(telemetry.estimatedBridgeReadMs).not.toBeNull();
  expect(Number(telemetry.bridgeWords)).toBeLessThanOrEqual(readyBudget);
  expect(telemetryText).not.toContain(closingText);
  expect(telemetryText).not.toContain(bridgeText);
  expect(telemetryText).not.toContain('This rehearsal script introduces Meter');

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('setup-stage')).toBeVisible();
  expect(await activeTestId(page)).toBe('start-run');

  // A fresh cut starts a fresh request and a clean clock.
  await page.keyboard.press('r');
  await page.keyboard.press('c');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
  await expect.poll(() => adaptRequests.length).toBe(2);
  await expect(page.getByTestId('cut-timer')).toContainText('Cut 20s');
});

test('Prepared Close never calls the provider and pairs with Adapt from the same start', async ({
  page,
}) => {
  await loadApp(page);
  const closingText = await closingTextFromSetup(page);
  const adaptRequests = trackAdaptRequests(page);

  await page.keyboard.press('m');
  await expect(page.getByTestId('mode-prepared')).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('r');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'presenting');
  const frozenText = await stageText(page);
  await page.keyboard.press('c');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
  await expect(page.getByTestId('telemetry-headline')).toContainText('Prepared Close mode');
  await page.waitForTimeout(150);
  expect(adaptRequests).toHaveLength(0);
  expect(await stageText(page)).toBe(frozenText);

  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'closing');
  expect(await stageText(page)).toBe(closingText);
  expect(adaptRequests).toHaveLength(0);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'finished');
  expect(await activeTestId(page)).toBe('run-finished-heading');

  await page.getByTestId('run-other-mode').click();
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'presenting');
  await expect(page.getByTestId('run-stage')).toContainText('Adapt');
  expect(await activeTestId(page)).toBe('run-stage');

  await page.keyboard.press('c');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
  await expect.poll(() => adaptRequests.length).toBe(1);
  await waitForStagedBridge(page);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'bridge');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'closing');
  expect(await stageText(page)).toBe(closingText);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'finished');

  await expect(page.getByTestId('pair-same')).toHaveText('Same start & pace');
  const rows = page.locator('.pair-table tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Prepared Close');
  await expect(rows.nth(1)).toContainText('Adapt');
  await expect(rows.nth(1)).toContainText('Adapted bridge');

  await page.locator('.telemetry-details summary').click();
  const telemetry = JSON.parse(
    (await page.getByTestId('telemetry-json').textContent()) ?? '{}',
  ) as Record<string, unknown>;
  expect(telemetry.mode).toBe('adapt');
  expect(telemetry.startCueId).toBe('cue-1');
  expect(telemetry.paceWpm).toBe(140);
  expect(telemetry.fallbackWpm).toBe(140);
  expect(telemetry.nextAdvanceMarginMs).not.toBeNull();
});

test('early first Space while the request is pending yields Prepared Close immediately and ignores late completion', async ({
  page,
}) => {
  await loadApp(page);
  const closingText = await closingTextFromSetup(page);
  const adaptRequests = trackAdaptRequests(page);
  await page.getByTestId('mock-scenario').selectOption('slow');

  await page.keyboard.press('r');
  const frozenText = await stageText(page);
  await page.keyboard.press('c');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
  await expect.poll(() => adaptRequests.length).toBe(1);

  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'closing');
  expect(await stageText(page)).toBe(closingText);
  await expect(page.getByTestId('fallback-reason')).toContainText(
    'bridge still pending at first advance',
  );
  await expect(page.getByTestId('telemetry-headline')).toContainText(
    'Prepared fallback · bridge still pending at first advance',
  );
  await expect(page.locator('.ignored-note')).toBeVisible();

  // Let the 6s mock delay pass: the late completion must not overwrite the closing.
  await page.waitForTimeout(6_500);
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'closing');
  expect(await stageText(page)).toBe(closingText);
  expect(await stageText(page)).not.toBe(frozenText);

  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'finished');
  await expect(page.getByTestId('finish-summary')).toContainText(
    'Prepared Close used · bridge still pending at first advance',
  );
});

test('timeout stages privately while reading and first Space yields Prepared Close immediately', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-12-18T12:00:00Z') });
  await loadApp(page);
  const closingText = await closingTextFromSetup(page);
  const adaptRequests = trackAdaptRequests(page);
  await page.getByTestId('mock-scenario').selectOption('slow');

  await page.keyboard.press('r');
  const frozenText = await stageText(page);
  await page.keyboard.press('c');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
  await expect.poll(() => adaptRequests.length).toBe(1);

  await page.clock.fastForward(4_500);
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
  expect(await stageText(page)).toBe(frozenText);
  await expect(page.getByTestId('telemetry-headline')).toContainText(
    'Prepared fallback staged · timeout',
  );
  await expect(page.getByTestId('fallback-reason')).toHaveText('timeout');

  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'closing');
  expect(await stageText(page)).toBe(closingText);
});

for (const scenario of ['provider_error', 'invalid_schema'] as const) {
  test(`${scenario} stages privately and first Space shows the exact close immediately`, async ({
    page,
  }) => {
    await loadApp(page);
    const closingText = await closingTextFromSetup(page);
    const adaptRequests = trackAdaptRequests(page);
    await page.getByTestId('mock-scenario').selectOption(scenario);

    await page.keyboard.press('r');
    const frozenText = await stageText(page);
    await page.keyboard.press('c');
    await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
    await expect.poll(() => adaptRequests.length).toBe(1);

    const expectedLabel =
      scenario === 'provider_error' ? 'provider error' : 'invalid schema';
    await expect(page.getByTestId('telemetry-headline')).toContainText(
      `Prepared fallback staged · ${expectedLabel}`,
      { timeout: 4_000 },
    );
    await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
    expect(await stageText(page)).toBe(frozenText);
    await expect(page.getByTestId('fallback-reason')).toHaveText(expectedLabel);

    await page.keyboard.press('Space');
    await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'closing');
    expect(await stageText(page)).toBe(closingText);
    await page.keyboard.press('Space');
    await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'finished');
    await expect(page.getByTestId('finish-summary')).toContainText(
      `Prepared Close used · ${expectedLabel}`,
    );
  });
}

test('nonpositive cut budget makes no request and first Space shows Prepared Close immediately', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-12-18T12:00:00Z') });
  await loadApp(page);
  const closingText = await closingTextFromSetup(page);
  const adaptRequests = trackAdaptRequests(page);
  const fallback = page.getByTestId('fallback-wpm');
  await fallback.fill('60');
  await fallback.press('Enter');
  await expect(fallback).toHaveValue('60');

  await page.keyboard.press('r');
  const frozenText = await stageText(page);
  await page.keyboard.press('c');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
  await expect(page.getByTestId('budget-at-cut')).toHaveText('-6w');
  await expect(page.getByTestId('telemetry-headline')).toContainText(
    'No bridge request at cut · conservative overrun',
  );
  await page.waitForTimeout(100);
  expect(adaptRequests).toHaveLength(0);
  expect(await stageText(page)).toBe(frozenText);

  await page.clock.fastForward(5_000);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'closing');
  expect(await stageText(page)).toBe(closingText);
  await expect(page.getByTestId('budget-at-ready')).toHaveText('0w');
  await expect(page.getByTestId('fallback-reason')).toHaveText('no bridge budget');
  expect(adaptRequests).toHaveLength(0);

  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'finished');
  await expect(page.getByTestId('finish-summary')).toContainText(
    'Prepared Close used · no bridge budget',
  );
});

test('overrun at first advance invalidates the pending request and shows the exact close immediately', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-12-18T12:00:00Z') });
  await loadApp(page);
  const adaptRequests = trackAdaptRequests(page);
  await page.getByTestId('script-input').fill(CUSTOM_SCRIPT);
  await page.getByTestId('break-script').click();
  await expect(page.locator('[data-testid="cue-list"] li')).toHaveCount(3);
  const closingText = await closingTextFromSetup(page);
  const fallback = page.getByTestId('fallback-wpm');
  await fallback.fill('60');
  await fallback.press('Enter');

  await page.keyboard.press('r');
  await page.keyboard.press('c');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
  await expect.poll(() => adaptRequests.length).toBe(1);
  await page.clock.fastForward(14_000);
  await page.keyboard.press('Space');

  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'closing');
  expect(await stageText(page)).toBe(closingText);
  await expect(page.getByTestId('budget-at-ready')).toHaveText('-6w');
  await expect(page.getByTestId('telemetry-headline')).toHaveText('Overrun flagged');
  await expect(page.getByTestId('fallback-reason')).toHaveText(
    'overrun — locked close alone does not fit',
  );
  await expect(page.getByTestId('stage-status')).toContainText(
    'locked close alone needs 10 words; 4 fit at first advance',
  );
  await expect(page.locator('.ignored-note')).toBeVisible();

  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'finished');
  await expect(page.getByTestId('finish-summary')).toContainText(
    'Overrun flagged honestly · locked close needs 10w; 4w fit at first advance',
  );
});

test('slow rehearsal pace reduces the request budget and first Space still yields the bridge immediately', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-12-18T12:00:00Z') });
  await loadApp(page);
  const adaptRequests = trackAdaptRequests(page);

  await page.getByTestId('rehearse-button').click();
  await expect(page.getByTestId('rehearsal-stage')).toBeVisible();
  expect(await activeTestId(page)).toBe('rehearsal-stage');

  await page.clock.fastForward(9_000);
  await page.keyboard.press('Space');
  await page.clock.fastForward(9_000);
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');

  await expect(page.getByTestId('setup-stage')).toBeVisible();
  await expect(page.getByTestId('pace-estimate')).toHaveText('110');
  expect(await activeTestId(page)).toBe('start-run');

  await page.keyboard.press('r');
  await page.keyboard.press('c');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
  await expect.poll(() => adaptRequests.length).toBe(1);
  await expect(page.getByTestId('requested-budget')).toHaveText('9w');
  await waitForStagedBridge(page);
  await page.clock.fastForward(1_000);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'bridge');
  const readyBudget = parseInt(
    (await page.getByTestId('budget-at-ready').textContent()) ?? '0',
    10,
  );
  expect(readyBudget).toBeGreaterThanOrEqual(18);
  expect(readyBudget).toBeLessThanOrEqual(20);
  await expect(page.getByText('Pace proxy 110 wpm')).toBeVisible();
});

test('focus on an interactive button activates it once and first advance is immediate', async ({
  page,
}) => {
  await loadApp(page);
  const adaptRequests = trackAdaptRequests(page);
  await page.getByTestId('start-run').click();
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'presenting');
  expect(await activeTestId(page)).toBe('run-stage');

  await page.keyboard.press('c');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'cut-reading');
  await expect.poll(() => adaptRequests.length).toBe(1);
  await waitForStagedBridge(page);

  await page.keyboard.press('Tab');
  expect(await activeTestId(page)).toBe('advance-button');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('run-stage')).toHaveAttribute('data-phase', 'bridge');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('setup-stage')).toBeVisible();
  expect(await activeTestId(page)).toBe('start-run');
});

test('server contract: status is offline, duplicate ids are rejected, and inputs are bounded', async ({
  request,
}) => {
  const statusResponse = await request.get('/api/status');
  expect(statusResponse.status()).toBe(200);
  expect(new URL(statusResponse.url()).hostname).toBe('127.0.0.1');
  const status = (await statusResponse.json()) as Record<string, unknown>;
  expect(status.providerMode).toBe('test');
  expect(status.providerLabel).toBe('TEST / REPLAY');
  expect(status.network).toBe(false);
  expect(JSON.stringify(status)).not.toContain('apiKey');

  const htmlResponse = await request.get('/');
  expect(htmlResponse.status()).toBe(200);
  expect(htmlResponse.headers()['content-security-policy']).toContain(
    "default-src 'self'",
  );
  expect(htmlResponse.headers()['x-content-type-options']).toBe('nosniff');
  expect(htmlResponse.headers()['referrer-policy']).toBe('no-referrer');

  const requestId = `api-dup-${Date.now()}`;
  const payload = {
    requestId,
    budgetWords: 12,
    maxChars: 96,
    paceWpm: 140,
    transitionMarginMs: 1_500,
    remainingCues: [
      { id: 'cue-1', text: 'The product model is the first anchor.' },
      { id: 'cue-2', text: 'Streaming is the second anchor.' },
    ],
    coveredCueIds: ['cue-0'],
    testScenario: 'ok',
  };

  const first = await request.post('/api/adapt', { data: payload });
  expect(first.status()).toBe(200);
  const firstBody = (await first.json()) as Record<string, unknown>;
  expect(firstBody.ok).toBe(true);
  expect(firstBody.providerMode).toBe('test');
  expect(firstBody.providerLabel).toBe('TEST / REPLAY');
  expect(firstBody.servedModel).toBeNull();
  expect(Number(firstBody.bridgeWords)).toBeLessThanOrEqual(12);

  const duplicate = await request.post('/api/adapt', { data: payload });
  expect(duplicate.status()).toBe(409);
  expect(await duplicate.json()).toMatchObject({
    ok: false,
    requestId,
    reason: 'duplicate_request',
  });

  const nonpositive = await request.post('/api/adapt', {
    data: { ...payload, requestId: `api-zero-${Date.now()}`, budgetWords: 0 },
  });
  expect(nonpositive.status()).toBe(400);
  expect(await nonpositive.json()).toMatchObject({
    ok: false,
    reason: 'invalid_schema',
  });

  const oversized = await request.post('/api/adapt', {
    data: {
      ...payload,
      requestId: `api-big-${Date.now()}`,
      remainingCues: [{ id: 'cue-1', text: 'x'.repeat(30_000) }],
    },
  });
  expect(oversized.status()).toBe(413);
  expect(await oversized.json()).toMatchObject({
    ok: false,
    reason: 'invalid_schema',
  });
});
