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

import {
  expectArmorOverview,
  expectRecordTitleLine,
} from './helpers/armorLayout';
import { expectContentFits, expectTouchTargets } from './helpers/compactLayout';
import { playStep, readHiddenBattle } from './helpers/hiddenBattle';
import {
  beginPlayerMovement,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import { expectClearBoard } from './helpers/mobileBattle';
import { fixQuickSkirmishOpponent } from './helpers/quickSkirmishOpponents';
import { battlePanel } from './helpers/sharedBattle';
import { expectReadableWeapons } from './helpers/weaponLayout';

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

async function addDemoUnits(
  page: Page,
  first = /^Atlas AS7-D \d/i,
): Promise<void> {
  await page.getByRole('button', { name: first }).click();
  await page.getByRole('button', { name: /^Marauder MAD-3R \d/i }).click();
  await expect(page.getByTestId('next-step-btn')).toBeEnabled();
}

async function prepareQuickGameReview(
  page: Page,
  first?: RegExp,
  configure?: () => Promise<unknown>,
): Promise<void> {
  await startQuickGameSetup(page);
  await addDemoUnits(page, first);
  await page.getByTestId('next-step-btn').click();

  await expect(
    page.getByRole('heading', { name: /configure scenario/i }),
  ).toBeVisible();
  await configure?.();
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

      // At phone width Back moves to the second row. Check the actual
      // tab order against the controls on screen, including on browsers
      // that cannot reorder keyboard focus with a grid.
      const buttons = [
        page.getByRole('button', { name: 'Back to Configuration' }),
        page.getByTestId('watch-ai-battle-btn'),
        page.getByTestId('interactive-skirmish-btn'),
        page.getByTestId('start-game-btn'),
      ];
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const visible = await Promise.all(
          buttons.map(async (button) => {
            const { x, y } = (await button.boundingBox())!;
            return { x, y, button };
          }),
        );
        visible.sort((a, b) => a.y - b.y || a.x - b.x);
        await visible[0].button.focus();
        for (const { button } of visible.slice(1)) {
          await page.keyboard.press('Tab');
          await expect(button).toBeFocused();
        }
      }
    },
  );

  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const)
    test(
      `keeps the ways to start in view on a generated map at ${width}`,
      { tag: ['@game', '@smoke'] },
      async ({ page }) => {
        await page.setViewportSize({ width, height });
        await prepareQuickGameReview(page, undefined, () =>
          page
            .getByLabel('Biome (optional)')
            .selectOption({ label: 'Generated Map' }),
        );
        await expect(
          page.getByRole('img', { name: 'Map preview' }),
        ).toBeVisible({ timeout: 20_000 });
        // The step before was scrolled; this one opens at its top.
        await expect(
          page.getByRole('heading', { name: 'Quick Game', exact: true }),
        ).toBeInViewport({ ratio: 1 });
        expect(
          await page
            .locator('main')
            .first()
            .evaluate((main) => main.scrollTop),
        ).toBe(0);
        for (const id of [
          'watch-ai-battle-btn',
          'interactive-skirmish-btn',
          'start-game-btn',
        ]) {
          // Nothing has been scrolled; the phone's navigation is not on top.
          await expect(page.getByTestId(id)).toBeEnabled();
          await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
          await page.getByTestId(id).click({ trial: true });
        }
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
        ).toBe(0);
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
// Quick Play - Spectator
// =============================================================================

test.describe('Quick Play spectator', () => {
  test.use({ hasTouch: true, reducedMotion: 'reduce' });

  async function pauseAiBattle(page: Page, first?: RegExp) {
    await prepareQuickGameReview(page, first);
    await fixQuickSkirmishOpponent(page, true);
    await page.getByTestId('watch-ai-battle-btn').click();
    const playback = page.getByTestId('spectator-play-pause');
    await expect(playback).toHaveAccessibleName('Pause', { timeout: 20_000 });
    await playback.tap();
    await expect(playback).toHaveAccessibleName('Play');
  }

  test('spectator reads the player Atlas armor and seven weapons @game', async ({
    page,
  }, info) => {
    await pauseAiBattle(page);
    const panel = battlePanel(page);
    await page.getByTestId('compact-focus').tap();
    await panel
      .locator('button[data-side="player"][aria-label*="Atlas AS7-D"]')
      .tap();
    const inspect = page.getByTestId('compact-unit');
    await expect(inspect).toHaveAccessibleName(/^Inspect Atlas/i);
    await inspect.tap();

    const title = panel.getByTestId('record-sheet-unit-name');
    const rows = panel.getByTestId(/^weapon-row-/);
    const close = panel.getByTestId('compact-panel-close');
    for (const [width, height] of [
      [320, 568],
      [568, 320],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(page.locator('[data-phone-battle]')).toBeVisible();
      await expect(close).toBeInViewport({ ratio: 1 });
      const position = await close.boundingBox();
      for (const section of ['Armor', 'Weapons']) {
        await panel.getByRole('tab', { name: section, exact: true }).tap();
        await expect(title).toHaveAccessibleName('Atlas AS7-D');
        await expect(title).toHaveText(/^Atlas(?: AS7-D)?$/, {
          useInnerText: true,
        });
        await expect(title).toHaveAttribute('title', 'Atlas AS7-D');
        await expectRecordTitleLine(title);
        await expect(title).toBeInViewport({ ratio: 1 });
        await expectContentFits(title);
        expect(await close.boundingBox()).toEqual(position);
        const body = panel.locator(':scope > [data-battle-scroll]');
        await expect
          .poll(
            () =>
              body.evaluate((el) =>
                Math.max(
                  el.scrollWidth - el.clientWidth,
                  el.scrollHeight - el.clientHeight,
                  el.scrollTop,
                ),
              ),
            {
              message: `Spectator ${section} fits without scrolling at ${width}×${height}`,
            },
          )
          .toBeLessThanOrEqual(1);
        await expectClearBoard(page, 'Spectator ' + section);
        await page.screenshot({
          path: info.outputPath(`spectator-${section}-${width}.png`),
        });
        if (section === 'Armor') {
          await expectArmorOverview(panel);
        } else {
          await expectTouchTargets(panel.locator(':scope > header'));
          await expectReadableWeapons(panel);
          await expect(rows).toHaveCount(7);
          for (const row of await rows.all())
            await expect(row).toBeInViewport({ ratio: 1 });
        }
      }
    }
  });

  test('spectator reaches the last team row by keyboard and touch @game', async ({
    page,
  }, info) => {
    // Two allies and three opponents overflow the list even on the taller phone.
    await pauseAiBattle(page, /^Wolverine WVR-6R \d/i);

    const trigger = page.getByTestId('compact-focus');
    const team = page.getByRole('region', { name: 'Team units' });
    const rows = team.getByRole('listitem');
    const units = team.locator('button[data-unit-id]');
    const rim = team.locator('[data-wheel-rim][data-scrolling]');
    const input = await page.context().newCDPSession(page);
    try {
      for (const [width, height] of [
        [320, 568],
        [390, 844],
        [568, 320],
      ]) {
        await page.setViewportSize({ width, height });
        await expect(page.locator('[data-phone-battle]')).toBeVisible();
        const controls = page.getByTestId('spectator-controls');
        await expect(controls).toBeInViewport({ ratio: 1 });
        expect((await controls.boundingBox())!.width).toBeLessThan(width);
        expect((await trigger.boundingBox())!.y + 44).toBeLessThanOrEqual(
          (await controls.boundingBox())!.y,
        );
        await trigger.tap();
        await expect(units).toHaveCount(5);
        expect(
          await rows.evaluateAll((items) =>
            items.map((item) => item.getBoundingClientRect().height),
          ),
        ).toEqual([44, 44, 44, 44, 44]);
        await team.locator('button[data-unit-id][tabindex="0"]').press('Home');
        await expect(units.first()).toBeFocused();
        await expect(rows.first()).toBeInViewport({ ratio: 1 });
        await expect(rows.last()).not.toBeInViewport({ ratio: 1 });
        await expect(rim).toBeVisible();
        await expect(rim).not.toHaveAttribute('data-scrolled');
        await page.screenshot({
          path: info.outputPath('team-top-' + width + '.png'),
        });
        await expectClearBoard(page, 'Spectator team at top');

        await page.keyboard.press('End');
        await expect(units.last()).toBeFocused();
        await expect(rows.last()).toBeInViewport({ ratio: 1 });
        await expect(rim).toHaveAttribute('data-scrolled');
        await page.keyboard.press('Home');
        await expect(rows.first()).toBeInViewport({ ratio: 1 });
        await expect(rim).not.toHaveAttribute('data-scrolled');

        // Swipe the list itself. Tapping a row would scroll it into view first.
        const box = (await team.locator('[data-battle-scroll]').boundingBox())!;
        const finger = (
          type: 'touchStart' | 'touchMove' | 'touchEnd',
          fraction = 0,
        ) =>
          input.send('Input.dispatchTouchEvent', {
            type,
            touchPoints:
              type === 'touchEnd'
                ? []
                : [
                    {
                      x: box.x + box.width / 2,
                      y: box.y + box.height * fraction,
                    },
                  ],
          });
        await expect(async () => {
          await finger('touchStart', 0.9);
          await finger('touchMove', 0.5);
          await finger('touchMove', 0.1);
          await finger('touchEnd');
          await expect(rows.last()).toBeInViewport({ ratio: 1, timeout: 500 });
        }).toPass({ timeout: 5000 });
        await expect(rim).toHaveAttribute('data-scrolled');
        await page.screenshot({
          path: info.outputPath('team-end-' + width + '.png'),
        });
        await expectClearBoard(page, 'Spectator team at end');
        await trigger.tap();
        await expect(team).toBeHidden();
      }
    } finally {
      await input.detach();
    }
  });
});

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

// =============================================================================
// Quick Play - Timing Records
// =============================================================================

test.describe('Quick Play Timing Records', () => {
  test(
    'should record what opening the board and an order cost',
    { tag: ['@game'] },
    async ({ page }) => {
      await page.addInitScript(() =>
        localStorage.setItem('mekstation-timings', 'on'),
      );
      await prepareQuickGameReview(page);
      await page.getByTestId('interactive-skirmish-btn').click();
      await expect(page.getByTestId('game-session')).toBeVisible({
        timeout: 20_000,
      });

      const read = () =>
        page.evaluate(() => window.mekstationTimings?.records() ?? []);
      const recordOf = async (action: string) =>
        (await read()).find((record) => record.action === action);
      await expect.poll(() => recordOf('Open Board')).toBeTruthy();
      await beginPlayerMovement(page);
      await page.getByTestId('movement-lock-in-btn').click();
      await expect
        .poll(async () => (await recordOf('Commit Move'))?.parts.computer ?? 0)
        .toBeGreaterThan(0);

      const records = await read();
      for (const { ms, parts } of records)
        expect(
          Object.values(parts).reduce((sum, part) => sum + part, 0),
        ).toBeCloseTo(ms, 0);
      // A build without the model pack draws the units itself.
      expect(
        records
          .flatMap(({ errors }) => errors)
          .filter(({ what }) => !what.includes('/miniature')),
      ).toEqual([]);
      expect(JSON.stringify(records)).not.toMatch(/atlas|marauder/i);
    },
  );
});
