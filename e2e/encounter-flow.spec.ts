/**
 * Encounter Flow E2E Tests
 *
 * Tests for the full encounter lifecycle: force creation, encounter setup,
 * launch, and auto-resolve. Verifies the end-to-end gameplay pipeline from
 * force building through battle completion.
 *
 * @tags @encounter @smoke
 */

import { test, expect, type Page } from '@playwright/test';

import {
  createEncounterWithForces,
  createTestEncounter,
} from './fixtures/encounter';
import { assignPilotAndUnit, createTestLance } from './fixtures/force';
import { createRegularPilot } from './fixtures/pilot';

// =============================================================================
// Types
// =============================================================================

interface AssignmentSlot {
  readonly id: string;
}

interface GameplaySessionProof {
  readonly session: {
    readonly id: string;
    readonly currentState: {
      readonly status: string;
      readonly turn: number;
      readonly phase: string;
      readonly result?: {
        readonly winner: string;
        readonly reason: string;
      };
    };
  } | null;
}

interface CreateEncounterResponse {
  readonly success: boolean;
  readonly id?: string;
  readonly error?: string;
}

// =============================================================================
// Test Configuration
// =============================================================================

test.setTimeout(60000);

const PLAYER_UNIT_ID = 'atlas-as7-d';
const OPPONENT_UNIT_ID = 'marauder-mad-3r';

async function waitForE2EStores(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const win = window as unknown as {
        __E2E_MODE__?: boolean;
        __ZUSTAND_STORES__?: {
          encounter?: unknown;
          force?: unknown;
          gameplay?: unknown;
          pilot?: unknown;
        };
      };
      const stores = win.__ZUSTAND_STORES__;
      return Boolean(
        win.__E2E_MODE__ &&
        stores?.encounter &&
        stores.force &&
        stores.gameplay &&
        stores.pilot,
      );
    },
    undefined,
    { timeout: 15000 },
  );
}

async function waitForPageReady(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
}

async function submitEncounterCreateForm(page: Page): Promise<string> {
  const responsePromise = page.waitForResponse(
    (response) => {
      const url = new URL(response.url());
      return (
        url.pathname === '/api/encounters' &&
        response.request().method() === 'POST'
      );
    },
    { timeout: 15000 },
  );

  const submitBtn = page.getByTestId('submit-encounter-btn');
  await expect(submitBtn).toBeEnabled();
  await submitBtn.click();

  const response = await responsePromise;
  expect(response.status()).toBe(201);

  const body = (await response.json()) as CreateEncounterResponse;
  expect(body.success).toBe(true);
  expect(body.id).toBeTruthy();

  return body.id!;
}

async function firstAssignmentId(page: Page, forceId: string): Promise<string> {
  return page.evaluate((id) => {
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          force?: {
            getState: () => {
              forces: Array<{
                id: string;
                assignments: readonly AssignmentSlot[];
              }>;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__;

    const force = stores?.force
      ?.getState()
      .forces.find((candidate) => candidate.id === id);
    const assignmentId = force?.assignments[0]?.id;
    if (!assignmentId) {
      throw new Error(`Force ${id} has no assignment slot`);
    }
    return assignmentId;
  }, forceId);
}

async function createAssignedLance({
  page,
  forceName,
  pilotName,
  unitId,
}: {
  readonly page: Page;
  readonly forceName: string;
  readonly pilotName: string;
  readonly unitId: string;
}): Promise<string> {
  const forceId = await createTestLance(page, forceName, 'Mercenary');
  expect(forceId).toBeTruthy();

  const pilotId = await createRegularPilot(page, pilotName);
  expect(pilotId).toBeTruthy();

  const assignmentId = await firstAssignmentId(page, forceId!);
  await expect(
    assignPilotAndUnit(page, assignmentId, pilotId!, unitId),
  ).resolves.toBe(true);

  return forceId!;
}

async function createConfiguredEncounter(
  page: Page,
  label: string,
  [playerUnitId, opponentUnitId]: readonly string[] = [
    PLAYER_UNIT_ID,
    OPPONENT_UNIT_ID,
  ],
): Promise<{ encounterId: string; encounterName: string }> {
  await page.goto('/gameplay');
  await waitForE2EStores(page);

  const stamp = `${Date.now()}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const playerForceId = await createAssignedLance({
    page,
    forceName: `${label} Player Lance ${stamp}`,
    pilotName: `${label} Player Pilot ${stamp}`,
    unitId: playerUnitId,
  });
  const opponentForceId = await createAssignedLance({
    page,
    forceName: `${label} Opponent Lance ${stamp}`,
    pilotName: `${label} Opponent Pilot ${stamp}`,
    unitId: opponentUnitId,
  });
  const encounterName = `${label} Encounter ${stamp}`;
  const encounterId = await createEncounterWithForces(
    page,
    encounterName,
    playerForceId,
    opponentForceId,
  );

  expect(encounterId).toBeTruthy();
  return { encounterId: encounterId!, encounterName };
}

async function createUnconfiguredEncounter(
  page: Page,
  label: string,
): Promise<string> {
  await page.goto('/gameplay');
  await waitForE2EStores(page);

  const encounterId = await createTestEncounter(page, {
    name: `${label} Encounter ${Date.now()}`,
    template: 'skirmish',
  });
  expect(encounterId).toBeTruthy();
  return encounterId!;
}

async function readGameplaySessionProof(
  page: Page,
): Promise<GameplaySessionProof> {
  return page.evaluate(() => {
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          gameplay?: {
            getState: () => GameplaySessionProof;
          };
        };
      }
    ).__ZUSTAND_STORES__;

    if (!stores?.gameplay) {
      throw new Error('Gameplay store not exposed');
    }

    return { session: stores.gameplay.getState().session };
  });
}

// =============================================================================
// Force Creation
// =============================================================================

test.describe('Encounter Flow - Force Creation', () => {
  test(
    'should create a player force',
    { tag: ['@encounter', '@smoke'] },
    async ({ page }) => {
      // RC7: the old flow guarded every step with optional visibility checks
      // — on a slow CI page compile the name fill silently skipped, the
      // submit button stayed disabled (`isValid = name.trim().length >= 2`,
      // forces/create.tsx:139), and the test timed out. Hard-wait every
      // step instead. The add-units-at-create surface (`add-unit-btn`,
      // `unit-option-*`, `save-force-btn`) no longer exists — units are
      // attached on the force detail page after creation.
      await page.goto('/gameplay/forces/create');

      // Wait for React hydration before filling: a pre-hydration fill()
      // sets the DOM value (toHaveValue would pass!) without firing the
      // controlled input's React onChange, so `name` state stays empty
      // and submit never enables. `__E2E_MODE__` is set by _app.tsx's
      // post-hydration exposeStoresForE2E() effect.
      await page.waitForFunction(
        () => (window as { __E2E_MODE__?: boolean }).__E2E_MODE__ === true,
        undefined,
        { timeout: 15_000 },
      );

      // Fill force name — submit enables at >= 2 trimmed chars
      const nameInput = page.getByTestId('force-name-input');
      await expect(nameInput).toBeVisible({ timeout: 15000 });
      await nameInput.fill('E2E Player Lance');
      await expect(nameInput).toHaveValue('E2E Player Lance');

      // Select force type (force-type-<ForceType>, Lance = 'lance')
      await page.getByTestId('force-type-lance').click();

      // Submit — page router.pushes to the new force's detail page
      const submitBtn = page.getByTestId('submit-force-btn');
      await expect(submitBtn).toBeEnabled();
      await submitBtn.click();

      await page.waitForURL(/\/gameplay\/forces\/(?!create)[^/]+$/, {
        timeout: 15000,
      });
    },
  );
});

// =============================================================================
// Encounter Creation
// =============================================================================

test.describe('Encounter Flow - Encounter Creation', () => {
  test(
    'should create an encounter from the create page',
    { tag: ['@encounter', '@smoke'] },
    async ({ page }) => {
      await page.goto('/gameplay/encounters/create');
      await waitForPageReady(page);

      // Fill encounter name
      const nameInput = page.getByTestId('encounter-name-input');
      await expect(nameInput).toBeVisible();
      await nameInput.fill('E2E Flow Test Encounter');
      await expect(nameInput).toHaveValue('E2E Flow Test Encounter');

      // Select template (skirmish)
      const skirmishTemplate = page.getByTestId('template-skirmish');
      await expect(skirmishTemplate).toBeVisible();
      await skirmishTemplate.click();

      // Submit encounter
      const encounterId = await submitEncounterCreateForm(page);

      // Should open the encounter detail page
      await page.goto(`/gameplay/encounters/${encounterId}`);
      await expect(page.getByTestId('forces-card')).toBeVisible({
        timeout: 15000,
      });
    },
  );

  test(
    'should configure encounter with forces',
    { tag: ['@encounter', '@smoke'] },
    async ({ page }) => {
      const { encounterId } = await createConfiguredEncounter(
        page,
        'Configured Flow',
      );

      await page.goto(`/gameplay/encounters/${encounterId}`);
      await expect(page.getByTestId('forces-card')).toBeVisible({
        timeout: 15000,
      });
      await expect(page.getByTestId('player-force-info')).toBeVisible();
      await expect(page.getByTestId('opponent-force-info')).toBeVisible();
      await expect(page.getByTestId('launch-encounter-btn')).toBeEnabled();
    },
  );
});

// =============================================================================
// Encounter Launch
// =============================================================================

test.describe('Encounter Flow - Launch', () => {
  test(
    'should disable launch without forces configured',
    { tag: ['@encounter', '@smoke'] },
    async ({ page }) => {
      const encounterId = await createUnconfiguredEncounter(
        page,
        'Blocked Launch Flow',
      );

      await page.goto(`/gameplay/encounters/${encounterId}`);
      await expect(page.getByTestId('encounter-detail-page')).toBeVisible({
        timeout: 15000,
      });
      await expect(page.getByTestId('player-force-empty')).toBeVisible();
      await expect(page.getByTestId('opponent-force-empty')).toBeVisible();
      await expect(page.getByText('Configuration Required')).toBeVisible();
      await expect(page.getByTestId('launch-encounter-btn')).toBeVisible();
      await expect(page.getByTestId('launch-encounter-btn')).toBeDisabled();
    },
  );
});

// =============================================================================
// Encounter Auto-Resolve
// =============================================================================

test.describe('Encounter Flow - Auto-Resolve', () => {
  for (const { title, label, units } of [
    {
      title: 'should auto-resolve encounter when launched',
      label: 'Auto Resolve Flow',
      units: undefined,
    },
    {
      title: 'should auto-resolve a published platoon against a squad',
      label: 'Small Unit Flow',
      units: [
        'infantry:foot-platoon-rifle',
        'battlearmor:elemental-battle-armor-[laser]sqd5',
      ],
    },
  ])
    test(title, { tag: ['@encounter', '@smoke'] }, async ({ page }) => {
      const { encounterId, encounterName } = await createConfiguredEncounter(
        page,
        label,
        units,
      );

      await page.goto(`/gameplay/encounters/${encounterId}`);
      await expect(page.getByTestId('launch-encounter-btn')).toBeEnabled({
        timeout: 15000,
      });
      await page.getByTestId('launch-encounter-btn').click();
      await page.waitForURL(`/gameplay/encounters/${encounterId}/pre-battle`, {
        timeout: 20000,
      });
      await expect(
        page.getByRole('heading', { name: `Pre-Battle: ${encounterName}` }),
      ).toBeVisible({ timeout: 20000 });
      await expect(page.getByTestId('mode-selection')).toBeVisible();
      await expect(page.getByTestId('auto-resolve-btn')).toBeEnabled();

      await page.getByTestId('auto-resolve-btn').click();

      await page.waitForURL(/\/gameplay\/games\/[^/?]+\/victory$/, {
        timeout: 30000,
      });
      const victoryScreen = page.getByTestId('victory-screen');
      await expect(victoryScreen).toBeVisible({
        timeout: 20000,
      });
      await expect(victoryScreen.getByTestId('victory-outcome')).toHaveText(
        /^(VICTORY|DEFEAT|DRAW)$/,
      );
      await expect(victoryScreen.getByTestId('victory-reason')).toHaveText(
        /^(Turn limit reached|Last side standing|Your side has no units left|No units left on either side|Objective complete|(Your|Enemy) Force Crippled|Both Forces Crippled)$/,
      );

      // On a phone the last figure, Status, is not cut off.
      await page.setViewportSize({ width: 390, height: 844 });
      const results = page.getByTestId('victory-unit-summary');
      const box = (await results.boundingBox())!;
      const status = (await results
        .locator('[data-label="Status"]')
        .first()
        .boundingBox())!;
      expect(status.x + status.width).toBeLessThanOrEqual(box.x + box.width);

      const state = await readGameplaySessionProof(page);
      expect(new URL(page.url()).pathname).toBe(
        `/gameplay/games/${state.session?.id}/victory`,
      );
      expect(state.session?.currentState.status).toBe('completed');
      expect(state.session?.currentState.result).toBeDefined();
    });
});

test(
  'keeps victory conditions edited on the encounter page',
  { tag: ['@encounter'] },
  async ({ page }) => {
    const { encounterId } = await createConfiguredEncounter(
      page,
      'Edited Conditions Flow',
    );
    await page.goto(`/gameplay/encounters/${encounterId}`);
    await expect(page.getByTestId('launch-encounter-btn')).toBeEnabled({
      timeout: 15000,
    });

    await page.getByText('Edit Victory Conditions and Rules').click();
    await page.getByLabel('Primary Objective').selectOption('cripple');
    await page.getByLabel('Max Turns').selectText();
    await page.getByLabel('Max Turns').pressSequentially('15');
    await expect(page.getByLabel('Max Turns')).toHaveValue('15');
    await expect
      .poll(async () => {
        const response = await page.request.get(
          `/api/encounters/${encounterId}`,
        );
        return (await response.json()).encounter.victoryConditions;
      })
      .toEqual([
        { type: 'cripple', threshold: 50 },
        { type: 'turn_limit', turnLimit: 15 },
      ]);

    await page.reload();
    await expect(page.getByTestId('victory-conditions-list')).toContainText(
      '15',
    );
    await expect(page.getByTestId('launch-encounter-btn')).toBeEnabled({
      timeout: 15000,
    });

    // The limit goes along when the battle is opened before it is saved.
    await page.getByText('Edit Victory Conditions and Rules').click();
    await page.getByLabel('Max Turns').fill('');
    await page.getByLabel('Max Turns').pressSequentially('18');
    await page.getByTestId('launch-encounter-btn').click();
    await expect(page.getByTestId('pre-battle-page')).toBeVisible();
    await expect(page.getByLabel('Max Turns')).toHaveValue('18');

    // The pre-battle page edits the same rules, and typing survives its saves.
    await page.getByLabel('Max Turns').selectText();
    await page.getByLabel('Max Turns').pressSequentially('24');
    await page.getByLabel('Cripple Threshold %').fill('');
    await page.getByLabel('Cripple Threshold %').pressSequentially('75');
    await expect(page.getByTestId('auto-resolve-btn')).toBeEnabled();
    await expect(page.getByLabel('Max Turns')).toHaveValue('24');
    await expect(page.getByLabel('Cripple Threshold %')).toHaveValue('75');
  },
);

// =============================================================================
// Encounter Game Session Verification
// =============================================================================

test.describe('Encounter Flow - Game Session', () => {
  test(
    'should create game session from encounter launch',
    { tag: ['@encounter', '@smoke'] },
    async ({ page }) => {
      const { encounterId, encounterName } = await createConfiguredEncounter(
        page,
        'Manual Session Flow',
      );

      await page.goto(`/gameplay/encounters/${encounterId}`);
      await expect(page.getByTestId('launch-encounter-btn')).toBeEnabled({
        timeout: 15000,
      });
      await page.getByTestId('launch-encounter-btn').click();
      await page.waitForURL(`/gameplay/encounters/${encounterId}/pre-battle`, {
        timeout: 20000,
      });
      await expect(
        page.getByRole('heading', { name: `Pre-Battle: ${encounterName}` }),
      ).toBeVisible({ timeout: 20000 });
      await expect(page.getByTestId('play-manually-btn')).toBeEnabled();

      await page.getByTestId('play-manually-btn').click();
      await page.waitForURL(/\/gameplay\/games\/[^/?]+$/, {
        timeout: 30000,
      });
      await expect(page.getByTestId('game-session')).toBeVisible({
        timeout: 20000,
      });

      const state = await readGameplaySessionProof(page);
      expect(state.session?.id).toBeTruthy();
      expect(state.session?.currentState.status).toBe('active');
      expect(state.session?.currentState.turn).toBeGreaterThanOrEqual(1);
      expect(state.session?.currentState.phase).toBeTruthy();
    },
  );
});

// =============================================================================
// Encounter On A Generated Map
// =============================================================================

interface BattleGround {
  readonly config: { readonly mapRadius: number };
  readonly hexTerrain: readonly {
    readonly coordinate: { readonly q: number; readonly r: number };
    readonly elevation: number;
  }[];
}

/** The ground a battle opened with. */
const battleGround = (page: Page) =>
  page.evaluate(() => {
    const { session } = (
      window as unknown as {
        __ZUSTAND_STORES__: {
          gameplay: {
            getState(): {
              session: { events: readonly { payload: unknown }[] } | null;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__.gameplay.getState();
    return (session?.events[0]?.payload ?? null) as BattleGround | null;
  });
const levelsOf = (hexes: BattleGround['hexTerrain']) =>
  hexes
    .map(
      ({ coordinate: { q, r }, elevation }) => `${q},${r} level ${elevation}`,
    )
    .sort();

for (const [width, height, hasTouch] of [
  [1440, 900, false],
  [390, 844, true],
] as const) {
  test.describe(`Encounter Flow - generated map at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch });

    test(
      'fights on the generated map chosen last, also after a reload',
      { tag: ['@encounter'] },
      async ({ page }) => {
        const { encounterId } = await createConfiguredEncounter(
          page,
          'Generated Map Flow',
        );
        await page.goto(`/gameplay/encounters/${encounterId}/pre-battle`);
        await expect(
          page.getByRole('tab', { name: 'Preset Maps' }),
        ).toHaveAttribute('aria-selected', 'true');
        const launch = page.getByRole('button', {
          name: 'Launch Battle',
          exact: true,
        });
        // In view from the start, and with all the settings open.
        await expect(launch).toBeInViewport({ ratio: 1 });
        await expect(launch).toBeEnabled();

        await page.getByRole('tab', { name: 'Generated Maps' }).click();
        await expect(
          page.getByRole('tab', { name: 'Load Board' }),
        ).toBeInViewport({ ratio: 1 });
        await expect(
          page.getByRole('img', { name: 'Map preview' }),
        ).toBeVisible();
        if (hasTouch)
          await page.getByRole('button', { name: /^Valley, / }).click();
        await page.getByLabel('Size', { exact: true }).selectOption('12');
        await expect(page.getByTestId('map-made-anew')).toHaveText(
          /^Map \d+ was made anew for the new size\.$/,
        );
        await expect(launch).toBeEnabled();
        await expect(launch).toBeInViewport({ ratio: 1 });
        // The page does not scroll sideways.
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth,
          ),
        ).toBe(true);

        const response = await page.request.get(
          `/api/encounters/${encounterId}`,
        );
        const { board, origin } = (await response.json()).encounter.mapConfig;
        expect(origin.recipe.radius).toBe(12);

        await launch.click();
        await page.waitForURL(/\/gameplay\/games\/[^/?]+$/, {
          timeout: 30000,
        });
        await expect(page.getByTestId('game-session')).toBeVisible({
          timeout: 20000,
        });
        const expectTheMap = async () => {
          await expect.poll(() => battleGround(page)).not.toBeNull();
          const ground = (await battleGround(page))!;
          expect(ground.config.mapRadius).toBe(12);
          expect(levelsOf(ground.hexTerrain)).toEqual(levelsOf(board.hexes));
        };
        await expectTheMap();
        await page.reload();
        await expect(page.getByTestId('game-session')).toBeVisible({
          timeout: 20000,
        });
        await expectTheMap();
      },
    );
  });
}
