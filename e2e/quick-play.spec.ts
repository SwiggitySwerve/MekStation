/**
 * Quick Play E2E Tests
 *
 * Tests for the Quick Play game mode, including auto-resolve and interactive
 * battle flows. Quick Play allows jumping straight into standalone battles
 * without force/encounter setup.
 *
 * @tags @game @smoke
 */

import { test, expect, type Page } from '@playwright/test';

import { startInteractiveQuickSkirmish } from './helpers/interactiveQuickSkirmish';

interface QuickPlayRecoverySnapshot {
  readonly sessionId: string | undefined;
  readonly unitIds: readonly string[];
  readonly unitRefs: readonly string[];
  readonly stateUnitIds: readonly string[];
  readonly waitingUnitIds: readonly string[];
  readonly movementReady: Record<string, boolean>;
  readonly weaponsReady: Record<string, boolean>;
}

// =============================================================================
// Test Configuration
// =============================================================================

test.setTimeout(60000);

/** Wait for the gameplay store to be available. */
async function waitForStoreReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      return window.__ZUSTAND_STORES__?.gameplay !== undefined;
    },
    undefined,
    { timeout: 15000 },
  );
}

async function readQuickPlayRecoverySnapshot(
  page: Page,
): Promise<QuickPlayRecoverySnapshot> {
  return page.evaluate(() => {
    const state = window.__ZUSTAND_STORES__?.gameplay.getState();
    const units = state?.session?.units ?? [];
    const interactiveSession = state?.interactiveSession;
    const movementReady: Record<string, boolean> = {};
    const weaponsReady: Record<string, boolean> = {};

    // A reinforcement has no place on the map before its turn.
    const waiting = Object.keys(
      state?.session?.currentState.reinforcements ?? {},
    );
    for (const unit of units) {
      if (waiting.includes(unit.id)) continue;
      movementReady[unit.id] =
        !!interactiveSession &&
        interactiveSession.getMovementCapability(unit.id) !== null;
      weaponsReady[unit.id] =
        (interactiveSession?.getUnitWeapons(unit.id).length ?? 0) > 0;
    }

    return {
      sessionId: state?.session?.id,
      unitIds: units.map((unit) => unit.id),
      unitRefs: units.map((unit) => unit.unitRef),
      stateUnitIds: [
        ...Object.keys(state?.session?.currentState.units ?? {}),
        ...waiting,
      ],
      waitingUnitIds: waiting,
      movementReady,
      weaponsReady,
    };
  });
}

async function gotoQuickGame(page: Page): Promise<void> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await page.goto('/gameplay/quick', { waitUntil: 'domcontentloaded' });
      await expect(page).toHaveURL(/\/gameplay\/quick/);
      return;
    } catch (error) {
      if (attempt === 3) {
        throw error;
      }
      await page.waitForTimeout(500 * attempt);
    }
  }
}

async function startQuickGameSetup(page: Page): Promise<void> {
  await gotoQuickGame(page);

  await expect(
    page.getByRole('heading', { name: /quick game|select your units/i }),
  ).toBeVisible();

  const startQuickGame = page.getByRole('button', {
    name: /start quick game/i,
  });
  if (await startQuickGame.isVisible().catch(() => false)) {
    await startQuickGame.click();
  }

  await expect(
    page.getByRole('heading', { name: /select your units/i }),
  ).toBeVisible();
}

async function addDemoUnits(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Atlas AS7-D \d/i }).click();
  await page.getByRole('button', { name: /^Marauder MAD-3R \d/i }).click();
  await expect(page.getByTestId('next-step-btn')).toBeEnabled();
}

async function prepareQuickGameReview(page: Page): Promise<void> {
  await startQuickGameSetup(page);
  await addDemoUnits(page);
  await page.getByTestId('next-step-btn').click();

  await expect(
    page.getByRole('heading', { name: /configure scenario/i }),
  ).toBeVisible();
  await page.getByTestId('generate-scenario-btn').click();

  await expect(page.getByTestId('start-game-btn')).toBeVisible({
    timeout: 15000,
  });
}

async function autoResolveQuickGame(page: Page): Promise<void> {
  await prepareQuickGameReview(page);
  await page.getByTestId('start-game-btn').click();

  await expect(page.getByRole('tab', { name: /summary/i })).toBeVisible({
    timeout: 30000,
  });
}

// =============================================================================
// Quick Play - Page Load
// =============================================================================

test.describe('Quick Play Page', () => {
  test(
    'should load the quick play page',
    { tag: ['@game', '@smoke'] },
    async ({ page }) => {
      await gotoQuickGame(page);
      await expect(page).toHaveURL(/\/gameplay\/quick/);

      await expect(
        page.getByRole('heading', { name: /quick game|quick play/i }),
      ).toBeVisible();
      await expect(page.getByTestId('start-quick-game-btn')).toBeVisible();
    },
  );

  test(
    'should display unit selection area',
    { tag: ['@game', '@smoke'] },
    async ({ page }) => {
      await startQuickGameSetup(page);

      await expect(
        page.getByRole('heading', { name: 'Your Force' }),
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: 'Available Units' }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: /^Atlas AS7-D \d/i }),
      ).toBeVisible();
    },
  );
});

// =============================================================================
// Quick Play - Unit Selection
// =============================================================================

test.describe('Quick Play Unit Selection', () => {
  test(
    'should select player units',
    { tag: ['@game', '@smoke'] },
    async ({ page }) => {
      await startQuickGameSetup(page);
      await addDemoUnits(page);

      // Once in Your Force and once in Available Units. Exact, because each
      // force row also labels its miniature picker with the unit's name.
      await expect(page.getByText('Atlas AS7-D', { exact: true })).toHaveCount(
        2,
      );
      await expect(
        page.getByText('Marauder MAD-3R', { exact: true }),
      ).toHaveCount(2);
    },
  );

  test(
    'should show Watch AI Battle, Interactive Skirmish, and Auto-Resolve options',
    { tag: ['@game', '@smoke'] },
    async ({ page }) => {
      await prepareQuickGameReview(page);

      await expect(page.getByTestId('start-game-btn')).toBeVisible();
      await expect(page.getByTestId('watch-ai-battle-btn')).toBeVisible();
      await expect(page.getByTestId('interactive-skirmish-btn')).toBeVisible();
      await expect(
        page.getByRole('button', { name: /auto-resolve/i }),
      ).toBeVisible();
    },
  );
});

// =============================================================================
// Quick Play - Interactive Recovery
// =============================================================================

test.describe('Quick Play Interactive Recovery', () => {
  test(
    'should cold-recover every generated combatant with live capabilities',
    { tag: ['@game', '@recovery'] },
    async ({ page }, testInfo) => {
      const recoveryDiagnostics: string[] = [];
      page.on('console', (message) => {
        const text = message.text();
        if (
          text.includes('not found in the canonical catalog') ||
          text.includes('Encountered two children with the same key')
        ) {
          recoveryDiagnostics.push(text);
        }
      });

      await prepareQuickGameReview(page);
      await page.getByTestId('interactive-skirmish-btn').click();
      await expect(page).toHaveURL(/\/gameplay\/games\/[^/?]+$/);
      const launchedUrl = page.url();

      await expect(page.getByTestId('game-session')).toBeVisible({
        timeout: 20_000,
      });
      await waitForStoreReady(page);
      const launched = await readQuickPlayRecoverySnapshot(page);
      expect(launched.sessionId).toBeTruthy();
      expect(launched.unitIds.length).toBeGreaterThan(2);
      expect(new Set(launched.unitIds).size).toBe(launched.unitIds.length);
      expect([...launched.stateUnitIds].sort()).toEqual(
        [...launched.unitIds].sort(),
      );
      expect(
        launched.unitRefs.every((unitRef) =>
          /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(unitRef),
        ),
      ).toBe(true);
      expect(Object.values(launched.movementReady).every(Boolean)).toBe(true);
      expect(Object.values(launched.weaponsReady).every(Boolean)).toBe(true);

      await page.goto('/gameplay/quick', { waitUntil: 'domcontentloaded' });
      await expect(page).toHaveURL(launchedUrl);
      await expect(page.getByTestId('game-session')).toBeVisible({
        timeout: 20_000,
      });
      await page.waitForFunction(
        (expectedSessionId) => {
          const state = window.__ZUSTAND_STORES__?.gameplay.getState();
          return (
            state?.session?.id === expectedSessionId &&
            state?.interactiveSession !== null &&
            state?.interactiveSession !== undefined
          );
        },
        launched.sessionId,
        { timeout: 20_000 },
      );

      const recovered = await readQuickPlayRecoverySnapshot(page);
      expect(recovered.sessionId).toBe(launched.sessionId);
      expect(recovered.unitIds).toEqual(launched.unitIds);
      expect(recovered.unitRefs).toEqual(launched.unitRefs);
      expect(recovered.waitingUnitIds).toEqual(launched.waitingUnitIds);
      expect([...recovered.stateUnitIds].sort()).toEqual(
        [...recovered.unitIds].sort(),
      );
      expect(Object.values(recovered.movementReady).every(Boolean)).toBe(true);
      expect(Object.values(recovered.weaponsReady).every(Boolean)).toBe(true);
      expect(recoveryDiagnostics).toEqual([]);
      await expect(page.getByTestId('game-error')).toHaveCount(0);
      await page.screenshot({
        path: testInfo.outputPath('interactive-skirmish-cold-recovered.png'),
        fullPage: true,
      });
    },
  );

  test(
    'should preserve spectator capabilities through a cold reload',
    { tag: ['@game', '@recovery'] },
    async ({ page }, testInfo) => {
      await prepareQuickGameReview(page);
      await page.getByTestId('watch-ai-battle-btn').click();
      await expect(page).toHaveURL(/\/gameplay\/games\/[^/?]+\?spectator=1$/);
      const launchedUrl = page.url();

      await expect(
        page.getByRole('heading', {
          name: /AI vs AI.*Spectator Mode/i,
        }),
      ).toBeVisible({ timeout: 20_000 });
      await waitForStoreReady(page);
      const launched = await readQuickPlayRecoverySnapshot(page);
      expect(launched.sessionId).toBeTruthy();
      expect(launched.unitIds.length).toBeGreaterThan(2);
      expect(Object.values(launched.movementReady).every(Boolean)).toBe(true);
      expect(Object.values(launched.weaponsReady).every(Boolean)).toBe(true);

      await page.goto('/gameplay/quick', { waitUntil: 'domcontentloaded' });
      await expect(page).toHaveURL(launchedUrl);
      await expect(
        page.getByRole('heading', {
          name: /AI vs AI.*Spectator Mode/i,
        }),
      ).toBeVisible({ timeout: 20_000 });
      await waitForStoreReady(page);
      const recovered = await readQuickPlayRecoverySnapshot(page);
      expect(recovered.sessionId).toBe(launched.sessionId);
      expect(recovered.unitIds).toEqual(launched.unitIds);
      expect(Object.values(recovered.movementReady).every(Boolean)).toBe(true);
      expect(Object.values(recovered.weaponsReady).every(Boolean)).toBe(true);
      await expect(page.getByTestId('game-error')).toHaveCount(0);
      await page.screenshot({
        path: testInfo.outputPath('spectator-battle-cold-recovered.png'),
        fullPage: true,
      });

      // Unfinished Battles opens it as watched again, in a tab of its own.
      const list = await page.context().newPage();
      await list.goto('/gameplay/games');
      await list.getByRole('link', { name: /^Continue/ }).click();
      await expect(list).toHaveURL(launchedUrl);
      await expect(
        list.getByRole('heading', { name: /AI vs AI.*Spectator Mode/i }),
      ).toBeVisible({ timeout: 20_000 });
    },
  );
});

// =============================================================================
// Quick Play - Auto-Resolve Battle
// =============================================================================

test.describe('Quick Play On A Slow Link', () => {
  test.use({ serviceWorkers: 'block' });

  // The app turns a route change of three seconds into a full page load, which
  // throws the page away and fetches the battle a second time.
  test(
    'should open a skirmish without loading the page again',
    { tag: ['@smoke', '@game'] },
    async ({ page }) => {
      test.setTimeout(120_000);
      const loads: string[] = [];
      page.on('request', (request) => {
        if (
          request.isNavigationRequest() &&
          request.frame() === page.mainFrame()
        )
          loads.push(new URL(request.url()).pathname);
      });
      await startInteractiveQuickSkirmish(
        page,
        [/Atlas AS7-D/i],
        42,
        async () => {
          // Every request from here on takes longer than a route change may.
          const session = await page.context().newCDPSession(page);
          await session.send('Network.enable');
          await session.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: 3500,
            downloadThroughput: -1,
            uploadThroughput: -1,
          });
        },
      );
      expect(loads).toEqual(['/gameplay/quick']);
    },
  );
});

test.describe('Quick Play Auto-Resolve', () => {
  test(
    'should auto-resolve a battle',
    { tag: ['@game', '@smoke'] },
    async ({ page }) => {
      await autoResolveQuickGame(page);

      await expect(
        page.getByRole('heading', { name: /victory|defeat|draw/i }),
      ).toBeVisible();
      await expect(page.getByText(/battle statistics/i)).toBeVisible();
      await expect(page.getByText(/turns played/i).first()).toBeVisible();
      await expect(page.getByRole('tab', { name: /replay/i })).toBeVisible();
      await expect(page.getByTestId('play-again-same-btn')).toBeVisible();
    },
  );
});

// =============================================================================
// Quick Play - Hidden Information
// =============================================================================

/** The battle as the page holds it. */
const readHiddenBattle = (page: Page) =>
  page.evaluate(() => {
    const { session } = window.__ZUSTAND_STORES__!.gameplay.getState();
    const { turn, phase, units, fogView } = session!.currentState;
    return {
      turn,
      phase,
      units: Object.keys(units),
      contacts: Object.values(fogView?.contacts ?? {}),
      detail: session!.config.fogDetail,
      all: JSON.stringify(session),
    };
  });

/** One step for the player: a unit goes forward, else the phase goes on. */
async function playStep(page: Page): Promise<void> {
  const goFirst = page.getByRole('button', { name: 'Go first', exact: true });
  if (await goFirst.isVisible()) return goFirst.click();
  const acted = await page.evaluate(() => {
    const { gameplay } = window.__ZUSTAND_STORES__!;
    const battle = gameplay.getState().interactiveSession!;
    const id = battle.getActiveUnitId();
    const { phase, units } = battle.getState();
    if (phase === 'initiative' || !id || units[id]?.side !== 'player')
      return false;
    const { facing, position } = units[id];
    type Walk = Parameters<typeof battle.applyMovement>[3];
    for (let steps = 5; phase === 'movement' && steps > 0; steps--)
      if (battle.getActiveUnitId() === id)
        battle.applyMovement(
          id,
          { q: position.q, r: position.r - steps },
          facing,
          'walk' as Walk,
        );
    if (battle.getActiveUnitId() === id) battle.passActivation(id);
    gameplay.setState({ session: battle.getSession() });
    return true;
  });
  if (acted) return;
  const goOn = page.getByTestId('sp-advance-phase-button');
  if ((await goOn.isVisible()) && (await goOn.isEnabled()))
    // The phase can go on by itself between the look and the click.
    await goOn.click({ timeout: 2_000 }).catch(() => undefined);
}

test.describe('Quick Play Hidden Information', () => {
  test(
    'shows an enemy only once a unit of the player has found it',
    { tag: ['@game', '@recovery'] },
    async ({ page }) => {
      test.setTimeout(120_000);
      const enemies = /Awesome|Stinger|Wasp|fixed-opponent/i;
      await startInteractiveQuickSkirmish(
        page,
        [/Wolverine WVR-6R/i, /Marauder MAD-3R/i],
        7,
        undefined,
        undefined,
        'contact',
      );
      const nobodyFound = async () => {
        const { all, contacts, detail, units } = await readHiddenBattle(page);
        expect(detail).toBe('contact');
        expect(units).toHaveLength(2);
        expect(contacts).toEqual([]);
        expect(all).not.toMatch(enemies);
        expect(await page.locator('body').innerText()).not.toMatch(enemies);
      };
      await nobodyFound();

      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('game-session')).toBeVisible({
        timeout: 20_000,
      });
      await page.waitForFunction(
        () =>
          !!window.__ZUSTAND_STORES__?.gameplay.getState().interactiveSession,
      );
      await nobodyFound();

      // Unseen enemies move and the game goes on, until one comes in sight.
      let foundIn = 0;
      await expect(async () => {
        await playStep(page);
        const { contacts, turn } = await readHiddenBattle(page);
        if (contacts.some(({ seen }) => seen)) foundIn ||= turn;
        expect(foundIn).toBeGreaterThan(0);
      }).toPass({ intervals: [50], timeout: 45_000 });
      const token = page
        .locator('[data-testid^="unit-token-fixed-opponent"]')
        .first();
      await expect(token).toBeVisible();
      await expect(token).toContainText('Unknown Contact');

      // Through the shots and the melee of a turn with it.
      await expect(async () => {
        await playStep(page);
        const { turn } = await readHiddenBattle(page);
        expect(turn).toBeGreaterThan(foundIn + 1);
      }).toPass({ intervals: [50], timeout: 45_000 });
      await expect(page.getByTestId('game-session')).toBeVisible();
      expect((await readHiddenBattle(page)).all).not.toMatch(
        /Awesome|Stinger|Wasp/i,
      );
    },
  );
});
