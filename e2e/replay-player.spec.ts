/**
 * Replay Player E2E Tests
 *
 * Tests for the game replay page UI and playback controls.
 */

import {
  test,
  expect,
  type APIRequestContext,
  type CDPSession,
  type Locator,
  type Page,
} from '@playwright/test';
import { promises as fs } from 'node:fs';

import { seedCareerPilot } from './helpers/campaignSeeders';
import { clearBoardPercent } from './helpers/mobileBattle';

const COLD_NAVIGATION_TIMEOUT_MS = 60_000;

test.setTimeout(120_000);

// =============================================================================
// Test Helpers
// =============================================================================

/**
 * Navigate to an app route with enough budget for first-load Next compiles.
 */
async function gotoAppRoute(page: Page, path: string): Promise<void> {
  await page.goto(path, {
    waitUntil: 'domcontentloaded',
    timeout: COLD_NAVIGATION_TIMEOUT_MS,
  });
}

/**
 * Navigate to audit timeline page
 */
async function navigateToTimeline(page: Page): Promise<void> {
  await gotoAppRoute(page, '/audit/timeline');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500); // React hydration
}

/**
 * Navigate to pilots page
 */
async function navigateToPilots(page: Page): Promise<void> {
  await gotoAppRoute(page, '/gameplay/pilots');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
}

function buildReplayFixtureEvents(
  gameId: string,
): readonly Record<string, unknown>[] {
  const timestamp = '2026-06-25T00:00:00.000Z';
  return [
    {
      id: 'upload-e2e-0',
      gameId,
      sequence: 0,
      timestamp,
      type: 'game_created',
      turn: 1,
      phase: 'initiative',
      side: 'player',
      payload: {
        config: {
          mapRadius: 3,
          turnLimit: 0,
          victoryConditions: ['destruction'],
          optionalRules: [],
        },
        units: [
          {
            id: 'player-1',
            name: 'Atlas',
            side: 'player',
            unitRef: 'atlas-as7-d',
            pilotRef: 'pilot-1',
            gunnery: 4,
            piloting: 5,
          },
        ],
        hexTerrain: [
          {
            coordinate: { q: 0, r: 0 },
            elevation: 0,
            features: [],
          },
          {
            coordinate: { q: 1, r: 0 },
            elevation: 1,
            features: [],
          },
        ],
      },
    },
    {
      id: 'upload-e2e-1',
      gameId,
      sequence: 1,
      timestamp,
      type: 'movement_declared',
      turn: 1,
      phase: 'movement',
      actorId: 'player-1',
      side: 'player',
      payload: {
        unitId: 'player-1',
        from: { q: 0, r: 0 },
        to: { q: 1, r: 0 },
        facing: 1,
        movementType: 'walk',
        mpUsed: 1,
        heatGenerated: 0,
        path: [
          { q: 0, r: 0 },
          { q: 1, r: 0 },
        ],
      },
    },
    {
      id: 'upload-e2e-2',
      gameId,
      sequence: 2,
      timestamp,
      type: 'heat_generated',
      turn: 1,
      phase: 'heat',
      actorId: 'player-1',
      side: 'player',
      payload: {
        unitId: 'player-1',
        amount: 3,
        source: 'movement',
        newTotal: 3,
      },
    },
  ];
}

/** The same battle as a campaign records it, with the pilot for a name. */
function asCampaignBattle(
  events: readonly Record<string, unknown>[],
): readonly Record<string, unknown>[] {
  const [opening, ...rest] = events;
  const { config, units, ...payload } = opening.payload as {
    config: object;
    units: readonly object[];
  };
  return [
    {
      ...opening,
      payload: {
        ...payload,
        config: { ...config, contractId: 'contract-e2e' },
        units: units.map((unit) => ({ ...unit, name: 'MechWarrior 1' })),
      },
    },
    ...rest,
  ];
}

function buildReplayUploadFixture(events: readonly unknown[]): string {
  return events.map((event) => JSON.stringify(event)).join('\n');
}

function buildTimelineFixtureEvents(runId: string): readonly unknown[] {
  const gameId = `timeline-export-${runId}`;
  const campaignId = `campaign-${runId}`;
  return [
    {
      id: `${runId}-timeline-1`,
      sequence: 1,
      timestamp: '2026-06-25T00:00:00.000Z',
      category: 'game',
      type: 'game_created',
      payload: { message: 'Timeline export seed created' },
      context: { gameId, campaignId },
    },
    {
      id: `${runId}-timeline-2`,
      sequence: 2,
      timestamp: '2026-06-25T00:01:00.000Z',
      category: 'campaign',
      type: 'PendingOutcomeAdded',
      payload: {
        campaignId,
        matchId: gameId,
        contractId: 'contract-export-proof',
        scenarioId: 'scenario-export-proof',
        queueLength: 1,
      },
      context: { gameId, campaignId },
    },
    {
      id: `${runId}-timeline-3`,
      sequence: 3,
      timestamp: '2026-06-25T00:02:00.000Z',
      category: 'game',
      type: 'game_ended',
      payload: { winner: 'player', reason: 'destruction' },
      context: { gameId, campaignId },
    },
  ];
}

async function seedAuditTimelineEvents(
  page: Page,
  events: readonly unknown[],
): Promise<void> {
  await page.waitForFunction(
    () =>
      Boolean(
        (
          window as unknown as {
            __EVENT_STORE__?: {
              clear?: unknown;
              appendBatch?: unknown;
            };
          }
        ).__EVENT_STORE__?.appendBatch,
      ),
    undefined,
    { timeout: 15_000 },
  );
  await page.evaluate((seedEvents) => {
    const store = (
      window as unknown as {
        __EVENT_STORE__?: {
          clear: () => void;
          appendBatch: (events: readonly unknown[]) => void;
        };
      }
    ).__EVENT_STORE__;
    if (!store) {
      throw new Error('E2E event store is not exposed');
    }
    store.clear();
    store.appendBatch(seedEvents);
  }, events);
}

function buildPostBattleReport(matchId: string): Record<string, unknown> {
  return {
    version: 1,
    matchId,
    winner: 'player',
    reason: 'destruction',
    turnCount: 1,
    units: [
      {
        unitId: 'player-1',
        side: 'player',
        designation: 'Atlas',
        damageDealt: 18,
        damageReceived: 0,
        kills: 1,
        heatProblems: 0,
        physicalAttacks: 0,
        xpPending: true,
      },
      {
        unitId: 'opponent-1',
        side: 'opponent',
        designation: 'Marauder',
        damageDealt: 0,
        damageReceived: 18,
        kills: 0,
        heatProblems: 0,
        physicalAttacks: 0,
        xpPending: true,
      },
    ],
    mvpUnitId: 'player-1',
    log: buildReplayFixtureEvents(matchId),
  };
}

async function seedCompletedMatchLog(
  request: APIRequestContext,
  matchId: string,
): Promise<void> {
  const response = await request.post('/api/matches', {
    data: buildPostBattleReport(matchId),
  });
  expect(response.status()).toBe(201);
  const body = (await response.json()) as { matchId?: string };
  expect(body.matchId).toBe(matchId);
}

// =============================================================================
// Test Suite: Audit Timeline Page
// =============================================================================

test.describe('Audit Timeline Page', () => {
  test('says what goes there while nothing has happened', async ({ page }) => {
    await navigateToTimeline(page);
    await expect(page.locator('h1')).toContainText('Event Timeline');
    await expect(page.getByText('No Campaign Is Open')).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Open Campaigns' }),
    ).toHaveAttribute('href', '/gameplay/campaigns');
    await expect(page.getByTestId('timeline-filters')).toHaveCount(0);
  });

  test('filters by category, searches, and opens an event', async ({
    page,
  }) => {
    await navigateToTimeline(page);
    await seedAuditTimelineEvents(page, buildTimelineFixtureEvents('filter'));
    await page.getByRole('button', { name: 'Refresh timeline' }).click();
    await expect(page.getByText('3 events')).toBeVisible();
    const waiting = page.getByRole('button', { name: /Battle Result Waiting/ });

    await page.getByLabel('Category').selectOption('Game Created');
    await expect(page.getByText('1 event', { exact: true })).toBeVisible();
    await expect(waiting).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear Filters' }).click();

    await page.getByLabel('Search events').fill('contract-export-proof');
    await expect(page.getByText('1 event', { exact: true })).toBeVisible();
    await expect(waiting).toBeVisible();
    await expect(waiting).not.toContainText('contract-export-proof');

    await waiting.click();
    const details = page.getByTestId('event-details');
    await expect(details).toContainText('Recorded');
    await details.getByText('Raw Data').click();
    await expect(details.locator('pre')).toContainText('contract-export-proof');
  });
});

// =============================================================================
// Test Suite: Pilot Career Tab
// =============================================================================

test.describe('Pilot Career Timeline Tab', () => {
  test('pilot detail page has Career History tab', async ({
    page,
  }, testInfo) => {
    await navigateToPilots(page);

    const pilotSeed = `${testInfo.workerIndex}-${Date.now()}`;
    const seededPilot = await seedCareerPilot(page, {
      name: `E2E Career Pilot ${pilotSeed}`,
      callsign: `Ledger ${pilotSeed}`,
      affiliation: 'E2E Test Command',
    });

    const pilotLink = page.locator(
      `a[href="/gameplay/pilots/${seededPilot.id}"]`,
    );
    await expect(pilotLink.first()).toBeVisible({ timeout: 5000 });
    await pilotLink.first().click();
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveURL(
      new RegExp(`/gameplay/pilots/${seededPilot.id}$`),
    );

    await expect(
      page.getByRole('heading', { name: seededPilot.name }).first(),
    ).toBeVisible({ timeout: 5000 });
    await expect(
      page.getByText(`"${seededPilot.callsign}"`).first(),
    ).toBeVisible();

    // Check for Career History tab
    const careerTab = page.getByRole('tab', { name: /Career History/i });
    await expect(careerTab).toBeVisible({ timeout: 5000 });

    // Click career tab
    await careerTab.click();

    // Should show career history content
    await expect(careerTab).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.getByRole('button', { name: 'Refresh timeline' }),
    ).toBeVisible();
    await expect(page.getByText('No Events Yet')).toBeVisible();
  });
});

// =============================================================================
// Test Suite: Replay Page Navigation
// =============================================================================

test.describe('Game Replay Page', () => {
  test('game replay page shows error for non-existent game', async ({
    page,
  }) => {
    // Navigate to replay for a non-existent game
    await gotoAppRoute(page, '/gameplay/games/non-existent-game/replay');
    await expect(page.getByText('No Replay Loaded')).toBeVisible();
  });

  test('games page opens replay for a persisted completed match', async ({
    page,
    request,
  }, testInfo) => {
    const matchId = `completed-replay-${testInfo.workerIndex}-${Date.now()}`;
    await seedCompletedMatchLog(request, matchId);

    await gotoAppRoute(page, '/gameplay/games');
    await page.waitForLoadState('networkidle');

    // The seeded completed match must surface direct report and replay actions.
    await expect(page.getByTestId(`game-card-${matchId}`)).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByTestId(`game-report-${matchId}`)).toBeVisible();
    await page.getByTestId(`game-replay-${matchId}`).click();

    await expect(page).toHaveURL(
      new RegExp(`/gameplay/games/${matchId}/replay$`),
    );
    await expect(page.getByTestId('replay-loaded-source')).toContainText(
      'Loaded from match log',
    );
    await page.getByTestId('replay-details-toggle').click();
    await expect(page.getByTestId('jsonl-loader-status')).toContainText(
      `match-log:${matchId}`,
    );
    await page.getByRole('button', { name: 'Close Replay Details' }).click();
    await expect(page.getByTestId('replay-event-count')).toContainText(
      '3 events',
    );
    await expect(
      page.locator('[role="slider"][aria-valuetext^="Event 0,"]'),
    ).toBeVisible({ timeout: 10000 });
  });
});

// =============================================================================
// Test Suite: Replay Library Browser Round-Trip
// =============================================================================

test.describe('Replay Library Browser Round-Trip', () => {
  test('opens a seeded quick replay and returns to the library list', async ({
    context,
    page,
  }) => {
    const gameId = 'library-e2e';
    const events = buildReplayFixtureEvents(gameId);

    await context.route('**/api/replay-library**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/api/replay-library') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            entries: [
              {
                id: gameId,
                replaySource: 'quick',
                path: `quick/${gameId}.jsonl`,
                createdAt: '2026-06-25T00:00:00.000Z',
                turns: 1,
                winner: 'player',
                bvTotal: 6000,
                playerSide: 'player',
                aiVariant: 'e2e-seeded',
              },
            ],
            total: 1,
          }),
        });
        return;
      }
      if (pathname === `/api/replay-library/quick/${gameId}`) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ events }),
        });
        return;
      }
      await route.continue();
    });

    await gotoAppRoute(page, '/replay-library');
    await page.waitForLoadState('networkidle');

    await expect(
      page.getByRole('heading', { name: 'Replay Library' }),
    ).toBeVisible();

    await page.getByTestId('source-filter-quick').click();
    await expect(page.getByTestId(`replay-row-${gameId}`)).toBeVisible();
    await expect(page.getByTestId('replay-ai-variant')).toContainText(
      'e2e-seeded',
    );

    await page.getByTestId(`replay-watch-${gameId}`).click();
    await expect(page.getByTestId('back-to-library')).toBeVisible();
    const panel = page.getByTestId('quickgame-replay-panel');
    const stage = panel.getByTestId('replay-current-stage');
    await expect(
      panel.locator('[role="slider"][aria-valuetext^="Event 0,"]'),
    ).toBeVisible();
    await expect(stage).toContainText('Initiative');
    await panel.getByTestId('replay-btn-step-forward').click();
    await expect(stage).toContainText('Movement');
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [568, 320],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      const map = panel.getByTestId('hex-map-container');
      await expect(map).toHaveCSS('height', height + 'px');
      await expect(map.getByTestId('replay-controls')).toBeInViewport({
        ratio: 1,
      });
      expect
        .soft(
          await panel.evaluate(clearBoardPercent),
          'Library replay at ' + width,
        )
        .toBeGreaterThanOrEqual(70);
      await expect(stage).toContainText('Movement');
    }
    // The native viewer remains open when Escape dismisses a nested menu.
    const view = panel.getByTestId('map-view-toggle');
    await view.click();
    await panel.getByTestId('reset-view-btn').press('Escape');
    await expect(view).toBeFocused();
    await expect(panel.getByTestId('map-view-options')).toBeHidden();
    await expect(panel.getByText('Event 2 of 3')).toBeVisible();
    await expect(panel.getByText('Press Play to start')).toHaveCount(0);
    await panel.getByTestId('replay-btn-skip-back').click();
    await expect(panel.getByText('Press Play to start')).toBeVisible();
    await expect(stage).toContainText('Initiative');

    await page.getByTestId('back-to-library').click();
    await expect(page.getByTestId(`replay-row-${gameId}`)).toBeVisible();
  });

  test('opens campaign and encounter replay entries with source metadata', async ({
    context,
    page,
  }) => {
    const campaignGameId = 'campaign-library-e2e';
    const encounterGameId = 'encounter-library-e2e';
    const campaignEvents = asCampaignBattle(
      buildReplayFixtureEvents(campaignGameId),
    );
    const encounterEvents = buildReplayFixtureEvents(encounterGameId);

    await context.route('**/api/replay-library**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/api/replay-library') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            entries: [
              {
                id: campaignGameId,
                replaySource: 'campaign',
                path: `campaign/${campaignGameId}.jsonl`,
                createdAt: '2026-06-27T00:00:00.000Z',
                turns: 3,
                winner: 'player',
                bvTotal: 9600,
                campaignId: 'campaign-release-proof',
                missionId: 'mission-release-proof',
                difficulty: 'Veteran',
              },
              {
                id: encounterGameId,
                replaySource: 'encounter',
                path: `encounter/${encounterGameId}.jsonl`,
                createdAt: '2026-06-27T00:05:00.000Z',
                turns: 2,
                winner: 'opponent',
                bvTotal: 8400,
                encounterId: 'encounter-release-proof',
                encounterName: 'Depot Defense',
                templateType: 'defense',
                playerForceSummary: 'Northwind Irregulars (4200 BV, 2 units)',
                opponentSummary: 'Pirate raiders (4200 BV, 2 units)',
              },
            ],
            total: 2,
          }),
        });
        return;
      }
      if (pathname === `/api/replay-library/campaign/${campaignGameId}`) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ events: campaignEvents }),
        });
        return;
      }
      if (pathname === `/api/replay-library/encounter/${encounterGameId}`) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ events: encounterEvents }),
        });
        return;
      }
      await route.continue();
    });

    await gotoAppRoute(page, '/replay-library');
    await page.waitForLoadState('networkidle');

    await page.getByTestId('source-filter-campaign').click();
    await expect(
      page.getByTestId(`replay-row-${campaignGameId}`),
    ).toBeVisible();
    await expect(page.getByTestId('replay-meta-campaign')).toBeVisible();
    await expect(page.getByTestId('replay-title')).toHaveText(
      'Campaign Battle',
    );
    await expect(page.getByTestId('replay-difficulty')).toContainText(
      'Veteran',
    );
    await page.getByTestId(`replay-watch-${campaignGameId}`).click();
    await expect(page.getByTestId('back-to-library')).toBeVisible();
    await expect(page.getByTestId('quickgame-replay-panel')).toBeVisible();
    await expect(
      page.locator('[role="slider"][aria-valuetext^="Event 0,"]'),
    ).toBeVisible();
    const panel = page.getByTestId('quickgame-replay-panel');
    await expect(
      panel.getByRole('group', { name: /^Unit Atlas AS7-D \(MechWarrior 1\)/ }),
    ).toBeVisible();

    await page.getByTestId('back-to-library').click();
    await page.getByTestId('source-filter-encounter').click();
    await expect(
      page.getByTestId(`replay-row-${encounterGameId}`),
    ).toBeVisible();
    await expect(page.getByTestId('replay-meta-encounter')).toBeVisible();
    await expect(page.getByTestId('replay-title')).toContainText(
      'Depot Defense',
    );
    await expect(page.getByTestId('replay-template-type')).toContainText(
      'Defense',
    );
    await expect(page.getByTestId('replay-player-force-summary')).toContainText(
      'Northwind Irregulars',
    );
    await expect(page.getByTestId('replay-opponent-summary')).toContainText(
      'Pirate raiders',
    );
    await page.getByTestId(`replay-watch-${encounterGameId}`).click();
    await expect(page.getByTestId('quickgame-replay-panel')).toBeVisible();
    await expect(
      page.locator('[role="slider"][aria-valuetext^="Event 0,"]'),
    ).toBeVisible();
  });
});

// =============================================================================
// Test Suite: Keyboard Shortcuts (requires replay with events)
// =============================================================================

async function openUploadedReplay(
  page: Page,
  events = buildReplayFixtureEvents('upload-e2e'),
) {
  await gotoAppRoute(page, '/gameplay/games/upload-e2e/replay');
  await page.waitForLoadState('networkidle');

  await expect(page.getByTestId('replay-page')).toBeVisible();
  await expect(page.getByText('No Replay Loaded')).toBeVisible();

  await page.getByTestId('jsonl-loader-file-input').setInputFiles({
    name: 'upload-e2e.jsonl',
    mimeType: 'application/x-ndjson',
    buffer: Buffer.from(buildReplayUploadFixture(events), 'utf8'),
  });

  await expect(page.getByTestId('replay-loaded-source')).toContainText(
    'Loaded from file',
  );
  await page.getByTestId('replay-details-toggle').click();
  await expect(page.getByTestId('jsonl-loader-status')).toContainText(
    'upload-e2e.jsonl',
  );
  await page.getByRole('button', { name: 'Close Replay Details' }).click();
  await expect(page.getByTestId('replay-event-count')).toContainText(
    `${events.length} events`,
  );
  await expect(page.getByTestId('replay-controls')).toBeVisible();
  await expect(
    page.locator('[role="slider"][aria-valuetext^="Event 0,"]'),
  ).toBeVisible();
}

const LONG_BATTLE_EVENTS = 5_001;
const LONG_BATTLE_MOMENT_EVERY = 20;

/** Several thousand events with a hit or a fall every few pixels. */
function buildLongBattle(): readonly Record<string, unknown>[] {
  const [opening, , heat] = buildReplayFixtureEvents('upload-e2e');
  return Array.from({ length: LONG_BATTLE_EVENTS }, (_, sequence) => {
    if (sequence === 0) return opening;
    const event = {
      ...heat,
      id: `long-${sequence}`,
      sequence,
      turn: 1 + Math.floor(sequence / 200),
    };
    if (sequence % LONG_BATTLE_MOMENT_EVERY) return event;
    const fall = sequence % (2 * LONG_BATTLE_MOMENT_EVERY) === 0;
    return {
      ...event,
      type: fall ? 'unit_fell' : 'pilot_hit',
      phase: 'weapon_attack',
      payload: fall
        ? { unitId: 'player-1', fallDamage: 0, newFacing: 0, pilotDamage: 0 }
        : {
            unitId: 'player-1',
            wounds: 1,
            totalWounds: 1,
            source: 'head_hit',
            consciousnessCheckRequired: false,
          },
    };
  });
}

/** Exact playhead state: the visible slider announces the recorded event and progress. */
async function expectCursor(
  page: Page,
  slider: Locator,
  sequence: number,
  percent: number,
): Promise<void> {
  await expect(slider).toHaveAttribute('aria-valuenow', String(percent));
  await expect(slider).toHaveAttribute(
    'aria-valuetext',
    `Event ${sequence}, ${percent}%`,
  );
  await expect(slider).toBeVisible();
  await expect(page.getByText(/Seq #/)).toHaveCount(0);
}

interface ITouchPoint {
  readonly x: number;
  readonly y: number;
}

/** Real touch input through Chromium's input pipeline (pointerType touch). */
async function touch(
  session: CDPSession,
  type: 'touchStart' | 'touchMove' | 'touchEnd',
  point?: ITouchPoint,
): Promise<void> {
  await session.send('Input.dispatchTouchEvent', {
    type,
    touchPoints:
      type === 'touchEnd' || point === undefined
        ? []
        : [{ x: point.x, y: point.y, id: 1, radiusX: 1, radiusY: 1 }],
  });
}

test.describe('Replay timeline scrub input', () => {
  test.use({ hasTouch: true });
  test('touch drag captures past the bar, releases and repeats; focused keys step once and jump with Home/End', async ({
    page,
  }) => {
    await openUploadedReplay(page);
    const slider = page.getByRole('slider', { name: 'Timeline Scrubber' });
    await expect(slider).toBeVisible();
    await expectCursor(page, slider, 0, 0);

    const box = await slider.boundingBox();
    expect(box, 'timeline scrubber has a layout box').not.toBeNull();
    if (box === null) return;
    const viewport = page.viewportSize();
    expect(viewport, 'page has a viewport').not.toBeNull();
    if (viewport === null) return;

    const midY = box.y + box.height / 2;
    // Off-bar points: horizontally past each end and vertically off the
    // track, so only pointer capture can deliver these moves to the slider.
    const pastRight = {
      x: Math.min(viewport.width - 1, box.x + box.width + 24),
      y: box.y - 48,
    };
    const pastLeft = { x: Math.max(1, box.x - 24), y: box.y - 48 };
    expect(pastRight.x).toBeGreaterThan(box.x + box.width);
    expect(pastLeft.x).toBeLessThan(box.x);
    expect(pastLeft.y).toBeGreaterThanOrEqual(0);

    const session = await page.context().newCDPSession(page);
    try {
      // --- First drag: press at 30% seeks to the nearest event (index 1).
      await touch(session, 'touchStart', {
        x: box.x + box.width * 0.3,
        y: midY,
      });
      await expectCursor(page, slider, 1, 50);
      await expect(slider).toBeFocused();

      await touch(session, 'touchMove', pastRight);
      await expectCursor(page, slider, 2, 100);

      await touch(session, 'touchMove', pastLeft);
      await expectCursor(page, slider, 0, 0);

      await touch(session, 'touchEnd');
      await expectCursor(page, slider, 0, 0);

      // --- Repeat drag: a fresh touch must be accepted after release.
      await touch(session, 'touchStart', {
        x: box.x + box.width * 0.7,
        y: midY,
      });
      await expectCursor(page, slider, 1, 50);

      await touch(session, 'touchMove', pastRight);
      await expectCursor(page, slider, 2, 100);

      await touch(session, 'touchEnd');
      await expectCursor(page, slider, 2, 100);
    } finally {
      await session.detach();
    }

    // --- Keyboard on the focused slider.
    await slider.focus();
    await expect(slider).toBeFocused();

    await page.keyboard.press('Home');
    await expectCursor(page, slider, 0, 0);

    // One key press is exactly one event: the page shortcut must not also
    // advance the replay.
    await page.keyboard.press('ArrowRight');
    await expectCursor(page, slider, 1, 50);

    await page.keyboard.press('End');
    await expectCursor(page, slider, 2, 100);

    await page.keyboard.press('ArrowLeft');
    await expectCursor(page, slider, 1, 50);

    await page.keyboard.press('Home');
    await expectCursor(page, slider, 0, 0);
  });
});

test.describe('Replay timeline of a long battle', () => {
  test.use({ hasTouch: true });
  for (const [width, height] of [
    [320, 480],
    [390, 844],
    [844, 390],
    [768, 1024],
    [1440, 900],
  ]) {
    test(`every tap, click and drag moves the replay there, with the key moments beside it, at ${width}x${height}`, async ({
      page,
    }, info) => {
      await openUploadedReplay(page, buildLongBattle());
      await page.setViewportSize({ width, height });
      await expect(page.getByTestId('hex-map-container')).toHaveCSS(
        'width',
        `${width}px`,
      );
      const slider = page.getByRole('slider', { name: 'Timeline Scrubber' });
      const box = (await slider.boundingBox())!;
      const last = LONG_BATTLE_EVENTS - 1;
      const at = (part: number) => box.x + box.width * part;
      const event = async () =>
        Number(
          /^Event (\d+),/.exec(
            (await slider.getAttribute('aria-valuetext')) ?? '',
          )?.[1],
        );
      // A pixel holds up to 50 events, and the replay goes to the mark under
      // the pointer or, for a finger, near it: a few pixels at most.
      const expectAt = async (part: number, how: string) =>
        expect
          .poll(async () => Math.abs((await event()) - part * last), {
            message: `${how} at ${Math.round(part * 100)}% of the timeline`,
          })
          .toBeLessThanOrEqual((4 * last) / box.width);

      const places = 15;
      for (let place = 0; place < places; place++) {
        // Alternate between the halves, so every tap has to move the replay.
        const part = (((place * 7) % places) + 0.5) / places;
        const y = box.y + [3, box.height / 2, box.height - 3][place % 3];
        await page.touchscreen.tap(at(part), y);
        await expectAt(part, 'tap');
        await page.mouse.click(at(1 - part), y);
        await expectAt(1 - part, 'click');
      }
      const y = box.y + box.height / 2;
      await page.mouse.move(at(0.2), y);
      await page.mouse.down();
      await page.mouse.move(at(0.8), y, { steps: 5 });
      await expectAt(0.8, 'drag');
      await page.mouse.up();
      await expectAt(0.8, 'release');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('Home');
      await expectCursor(page, slider, 0, 0);

      await expect(
        page.getByTestId('key-moment-markers').locator('[data-event-type]'),
      ).toHaveCount(last / LONG_BATTLE_MOMENT_EVERY);
      const button = page.getByRole('button', {
        name: 'Key Moments',
        exact: true,
      });
      const size = (await button.boundingBox())!;
      expect(size.width).toBeGreaterThanOrEqual(44);
      expect(size.height).toBeGreaterThanOrEqual(44);
      for (const control of await page
        .getByTestId('replay-controls')
        .getByRole('button')
        .all())
        await expect(control).toBeInViewport({ ratio: 1 });
      expect(
        await page.getByTestId('replay-page').evaluate(clearBoardPercent),
      ).toBeGreaterThanOrEqual(70);
      await page.screenshot({ path: info.outputPath('closed.png') });

      const list = page.getByRole('dialog', { name: 'Key Moments' });
      await button.tap();
      await expect(list).toBeVisible();
      await list.getByRole('button', { name: /Event 81$/ }).tap();
      await expect(list).toBeHidden();
      await expectCursor(page, slider, 80, 2);

      // The list opens where the replay stands, not at the first turn.
      await page.touchscreen.tap(at(0.5), y);
      await expectAt(0.5, 'tap');
      await button.press('Enter');
      const near = list.locator(':focus');
      await expect(near).toBeInViewport({ ratio: 1 });
      const number = Number(
        /Event (\d+)$/.exec((await near.innerText()).trim())?.[1],
      );
      expect(await event()).toBeGreaterThanOrEqual(number - 1);
      expect((await event()) - number).toBeLessThan(LONG_BATTLE_MOMENT_EVERY);
      await page.screenshot({ path: info.outputPath('list.png') });
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(list).toBeHidden();
      await expect.poll(event).toBe(number - 1 + LONG_BATTLE_MOMENT_EVERY);
      await expect(button).toBeFocused();
      await button.press('Enter');
      await page.keyboard.press('Escape');
      await expect(list).toBeHidden();
      await expect(button).toBeFocused();
    });
  }
});

test.describe('Replay Keyboard Shortcuts', () => {
  test('a key moment seeks to its visible position across gaps in an uploaded replay', async ({
    page,
  }) => {
    const [opening, move, heat] = buildReplayFixtureEvents('upload-e2e');
    await openUploadedReplay(page, [
      opening,
      {
        ...move,
        id: 'visible-pilot-hit',
        sequence: 8,
        type: 'pilot_hit',
        phase: 'weapon_attack',
        payload: {
          unitId: 'player-1',
          wounds: 1,
          totalWounds: 1,
          source: 'head_hit',
          consciousnessCheckRequired: false,
        },
      },
      { ...heat, sequence: 90 },
    ]);
    const slider = page.getByRole('slider', { name: 'Timeline Scrubber' });
    const details = page.getByRole('region', { name: 'Current Event' });
    await page
      .getByRole('button', {
        name: 'Key Moments',
        exact: true,
      })
      .click();
    await page
      .getByRole('dialog', { name: 'Key Moments' })
      .getByRole('button', { name: /^Pilot Hit/ })
      .click();
    await expectCursor(page, slider, 8, 50);
    await page.getByTestId('replay-details-toggle').click();
    await expect(details).toContainText('2 / 3');
    await expect(details.getByText('#8', { exact: true })).toHaveCount(0);
    await slider.press('ArrowRight');
    await expectCursor(page, slider, 90, 100);
    await expect(details).toContainText('3 / 3');
    await expect(details.getByText('#90', { exact: true })).toHaveCount(0);
    await slider.press('ArrowLeft');
    await expectCursor(page, slider, 8, 50);
  });

  test("a campaign battle shows its 'Mechs by name on the map and in the log", async ({
    page,
  }, info) => {
    await openUploadedReplay(
      page,
      asCampaignBattle(buildReplayFixtureEvents('upload-e2e')),
    );
    const replay = page.getByTestId('replay-page');
    await page.getByTestId('replay-details-toggle').click();
    await page.getByRole('button', { name: 'Battle Log' }).click();
    await expect(
      replay.getByRole('button', { name: /^Atlas Walked/ }),
    ).toBeVisible();
    await expect(
      replay.getByText('MechWarrior 1', { exact: true }),
    ).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('campaign-replay.png') });
  });

  test('uploaded replay exposes controls and responds to keyboard shortcuts', async ({
    page,
  }) => {
    await openUploadedReplay(page);
    const slider = page.getByRole('slider', { name: 'Timeline Scrubber' });
    const details = page.getByTestId('replay-details-toggle');

    // Closing Details restores focus to its button, which owns its keys.
    await expect(details).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expectCursor(page, slider, 0, 0);

    // Exercise page shortcuts independently of any control's key bindings.
    await details.blur();
    await expect(details).not.toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expectCursor(page, slider, 1, 50);

    await page.keyboard.press('End');
    await expectCursor(page, slider, 2, 100);

    await page.keyboard.press('Home');
    await expectCursor(page, slider, 0, 0);

    await page.keyboard.press('=');
    await expect(
      page.getByRole('button', { name: 'Playback Speed: 2x' }),
    ).toBeVisible();

    const helpButton = page.getByRole('button', {
      name: 'Show Keyboard Shortcuts',
    });

    await helpButton.click();

    // Should show keyboard shortcuts help
    await expect(page.locator('text=Keyboard Shortcuts').first()).toBeVisible({
      timeout: 3000,
    });

    // Close it using the close button with aria-label
    const closeButton = page.getByRole('button', {
      name: 'Close Keyboard Shortcuts',
    });
    await expect(closeButton).toBeVisible();
    await closeButton.click();

    // Modal should be closed
    await expect(
      page.locator('text=Keyboard Shortcuts').first(),
    ).not.toBeVisible({ timeout: 3000 });
  });
});

// =============================================================================
// Test Suite: Responsive Replay Layout
// =============================================================================

/**
 * Replay opens Details on demand as a phone dialog or a desktop panel.
 */
test.describe('Replay Responsive Layout', () => {
  for (const path of ['/gameplay/games/demo/replay', '/gameplay/demo']) {
    test(
      'the camera menu stays above playback at ' + path,
      async ({ page }, info) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await gotoAppRoute(page, path);
        const view = page.getByTestId('map-view-toggle');
        const menu = page.getByTestId('map-view-options');
        for (const [width, height] of [
          [568, 320],
          [320, 568],
          [390, 844],
          [1440, 900],
        ]) {
          await page.setViewportSize({ width, height });
          await view.click();
          await expect(menu).toBeVisible();
          await expect(menu.getByRole('button')).toHaveCount(8);
          await page.screenshot({
            path: info.outputPath('view-' + width + '.png'),
          });
          await expect
            .soft(menu.getByTestId('reset-view-btn'))
            .toHaveAttribute('title', 'Reset View', { timeout: 500 });
          for (const button of await menu.getByRole('button').all()) {
            await expect
              .soft(button)
              .toBeInViewport({ ratio: 1, timeout: 1000 });
            expect
              .soft(
                await button.evaluate((node) => {
                  const { x, y, width, height } = node.getBoundingClientRect();
                  return (
                    width >= 44 &&
                    height >= 44 &&
                    node.contains(
                      document.elementFromPoint(x + width / 2, y + height / 2),
                    )
                  );
                }),
                (await button.getAttribute('aria-label')) + ' at ' + width,
              )
              .toBe(true);
          }
          if (path.endsWith('replay'))
            expect
              .soft(
                await page
                  .getByTestId('replay-page')
                  .evaluate(clearBoardPercent),
                'Replay view at ' + width,
              )
              .toBeGreaterThanOrEqual(70);
          await page.keyboard.press('Escape');
          await expect(menu).toBeHidden();
          if (path.endsWith('replay') && width === 568) {
            await page.getByTestId('replay-details-toggle').click();
            await expect(
              page.getByTestId('replay-battle-rules'),
            ).toBeInViewport({ ratio: 1 });
            await page.keyboard.press('Escape');
          }
        }
      },
    );
  }
  const MIN_MAP_SHARE = 0.75;
  /** Clear space between a framed unit and the map edge or the transport. */
  const UNIT_FRAME_MARGIN_PX = 16;

  /** Unit ids the seeded replay log places on the map at game creation. */
  function recordedUnitIds(matchId: string): string[] {
    const log = buildPostBattleReport(matchId).log as readonly {
      type?: unknown;
      payload?: { units?: readonly { id?: unknown }[] };
    }[];
    const created = log.find((event) => event.type === 'game_created');
    const ids = (created?.payload?.units ?? [])
      .map((unit) => unit.id)
      .filter((id): id is string => typeof id === 'string');
    expect(
      ids.length,
      'replay fixture records at least one unit',
    ).toBeGreaterThan(0);
    return ids;
  }

  interface IRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  }

  function rectsOverlap(a: IRect, b: IRect, gap: number): boolean {
    return (
      a.x - gap < b.x + b.width &&
      b.x < a.x + a.width + gap &&
      a.y - gap < b.y + b.height &&
      b.y < a.y + a.height + gap
    );
  }

  /**
   * With the camera left alone (no pan, zoom or focus), every recorded unit
   * sits inside the map with a margin, clear of the transport, and is the
   * map's own content at its centre rather than something drawn over it.
   * Geometry is re-read until it settles, so camera easing after a resize
   * is waited out without fixed sleeps.
   */
  async function expectRecordedUnitsFramed(
    page: Page,
    unitIds: readonly string[],
    label: string,
  ): Promise<void> {
    const map = page.getByTestId('hex-map-container');
    const transport = page.getByTestId('replay-controls');
    await expect(map).toBeVisible();
    await expect(transport).toBeVisible();
    for (const unitId of unitIds) {
      const token = map.getByTestId(`unit-token-${unitId}`);
      const where = `${label}: unit ${unitId}`;
      await expect(token, `${where} rendered once`).toHaveCount(1);
      await expect(token, `${where} visible`).toBeVisible();
      await expect(token, `${where} not mid-move`).not.toHaveAttribute(
        'data-animating',
        'true',
      );
      await expect(async () => {
        const [mapBox, tokenBox, transportBox] = await Promise.all([
          map.boundingBox(),
          token.boundingBox(),
          transport.boundingBox(),
        ]);
        expect(mapBox, `${where} map box`).not.toBeNull();
        expect(tokenBox, `${where} token box`).not.toBeNull();
        expect(transportBox, `${where} transport box`).not.toBeNull();
        const m = mapBox!;
        const t = tokenBox!;
        const detail = `token ${JSON.stringify(t)} map ${JSON.stringify(m)}`;
        expect(t.width, `${where} has size`).toBeGreaterThan(0);
        expect(t.height, `${where} has size`).toBeGreaterThan(0);
        expect(
          t.x - m.x,
          `${where} left margin; ${detail}`,
        ).toBeGreaterThanOrEqual(UNIT_FRAME_MARGIN_PX);
        expect(
          t.y - m.y,
          `${where} top margin; ${detail}`,
        ).toBeGreaterThanOrEqual(UNIT_FRAME_MARGIN_PX);
        expect(
          m.x + m.width - (t.x + t.width),
          `${where} right margin; ${detail}`,
        ).toBeGreaterThanOrEqual(UNIT_FRAME_MARGIN_PX);
        expect(
          m.y + m.height - (t.y + t.height),
          `${where} bottom margin; ${detail}`,
        ).toBeGreaterThanOrEqual(UNIT_FRAME_MARGIN_PX);
        expect(
          rectsOverlap(t, transportBox!, UNIT_FRAME_MARGIN_PX),
          `${where} within ${UNIT_FRAME_MARGIN_PX}px of transport ${JSON.stringify(transportBox)}; ${detail}`,
        ).toBe(false);
      }).toPass({ timeout: 5_000 });
      const hitIsMap = await token.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        );
        return (
          hit !== null &&
          hit.closest('[data-testid="hex-map-container"]') !== null &&
          hit.closest('[data-testid="replay-controls"]') === null
        );
      });
      expect(hitIsMap, `${where} centre is covered by non-map UI`).toBe(true);
    }
  }

  async function expectNoPageHorizontalOverflow(page: Page): Promise<void> {
    const overflow = await page.evaluate(() => {
      const root = document.documentElement;
      return {
        scrollWidth: Math.max(root.scrollWidth, document.body.scrollWidth),
        clientWidth: root.clientWidth,
      };
    });
    expect(
      overflow.scrollWidth,
      `page scrollWidth ${overflow.scrollWidth} exceeds clientWidth ${overflow.clientWidth}`,
    ).toBeLessThanOrEqual(overflow.clientWidth);
  }

  async function expectMapDominant(page: Page): Promise<void> {
    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();
    const map = page.getByTestId('hex-map-container');
    await expect(map).toBeVisible();
    const box = await map.boundingBox();
    expect(box).not.toBeNull();
    expect(
      box!.width,
      `map width ${box!.width}px is under ${MIN_MAP_SHARE * 100}% of ${viewport!.width}px`,
    ).toBeGreaterThanOrEqual(viewport!.width * MIN_MAP_SHARE);
    expect(
      box!.height,
      'compact replay terrain extends behind header and toolbar',
    ).toBeGreaterThanOrEqual(viewport!.height - 1);
    expect(box!.x).toBeGreaterThanOrEqual(-1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width + 1);
  }

  async function expectTransportUsable(page: Page): Promise<void> {
    const viewport = page.viewportSize()!;
    await expect(page.getByTestId('replay-controls')).toBeVisible();
    for (const id of [
      'replay-btn-step-back',
      'replay-btn-play-pause',
      'replay-btn-step-forward',
    ]) {
      const button = page.getByTestId(id);
      await expect(button).toBeVisible();
      await expect(button).toBeInViewport();
      const box = (await button.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
    }
    const scrubber = page.getByRole('slider', { name: 'Timeline Scrubber' });
    await expect(scrubber).toBeInViewport();
  }

  /**
   * Fully inside the viewport and the topmost element at its centre, so no
   * nav bar, header or other overlay sits on top of it.
   */
  async function expectReachable(
    page: Page,
    locator: Locator,
    label: string,
  ): Promise<void> {
    const viewport = page.viewportSize()!;
    await expect(locator, `${label} visible`).toBeVisible();
    await expect(locator, `${label} fully in viewport`).toBeInViewport({
      ratio: 1,
    });
    const box = (await locator.boundingBox())!;
    expect(box.x, `${label} left edge`).toBeGreaterThanOrEqual(-1);
    expect(box.y, `${label} top edge`).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width, `${label} right edge`).toBeLessThanOrEqual(
      viewport.width + 1,
    );
    expect(box.y + box.height, `${label} bottom edge`).toBeLessThanOrEqual(
      viewport.height + 1,
    );
    const onTop = await locator.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      return hit !== null && (hit === element || element.contains(hit));
    });
    expect(onTop, `${label} is covered by another element`).toBe(true);
  }

  const MIN_TOUCH_TARGET_PX = 44;

  /**
   * Compact header and transport controls that are rendered: each measures at
   * least 44x44 CSS px, sits fully on screen, receives the hit at its centre,
   * and overlaps no other target.
   */
  async function expectCompactHitTargets(
    page: Page,
    label: string,
  ): Promise<void> {
    const header = page.getByTestId('replay-header');
    const candidates: readonly [string, Locator][] = [
      ['back', header.getByRole('link', { name: 'Back to Game Details' })],
      ['speed', header.getByRole('button', { name: /^Playback Speed:/ })],
      [
        'shortcuts',
        header.getByRole('button', { name: 'Show Keyboard Shortcuts' }),
      ],
      [
        'details',
        header.getByRole('button', { name: 'Replay Details', exact: true }),
      ],
      ['start', page.getByTestId('replay-btn-skip-back')],
      ['previous', page.getByTestId('replay-btn-step-back')],
      ['play', page.getByTestId('replay-btn-play-pause')],
      ['stop', page.getByTestId('replay-btn-stop')],
      ['next', page.getByTestId('replay-btn-step-forward')],
      ['end', page.getByTestId('replay-btn-skip-forward')],
    ];
    const viewport = page.viewportSize()!;
    const measured: { name: string; rect: IRect }[] = [];
    for (const [name, locator] of candidates) {
      await expect(locator, label + ' ' + name).toBeVisible();
      const where = `${label}: ${name}`;
      const { rect, centreHit } = await locator.evaluate((element) => {
        const r = element.getBoundingClientRect();
        const hit = document.elementFromPoint(
          r.left + r.width / 2,
          r.top + r.height / 2,
        );
        return {
          rect: { x: r.left, y: r.top, width: r.width, height: r.height },
          centreHit: hit !== null && (hit === element || element.contains(hit)),
        };
      });
      const detail = JSON.stringify(rect);
      expect
        .soft(rect.width, `${where} width; ${detail}`)
        .toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
      expect
        .soft(rect.height, `${where} height; ${detail}`)
        .toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
      expect(rect.x, `${where} left edge; ${detail}`).toBeGreaterThanOrEqual(0);
      expect(rect.y, `${where} top edge; ${detail}`).toBeGreaterThanOrEqual(0);
      expect(
        rect.x + rect.width,
        `${where} right edge; ${detail}`,
      ).toBeLessThanOrEqual(viewport.width);
      expect(
        rect.y + rect.height,
        `${where} bottom edge; ${detail}`,
      ).toBeLessThanOrEqual(viewport.height);
      expect(centreHit, `${where} centre is covered; ${detail}`).toBe(true);
      measured.push({ name, rect });
    }
    for (let i = 0; i < measured.length; i++) {
      for (let j = i + 1; j < measured.length; j++) {
        const a = measured[i];
        const b = measured[j];
        // -0.5px gap tolerates sub-pixel rounding on shared edges.
        expect(
          rectsOverlap(a.rect, b.rect, -0.5),
          `${label}: ${a.name} ${JSON.stringify(a.rect)} overlaps ${b.name} ${JSON.stringify(b.rect)}`,
        ).toBe(false);
      }
    }
  }

  const SPEED_LABELS = ['0.25x', '0.5x', '1x', '2x', '4x', '8x'] as const;

  /** One timeline carries the recorded event number. */
  async function expectSequence(page: Page, sequence: number): Promise<void> {
    await expect(
      page.getByRole('slider', { name: 'Timeline Scrubber' }),
    ).toHaveAttribute('aria-valuetext', new RegExp(`^Event ${sequence},`));
  }

  test('compact 390x844 → 740x360 keeps map, transport and position; details open and dismiss; desktop stays usable', async ({
    page,
    request,
  }, testInfo) => {
    const matchId = `responsive-replay-${testInfo.workerIndex}-${Date.now()}`;
    await seedCompletedMatchLog(request, matchId);
    const unitIds = recordedUnitIds(matchId);

    // --- Phone portrait -----------------------------------------------------
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoAppRoute(page, `/gameplay/games/${matchId}/replay`);
    await page.waitForLoadState('networkidle');

    await expect(page.getByTestId('replay-page')).toBeVisible();
    await expect(page.getByTestId('replay-event-count')).toContainText(
      '3 events',
    );
    await expect(
      page.locator('[role="slider"][aria-valuetext^="Event 0,"]'),
    ).toBeVisible({ timeout: 10000 });

    await expectNoPageHorizontalOverflow(page);
    await expectMapDominant(page);
    await expectTransportUsable(page);
    const player = page.getByTestId('replay-controls');
    const timeline = page.getByRole('slider', { name: 'Timeline Scrubber' });
    const top = (await timeline.boundingBox())!.y;
    const keys = (await player.boundingBox())!;
    expect(
      keys.y + keys.height - top,
      'one timeline and one row of keys',
    ).toBeLessThanOrEqual(88);
    await expect(page.getByText(/Seq #/)).toHaveCount(0);
    await expectRecordedUnitsFramed(page, unitIds, 'portrait 390x844');
    await expectCompactHitTargets(page, 'portrait 390x844');

    await page.getByTestId('replay-btn-step-forward').click();
    await expect(
      page.locator('[role="slider"][aria-valuetext^="Event 1,"]'),
    ).toBeVisible();
    await expect(
      page.locator('[role="slider"][aria-valuetext^="Event 1,"]'),
    ).toBeInViewport();
    await page.screenshot({
      path: testInfo.outputPath('replay-compact-390x844.png'),
      fullPage: false,
      animations: 'disabled',
    });
    // The opening deploys on the edge. Its first recorded move enters
    // the centre. The active unit should still be in the middle of the
    // available map, even when the opening and route differ.
    const mapRect = (await page
      .getByTestId('hex-map-container')
      .boundingBox())!;
    const moved = (await page
      .getByTestId('unit-token-player-1')
      .boundingBox())!;
    expect
      .soft(Math.abs(moved.x + moved.width / 2 - mapRect.x - mapRect.width / 2))
      .toBeLessThan(mapRect.width * 0.25);
    expect
      .soft(
        Math.abs(moved.y + moved.height / 2 - mapRect.y - mapRect.height / 2),
      )
      .toBeLessThan(mapRect.height * 0.25);

    // Speed: the header trigger opens a menu whose every choice is on screen,
    // uncovered and selectable; choosing one closes it and refocuses the trigger.
    const header = page.getByTestId('replay-header');
    const speedTrigger = header.getByRole('button', {
      name: 'Playback Speed: 1x',
    });
    await expectReachable(page, speedTrigger, 'speed trigger');
    await expect(speedTrigger).toHaveAttribute('aria-expanded', 'false');
    await speedTrigger.press('ArrowRight');
    await expectSequence(page, 1);
    await speedTrigger.press('Space');
    await expect(speedTrigger).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('replay-btn-play-pause')).toHaveAttribute(
      'title',
      'Play (Space)',
    );
    await expectSequence(page, 1);
    const speedMenu = page.getByRole('listbox', {
      name: 'Select Playback Speed',
    });
    await expectReachable(page, speedMenu, 'speed menu');
    const speedOptions = speedMenu.getByRole('option');
    await expect(speedOptions).toHaveText([...SPEED_LABELS]);
    for (const label of SPEED_LABELS) {
      await expectReachable(
        page,
        speedMenu.getByRole('option', { name: label, exact: true }),
        `speed option ${label}`,
      );
    }
    await expect(
      speedMenu.getByRole('option', { name: '1x', exact: true }),
    ).toHaveAttribute('aria-selected', 'true');
    await expectNoPageHorizontalOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath('replay-compact-390x844-speed.png'),
      fullPage: false,
      animations: 'disabled',
    });
    await speedMenu.getByRole('option', { name: '2x', exact: true }).click();
    await expect(speedMenu).toBeHidden();
    const speedTrigger2x = header.getByRole('button', {
      name: 'Playback Speed: 2x',
    });
    await expect(speedTrigger2x).toBeFocused();
    await expect(speedTrigger2x).toHaveAttribute('aria-expanded', 'false');
    await expectSequence(page, 1);

    // Details: closed by default on compact, opened by an explicit control.
    // Exact name: "Close Replay Details" inside the dialog must not match.
    const detailsToggle = header.getByRole('button', {
      name: 'Replay Details',
      exact: true,
    });
    await expect(detailsToggle).toBeVisible();
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'false');
    await detailsToggle.click();
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
    const details = page.getByRole('dialog', { name: /replay details/i });
    await expect(details).toBeVisible();
    await expect(
      details.getByRole('button', { name: 'Current Event' }),
    ).toBeVisible();
    await expect(details).toBeInViewport();
    await expectNoPageHorizontalOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath('replay-compact-390x844-details.png'),
      fullPage: false,
      animations: 'disabled',
    });
    const closeDetails = details.getByRole('button', {
      name: /close replay details/i,
    });
    await expectReachable(page, closeDetails, 'close details');

    // Keys pressed inside the dialog belong to it, not to the replay transport.
    const dialogCurrentTab = details.getByRole('button', {
      name: 'Current Event',
      exact: true,
    });
    await expectReachable(page, dialogCurrentTab, 'details Current Event tab');
    await dialogCurrentTab.focus();
    await expect(dialogCurrentTab).toBeFocused();
    for (const key of ['ArrowRight', 'ArrowLeft', 'End', 'Home']) {
      await page.keyboard.press(key);
      await expect(details).toBeVisible();
      await expectSequence(page, 1);
    }

    // Escape closes and returns focus to the opener.
    await page.keyboard.press('Escape');
    await expect(details).toBeHidden();
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(detailsToggle).toBeFocused();
    await expectSequence(page, 1);

    // The close button also returns focus to the opener.
    await detailsToggle.click();
    await expect(details).toBeVisible();
    await closeDetails.click();
    await expect(details).toBeHidden();
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(detailsToggle).toBeFocused();
    await expect(
      page.locator('[role="slider"][aria-valuetext^="Event 1,"]'),
    ).toBeVisible();

    // --- Phone landscape ----------------------------------------------------
    await page.setViewportSize({ width: 740, height: 360 });
    await expect(
      page.locator('[role="slider"][aria-valuetext^="Event 1,"]'),
    ).toBeVisible();
    await expectNoPageHorizontalOverflow(page);
    await expectMapDominant(page);
    await expectTransportUsable(page);
    await expect(
      page.locator('[role="slider"][aria-valuetext^="Event 1,"]'),
    ).toBeInViewport();
    await expectRecordedUnitsFramed(page, unitIds, 'rotated to 740x360');
    await expectCompactHitTargets(page, 'landscape 740x360');

    await detailsToggle.click();
    await expect(details).toBeVisible();
    await expect(details).toBeInViewport();
    await expect(
      details.getByText('From 0,0 to 1,0', { exact: true }),
    ).toBeInViewport({ ratio: 1 });
    await page.screenshot({
      path: testInfo.outputPath('replay-compact-740x360-details.png'),
      fullPage: false,
      animations: 'disabled',
    });
    const sheet = (await details.boundingBox())!;
    expect
      .soft(sheet.x, 'landscape details leave at least half the board visible')
      .toBeGreaterThanOrEqual(370);
    expect.soft(sheet.x + sheet.width).toBeGreaterThanOrEqual(728);

    await expectReachable(page, closeDetails, 'close details (landscape)');
    await closeDetails.click();
    await expect(details).toBeHidden();
    await expect(detailsToggle).toBeFocused();

    await page.getByTestId('replay-btn-step-forward').click();
    await expect(
      page.locator('[role="slider"][aria-valuetext^="Event 2,"]'),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('replay-compact-740x360.png'),
      fullPage: false,
      animations: 'disabled',
    });

    // Pick the Battle Log tab in the open dialog, then rotate to wide.
    await detailsToggle.click();
    await expect(details).toBeVisible();
    const dialogLogTab = details.getByRole('button', {
      name: 'Battle Log',
      exact: true,
    });
    await expectReachable(page, dialogLogTab, 'details Battle Log tab');
    await dialogLogTab.click();
    await expect(dialogLogTab).toHaveAttribute('aria-pressed', 'true');
    await expect(dialogCurrentTab).toHaveAttribute('aria-pressed', 'false');
    await expectSequence(page, 2);
    const scrubberValue = await page
      .getByRole('slider', { name: 'Timeline Scrubber' })
      .getAttribute('aria-valuenow');
    expect(scrubberValue).not.toBeNull();

    // --- Desktop (rotated while details were open) --------------------------
    await page.setViewportSize({ width: 1440, height: 900 });
    // The selected tab stays open, with the same toggle on the wide board.
    await expect(
      page.getByRole('dialog', { name: /replay details/i }),
    ).toHaveCount(0);
    await expect(detailsToggle).toBeVisible();
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
    await expectSequence(page, 2);
    await expect(
      page.getByRole('slider', { name: 'Timeline Scrubber' }),
    ).toHaveAttribute('aria-valuenow', scrubberValue!);
    await expectNoPageHorizontalOverflow(page);
    await expectTransportUsable(page);
    await expectRecordedUnitsFramed(page, unitIds, 'rotated to 1440x900');
    // Desktop keeps the event sidebar inline, on the tab chosen in the dialog.
    const inlineCurrentTab = page.getByRole('button', {
      name: 'Current Event',
      exact: true,
    });
    const inlineLogTab = page.getByRole('button', {
      name: 'Battle Log',
      exact: true,
    });
    await expect(inlineCurrentTab).toHaveCount(1);
    await expect(inlineLogTab).toHaveCount(1);
    await expectReachable(page, inlineCurrentTab, 'inline Current Event tab');
    await expectReachable(page, inlineLogTab, 'inline Battle Log tab');
    await expect(inlineLogTab).toHaveAttribute('aria-pressed', 'true');
    await expect(inlineCurrentTab).toHaveAttribute('aria-pressed', 'false');
    await page.screenshot({
      path: testInfo.outputPath('replay-desktop-1440x900-rotated.png'),
      fullPage: false,
      animations: 'disabled',
    });
    // The selected row follows the playhead after keyboard and transport seeks.
    const opening = page.getByRole('button', { name: /forces deployed/i });
    const movement = page.getByRole('button', { name: /walked 1 MP/i });
    const heat = page.getByRole('button', { name: /heat \+3/i });
    await inlineLogTab.focus();
    await page.keyboard.press('Tab');
    await expect(
      page.getByRole('button', { name: 'Close Replay Details' }),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(opening).toBeFocused();
    await page.keyboard.press('Space');
    await expectSequence(page, 0);
    await expect(opening).toHaveAttribute('aria-current', 'true');
    await page.keyboard.press('Tab');
    await expect(movement).toBeFocused();
    await page.keyboard.press('Enter');
    await expectSequence(page, 1);
    await expect(movement).toHaveAttribute('aria-current', 'true');
    await page.getByTestId('replay-btn-step-forward').click();
    await expectSequence(page, 2);
    await expect(heat).toHaveAttribute('aria-current', 'true');
    await expect(movement).not.toHaveAttribute('aria-current', 'true');
    await inlineCurrentTab.click();
    await expect(inlineCurrentTab).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('hex-map-container')).toBeVisible();
    await page.getByTestId('replay-btn-step-back').click();
    await expect(
      page.locator('[role="slider"][aria-valuetext^="Event 1,"]'),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('replay-desktop-1440x900.png'),
      fullPage: false,
      animations: 'disabled',
    });

    // Manual camera: a real drag on the desktop map survives seeking to the
    // opening and back to the movement event; Reset View restores the fit.
    const sizer = page.getByTestId('map-viewport-sizer');
    const viewBox = (): Promise<string | null> => sizer.getAttribute('viewBox');
    await expect.poll(viewBox).not.toBeNull();
    const fitted = await viewBox();
    const dragBox = (await page
      .getByTestId('hex-map-container')
      .boundingBox())!;
    const startX = dragBox.x + dragBox.width * 0.3;
    const startY = dragBox.y + dragBox.height * 0.3;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 140, startY + 90, { steps: 12 });
    await page.mouse.up();
    await expect
      .poll(viewBox, { message: 'drag moves the camera' })
      .not.toBe(fitted);
    const adjusted = await viewBox();
    await page.getByTestId('replay-btn-skip-back').click();
    await expectSequence(page, 0);
    expect(await viewBox(), 'opening keeps the manual camera').toBe(adjusted);
    await page.getByTestId('replay-btn-step-forward').click();
    await expectSequence(page, 1);
    await expect(page.getByTestId('unit-token-player-1')).not.toHaveAttribute(
      'data-animating',
      'true',
    );
    expect(await viewBox(), 'movement keeps the manual camera').toBe(adjusted);
    const resetView = page.getByTestId('reset-view-btn');
    if (!(await resetView.isVisible())) {
      await page.getByTestId('map-view-toggle').click();
    }
    await resetView.click();
    await expect
      .poll(viewBox, { message: 'Reset View restores the fitted camera' })
      .toBe(fitted);
  });
});

// =============================================================================
// Test Suite: Timeline Filters and Export
// =============================================================================

test.describe('Timeline Export Functionality', () => {
  test('downloads a seeded timeline export as JSON', async ({
    page,
  }, testInfo) => {
    await navigateToTimeline(page);
    const runId = `${testInfo.workerIndex}-${Date.now()}`;
    const events = buildTimelineFixtureEvents(runId);
    await seedAuditTimelineEvents(page, events);

    await page.getByRole('button', { name: 'Refresh timeline' }).click();
    await expect(
      page.getByRole('button', { name: 'Export', exact: true }),
    ).toBeVisible({
      timeout: 5000,
    });

    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export as JSON' }).click(),
    ]);

    expect(download.suggestedFilename()).toMatch(
      /^event-timeline-\d{4}-\d{2}-\d{2}\.json$/,
    );
    const downloadPath = testInfo.outputPath('timeline-export.json');
    await download.saveAs(downloadPath);
    const exported = JSON.parse(
      await fs.readFile(downloadPath, 'utf8'),
    ) as Array<{
      id: string;
      context?: { campaignId?: string };
    }>;
    const exportedIds = exported.map((event) => event.id).sort();
    const expectedIds = events
      .map((event) => (event as { id: string }).id)
      .sort();

    expect(exported).toHaveLength(3);
    expect(exportedIds).toEqual(expectedIds);
    expect(
      exported.every(
        (event) => event.context?.campaignId === `campaign-${runId}`,
      ),
    ).toBe(true);
  });
});
