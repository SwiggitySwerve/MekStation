/**
 * Combat UI E2E Tests
 *
 * Tests for combat-related UI components: Record Sheet Display,
 * Heat Tracker, Event Log, and unit destruction states.
 *
 * NOTE: Combat LOGIC is extensively unit-tested (4,800+ lines in
 * src/utils/gameplay/__tests__/). These E2E tests focus on verifying
 * the UI correctly displays combat data.
 *
 * The demo is a fresh version 4 duel of two undamaged stock designs on the
 * shared desktop battle. A unit's record sheet opens in the edge panel
 * only when the player inspects it from the turn order; the store is read,
 * never written.
 *
 * @tags @combat
 */

import { test, expect, type Locator, type Page } from '@playwright/test';

import {
  getUnitState,
  readDemoTurn,
  DEMO_UNITS,
  DEMO_ARMOR,
  DEMO_STRUCTURE,
  DEMO_WEAPONS,
} from './fixtures/game';
import { openBattleRoster } from './helpers/battleRail';
import {
  beginPlayerMovement,
  plotGroundRoute,
} from './helpers/interactiveQuickSkirmish';
import {
  battleAdvance,
  battleMenu,
  battlePanel,
  showEventLogToggle,
} from './helpers/sharedBattle';
import { expectReadableWeapons } from './helpers/weaponLayout';
import { GameSessionPage } from './pages/game.page';

// =============================================================================
// Test Configuration
// =============================================================================

test.setTimeout(30000);

// Helper to ensure gameplay store is available before tests
async function waitForStoreReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const win = window as unknown as {
        __ZUSTAND_STORES__?: { gameplay?: unknown };
      };
      return win.__ZUSTAND_STORES__?.gameplay !== undefined;
    },
    undefined,
    { timeout: 10000 },
  );
}

/** Open the demo at its fresh round-1 initiative on the desktop battle. */
async function openDemo(page: Page): Promise<GameSessionPage> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sessionPage = new GameSessionPage(page);
  await sessionPage.navigate('demo');
  await waitForStoreReady(page);
  await sessionPage.waitForGameLoaded();
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  await expect(battleAdvance(page)).toContainText('Roll Initiative');
  return sessionPage;
}

/**
 * Inspect a unit through the visible controls and return the open sheet
 * slot. The Atlas is an ally: the turn order focuses it and its Inspect
 * button opens the sheet. The Hunchback is an enemy: picking it in the turn
 * order inspects it directly.
 */
async function inspectUnit(
  page: Page,
  unitId: string,
  tab?: 'Weapons' | 'Details',
): Promise<Locator> {
  const { rail } = await openBattleRoster(page);
  await rail.getByTestId(`rail-unit-${unitId}`).click();
  if (unitId === DEMO_UNITS.PLAYER.id) {
    await expect(page.getByTestId('desktop-battle')).toHaveAttribute(
      'data-focus-unit',
      unitId,
    );
    const inspect = page.getByTestId('compact-unit');
    await expect(inspect).toHaveAccessibleName(
      `Inspect ${DEMO_UNITS.PLAYER.name}`,
    );
    await inspect.click();
  }
  await expect(battlePanel(page)).toHaveAttribute('data-battle-panel', 'unit');
  const sheet = battlePanel(page).getByTestId('record-sheet-panel');
  await expect(sheet).toBeVisible();
  if (tab) await battlePanel(page).getByRole('tab', { name: tab }).click();
  return sheet;
}

/**
 * Walk the Atlas through the live movement controls and wait until both
 * Mechs have moved. Returns the Atlas's recorded movement this turn.
 */
async function walkAtlas(
  page: Page,
): Promise<{ movementThisTurn: string; hexesMovedThisTurn: number }> {
  await beginPlayerMovement(page);
  await plotGroundRoute(page, 'mouse');
  // A wide board shows the speeds in the panel for the whole move.
  await expect(battlePanel(page)).toHaveAttribute(
    'data-battle-panel',
    'orders',
  );
  const walk = page.getByTestId('budget-option-walk');
  await walk.click();
  await expect(walk).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('movement-lock-in-btn').click();
  await expect
    .poll(async () =>
      (await readDemoTurn(page)).moves.map((m) => m.unitId).sort(),
    )
    .toEqual([DEMO_UNITS.PLAYER.id, DEMO_UNITS.OPPONENT.id].sort());
  const moved = await page.evaluate((id) => {
    const unit = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          gameplay?: {
            getState: () => {
              session: {
                currentState: {
                  units: Record<
                    string,
                    { movementThisTurn: string; hexesMovedThisTurn: number }
                  >;
                };
              } | null;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__?.gameplay?.getState().session?.currentState.units[id];
    return unit
      ? {
          movementThisTurn: unit.movementThisTurn,
          hexesMovedThisTurn: unit.hexesMovedThisTurn,
        }
      : null;
  }, DEMO_UNITS.PLAYER.id);
  expect(moved).not.toBeNull();
  expect(moved!.movementThisTurn).toBe('walk');
  expect(moved!.hexesMovedThisTurn).toBeGreaterThan(0);
  return moved!;
}

async function openEventLog(page: Page): Promise<void> {
  const toggle = await showEventLogToggle(page);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(battlePanel(page)).toBeHidden();
  await expect(page.getByTestId('event-log-drawer')).toBeVisible();
  await expect(page.getByTestId('event-log-search')).toBeFocused();
}

// =============================================================================
// Record Sheet Display Tests
// =============================================================================

test.describe('Record Sheet Display @smoke @combat', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page);
  });

  test('shows no unit selected initially', async ({ page }) => {
    // The fresh battle opens with the board clear: no unit is inspected,
    // so no sheet or edge panel covers the map.
    await expect(battlePanel(page)).toBeHidden();
    await expect(page.getByTestId('record-sheet-panel')).toHaveCount(0);
    await expect(page.getByTestId('record-sheet')).toHaveCount(0);
  });

  test('displays record sheet when unit is selected', async ({ page }) => {
    const sheet = await inspectUnit(page, DEMO_UNITS.PLAYER.id);

    // Record sheet should be visible, named for the inspected Mech
    await expect(sheet.getByTestId('record-sheet')).toBeVisible();
    await expect(sheet.getByTestId('record-sheet')).toHaveAccessibleName(
      /Atlas.*record sheet/,
    );
  });

  test('displays correct unit name and designation', async ({ page }) => {
    await inspectUnit(page, DEMO_UNITS.PLAYER.id);

    // A stock unit's heading already includes its designation. The header
    // suppresses the duplicate when the unit reference matches the name.
    const name = battlePanel(page).getByTestId('record-sheet-unit-name');
    await expect(name).toHaveText(DEMO_UNITS.PLAYER.name);
    await expect(name).toContainText(DEMO_UNITS.PLAYER.designation);
    await expect(
      battlePanel(page).getByTestId('record-sheet-designation'),
    ).toHaveCount(0);
  });

  test('displays pilot status section', async ({ page }) => {
    const sheet = await inspectUnit(page, DEMO_UNITS.PLAYER.id, 'Details');

    // Pilot status should be visible
    await expect(sheet.getByTestId('pilot-status')).toBeVisible();

    // Pilot name should be displayed
    await expect(sheet.getByTestId('pilot-name')).toHaveText(
      DEMO_UNITS.PLAYER.pilotName,
    );
  });

  test('displays gunnery and piloting skills', async ({ page }) => {
    const sheet = await inspectUnit(page, DEMO_UNITS.PLAYER.id, 'Details');

    // Check gunnery
    await expect(sheet.getByTestId('pilot-gunnery')).toContainText(
      String(DEMO_UNITS.PLAYER.gunnery),
    );

    // Check piloting
    await expect(sheet.getByTestId('pilot-piloting')).toContainText(
      String(DEMO_UNITS.PLAYER.piloting),
    );
  });

  test('displays pilot wounds correctly for player unit (0 wounds)', async ({
    page,
  }) => {
    const sheet = await inspectUnit(page, DEMO_UNITS.PLAYER.id, 'Details');

    // Check wounds section exists
    await expect(sheet.getByTestId('pilot-wounds')).toBeVisible();

    // Player has 0 wounds - all wound indicators should be empty
    await expect(
      sheet.locator('[data-testid^="pilot-wound-"]'),
    ).not.toHaveCount(0);
    await expect(
      sheet.locator('[data-testid^="pilot-wound-"][data-filled="true"]'),
    ).toHaveCount(DEMO_UNITS.PLAYER.pilotWounds);
  });

  test('opponent unit renders intel-gated inspector without wound pips', async ({
    page,
  }) => {
    const sheet = await inspectUnit(page, DEMO_UNITS.OPPONENT.id);

    // Wave 7.3 opponent intel: inspecting an opponent renders the
    // redaction-aware TacticalUnitInspector, NOT the friendly record sheet
    // (RecordSheetOrInspector friendly gate). The friendly-only
    // `pilot-wound-*` pips (RecordSheetPanels) must not render at all.
    await expect(sheet.getByTestId('tactical-unit-inspector')).toBeVisible();
    await expect(sheet.getByTestId('record-sheet')).toHaveCount(0);
    await expect(page.locator('[data-testid^="pilot-wound-"]')).toHaveCount(0);

    // The redaction is UI-level only — the underlying state still carries
    // the opponent's pilot wounds (none at the fresh demo opening).
    const state = await getUnitState(page, DEMO_UNITS.OPPONENT.id);
    expect(state?.pilotWounds).toBe(DEMO_UNITS.OPPONENT.pilotWounds);
  });
});

// =============================================================================
// Armor and Structure Display Tests
// =============================================================================

test.describe('Armor/Structure Display @combat', () => {
  let sheet: Locator;

  test.beforeEach(async ({ page }) => {
    await openDemo(page);
    // Inspect the player unit for all tests
    sheet = await inspectUnit(page, DEMO_UNITS.PLAYER.id);
  });

  test('displays armor/structure section', async () => {
    const section = sheet.getByTestId('armor-structure-section');
    await section.scrollIntoViewIfNeeded();
    await expect(section).toBeVisible();
  });

  test('keeps armor headings, pilot and heat markers readable as the rail narrows', async ({
    page,
  }) => {
    const record = sheet.getByTestId('record-sheet');
    for (const width of [320, 280, 248]) {
      await record.evaluate((el, w) => {
        el.style.width = w + 'px';
      }, width);
      await battlePanel(page).getByRole('tab', { name: 'Armor' }).click();
      const headings = record
        .getByTestId('armor-structure-section')
        .getByRole('columnheader');
      await expect(headings).toHaveCount(4);
      expect
        .soft(
          await headings.evaluateAll((nodes) =>
            nodes
              .filter((node) => node.scrollWidth > node.clientWidth + 1)
              .map((node) => node.textContent),
          ),
          'Armor headings at ' + width,
        )
        .toEqual([]);
      await battlePanel(page).getByRole('tab', { name: 'Details' }).click();
      const markers = record.getByTestId(/^heat-tick-label-/);
      await expect(markers).toHaveCount(4);
      const gaps = await markers.evaluateAll((nodes) => {
        const boxes = nodes.map((node) => node.getBoundingClientRect());
        return boxes.slice(1).map((box, i) => box.left - boxes[i].right);
      });
      expect
        .soft(Math.min(...gaps), 'Heat markers at ' + width)
        .toBeGreaterThanOrEqual(4);
      const pilot = record.getByTestId('pilot-name');
      expect
        .soft(
          await pilot.evaluate((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return range.getClientRects().length;
          }),
          'Pilot name at ' + width,
        )
        .toBeLessThanOrEqual(2);
    }
  });

  test('displays all 8 standard locations', async () => {
    const locations = [
      'head',
      'center_torso',
      'left_torso',
      'right_torso',
      'left_arm',
      'right_arm',
      'left_leg',
      'right_leg',
    ];

    for (const location of locations) {
      const row = sheet.getByTestId(`location-row-${location}`);
      await row.scrollIntoViewIfNeeded();
      await expect(row).toBeVisible();
    }
  });

  test('displays correct center torso armor values', async () => {
    // Check center torso armor (front)
    const expectedCurrent = DEMO_ARMOR['unit-player-1'].center_torso;
    await expect(sheet.getByTestId('location-armor-center_torso')).toHaveText(
      String(expectedCurrent),
    );
  });

  test('displays rear armor for torso locations', async () => {
    // Check center torso rear armor
    const expectedCurrent = DEMO_ARMOR['unit-player-1'].center_torso_rear;
    await expect(
      sheet.getByTestId('location-armor-center_torso_rear'),
    ).toHaveText(String(expectedCurrent));
  });

  test('displays structure values', async () => {
    // Check center torso structure
    const expected = DEMO_STRUCTURE['unit-player-1'].center_torso;
    // The demo opens undamaged, and an undamaged value stands alone.
    await expect(
      sheet.getByTestId('location-structure-center_torso'),
    ).toHaveText(String(expected));
  });

  test('displays head armor values', async () => {
    const expectedCurrent = DEMO_ARMOR['unit-player-1'].head;
    await expect(sheet.getByTestId('location-armor-head')).toHaveText(
      String(expectedCurrent),
    );
  });
});

// =============================================================================
// Heat Display Tests
// =============================================================================

test.describe('Heat Display @combat', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page);
  });

  test('displays current heat value for player unit', async ({ page }) => {
    const sheet = await inspectUnit(page, DEMO_UNITS.PLAYER.id, 'Details');

    // The fresh Atlas starts cool: heat 0.
    await expect(sheet.getByTestId('heat-value')).toHaveText(
      String(DEMO_UNITS.PLAYER.initialHeat),
    );
  });

  test('opponent unit renders intel-gated inspector without exact heat', async ({
    page,
  }) => {
    const sheet = await inspectUnit(page, DEMO_UNITS.OPPONENT.id);

    // Wave 7.3 opponent intel: the friendly-only `heat-value` readout
    // (RecordSheetPanels) never renders for opponent units — the
    // intel-gated TacticalUnitInspector takes over instead.
    await expect(sheet.getByTestId('tactical-unit-inspector')).toBeVisible();
    await expect(page.getByTestId('heat-value')).toHaveCount(0);

    // Redaction is UI-level only — the store still carries the opening heat.
    const state = await getUnitState(page, DEMO_UNITS.OPPONENT.id);
    expect(state?.heat).toBe(DEMO_UNITS.OPPONENT.initialHeat);
  });

  test('displays heat bar', async ({ page }) => {
    const sheet = await inspectUnit(page, DEMO_UNITS.PLAYER.id, 'Details');

    const meter = sheet.getByRole('meter', { name: 'Heat' });
    await expect(meter).toBeVisible();
    await expect(meter).toHaveAttribute(
      'aria-valuenow',
      String(DEMO_UNITS.PLAYER.initialHeat),
    );
    await expect(meter.getByTestId('heat-bar')).toHaveCSS('width', '0px');
  });

  test('displays heat dissipation info', async ({ page }) => {
    const sheet = await inspectUnit(page, DEMO_UNITS.PLAYER.id, 'Details');

    // 20 single heat sinks dissipate 20 heat a turn.
    await expect(sheet.getByTestId('heat-dissipation')).toContainText(
      String(DEMO_UNITS.PLAYER.heatSinks),
    );
    await expect(sheet.getByTestId('record-sheet-heat-sinks')).toHaveText(
      `${DEMO_UNITS.PLAYER.heatSinks} sinks`,
    );
  });
});

// =============================================================================
// Weapons Display Tests
// =============================================================================

/** The Atlas's AC/20 mount: the ammo-fed weapon these tests read. */
const ATLAS_AC20 = DEMO_WEAPONS['unit-player-1'].find(
  (weapon) => weapon.name === 'AC/20',
)!;

test.describe('Weapons Display @combat', () => {
  let sheet: Locator;

  test.beforeEach(async ({ page }) => {
    await openDemo(page);
    sheet = await inspectUnit(page, DEMO_UNITS.PLAYER.id, 'Weapons');
  });

  test('displays weapons section', async () => {
    const section = sheet.getByTestId('weapons-section');
    await section.scrollIntoViewIfNeeded();
    await expect(section).toBeVisible();
  });

  test('keeps weapon names clear of locations and stats in a narrow drawer', async ({
    page,
  }) => {
    const section = sheet.getByTestId('weapons-section');
    await section.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const header = battlePanel(page).locator('header').first();
    await expect(
      header.getByRole('button', { name: 'Close panel' }),
    ).toBeInViewport({ ratio: 1 });
    await expect(header).toContainText(DEMO_UNITS.PLAYER.name);
    await expectReadableWeapons(sheet);
    const full = header.getByRole('button', { name: /^full names$/i });
    const laser = sheet
      .getByTestId(/^weapon-name-/)
      .filter({ hasText: /^M Laser$/ })
      .first();
    await expect(laser).toBeVisible();
    await full.click();
    await expect(full).toHaveAttribute('aria-pressed', 'true');
    await expect(
      sheet
        .getByTestId(/^weapon-name-/)
        .filter({ hasText: /^Medium Laser$/ })
        .first(),
    ).toBeVisible();
    await expectReadableWeapons(sheet);
    await full.click();
    await expect(laser).toBeVisible();
    // Exercise the same sheet in a narrower rail on a wide screen. Only
    // change rendered labels, never the game state or the saved fixture.
    await section.evaluate((el) => {
      const rows = el.querySelectorAll('[data-testid^="weapon-row-"]');
      for (const name of rows[0].querySelectorAll(
        '[data-testid^="weapon-name-"]',
      ))
        name.textContent = 'Machine Gun';
      for (const name of rows[1].querySelectorAll(
        '[data-testid^="weapon-name-"]',
      ))
        name.textContent = 'SubmachinegunWithAnExtendedBarrel';
      for (const ammo of el.querySelectorAll('[data-testid^="weapon-ammo-"]'))
        ammo.textContent = 'Ammo 1200/1200';
    });
    await expectReadableWeapons(sheet);
    await section.evaluate((el) => {
      el.style.width = '17rem';
    });
    await expectReadableWeapons(sheet);
  });

  test('displays correct number of weapons for player unit', async () => {
    // The stock AS7-D mounts 7 weapons
    await expect(sheet.locator('[data-testid^="weapon-row-"]')).toHaveCount(
      DEMO_WEAPONS['unit-player-1'].length,
    );
  });

  test('displays weapon name', async () => {
    // Check the AC/20 mount
    await expect(sheet.getByTestId(`weapon-name-${ATLAS_AC20.id}`)).toHaveText(
      'AC/20',
    );
  });

  test('displays weapon heat', async () => {
    // Check AC/20 heat (7)
    await expect(
      sheet.getByTestId(`weapon-heat-${ATLAS_AC20.id}`),
    ).toContainText(String(ATLAS_AC20.heat));
  });

  test('displays weapon damage', async () => {
    // Check AC/20 damage (20)
    await expect(
      sheet.getByTestId(`weapon-damage-${ATLAS_AC20.id}`),
    ).toContainText(String(ATLAS_AC20.damage));
  });

  test('displays weapon ammo for ammo-using weapons', async () => {
    // The stock AS7-D carries 2 tons of AC/20 ammo: 10 rounds, unfired.
    await expect(
      sheet.getByTestId(`weapon-ammo-${ATLAS_AC20.id}`),
    ).toContainText('10');
    // Energy weapons draw no ammo, so they show no counter.
    const laser = DEMO_WEAPONS['unit-player-1'].find(
      (weapon) => weapon.name === 'Medium Laser',
    )!;
    await expect(sheet.getByTestId(`weapon-row-${laser.id}`)).toBeVisible();
    await expect(sheet.getByTestId(`weapon-ammo-${laser.id}`)).toHaveCount(0);
  });

  test('displays all player weapons', async () => {
    for (const weapon of DEMO_WEAPONS['unit-player-1']) {
      const row = sheet.getByTestId(`weapon-row-${weapon.id}`);
      await row.scrollIntoViewIfNeeded();
      await expect(row).toBeVisible();
    }
  });
});

// =============================================================================
// Event Log Display Tests
// =============================================================================

test.describe('Event Log Display @combat', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page);
  });

  test('displays event log component', async ({ page }) => {
    const toggle = await showEventLogToggle(page);
    const log = page.getByTestId('event-log');
    await expect(log).toBeVisible();
    await expect(log.getByTestId('event-log-toggle')).toHaveAccessibleName(
      'Event log',
    );
    await expect(toggle).toHaveAttribute('aria-haspopup', 'dialog');
  });

  test('displays event log toggle button', async ({ page }) => {
    const toggle = await showEventLogToggle(page);
    await expect(toggle).toHaveText('');
    await expect(page.getByTestId('event-log-count')).toHaveCount(0);
  });

  test('displays event count', async ({ page }) => {
    await openEventLog(page);
    // Demo session has at least 2 events
    await expect(page.getByTestId('event-log-count')).toHaveText(
      /Event Log \(\d+\)/,
    );
  });

  test('can toggle event log collapsed state', async ({ page }) => {
    const drawer = page.getByTestId('event-log-drawer');
    const toggle = page.getByTestId('event-log-toggle');
    for (const method of ['close', 'escape']) {
      await openEventLog(page);
      if (method === 'close') await page.getByTestId('event-log-close').click();
      else await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(toggle).toBeHidden();
      await expect(battleMenu(page)).toBeFocused();
    }
  });

  test('displays event rows when expanded', async ({ page }) => {
    // The log is windowed: rows outside the view are not mounted, so the full
    // row count is each list item's aria-setsize. One row can cover several
    // recorded events, never fewer than one.
    await openEventLog(page);
    await expect(page.getByTestId('event-log-content')).toBeVisible();
    const countText = await page.getByTestId('event-log-count').textContent();
    const total = Number(countText?.match(/\((\d+)\)/)?.[1]);
    expect(total).toBeGreaterThanOrEqual(2); // demo session
    const items = page
      .getByRole('list', { name: 'Event Log' })
      .getByRole('listitem');
    const rows = Number(await items.first().getAttribute('aria-setsize'));
    expect(rows).toBeGreaterThan(0);
    expect(rows).toBeLessThanOrEqual(total);
    await expect(items.first()).toHaveAttribute('aria-posinset', '1');
    const mounted = await page.locator('[data-testid="event-row"]').count();
    expect(mounted).toBeGreaterThan(0);
    expect(mounted).toBeLessThanOrEqual(rows);
  });
});

// =============================================================================
// Movement Info Display Tests
// =============================================================================

test.describe('Movement Info Display @combat', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page);
  });

  test('displays movement info section', async ({ page }) => {
    const sheet = await inspectUnit(page, DEMO_UNITS.PLAYER.id, 'Details');
    const info = sheet.getByTestId('movement-info');
    await info.scrollIntoViewIfNeeded();
    await expect(info).toBeVisible();
    // Nobody has moved before initiative, so no distance is listed.
    await expect(sheet.getByTestId('hexes-moved')).toHaveCount(0);
  });

  test('displays movement type', async ({ page }) => {
    test.setTimeout(120_000);
    // Walk the Atlas through the live controls, then read its sheet.
    const moved = await walkAtlas(page);
    const sheet = await inspectUnit(page, DEMO_UNITS.PLAYER.id, 'Details');
    const movementType = sheet.getByTestId('movement-type');
    await movementType.scrollIntoViewIfNeeded();
    // The engine recorded a walk (checked in walkAtlas); the sheet says so.
    await expect(movementType).toHaveText(moved.movementThisTurn);
  });

  test('displays hexes moved', async ({ page }) => {
    test.setTimeout(120_000);
    const moved = await walkAtlas(page);
    const sheet = await inspectUnit(page, DEMO_UNITS.PLAYER.id, 'Details');
    // The sheet lists the distance the engine recorded for the walk.
    const hexesMoved = sheet.getByTestId('hexes-moved');
    await hexesMoved.scrollIntoViewIfNeeded();
    await expect(hexesMoved).toBeVisible();
    await expect(hexesMoved).toHaveText(
      new RegExp(`\\(${moved.hexesMovedThisTurn} hex(es)?\\)`),
    );
  });
});

// =============================================================================
// Unit State Tests (via Store)
// =============================================================================

test.describe('Unit State Verification @combat', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page);
  });

  test('player unit has correct heat in store', async ({ page }) => {
    const unitState = await getUnitState(page, DEMO_UNITS.PLAYER.id);
    expect(unitState?.heat).toBe(DEMO_UNITS.PLAYER.initialHeat);
  });

  test('player unit has correct pilot wounds in store', async ({ page }) => {
    const unitState = await getUnitState(page, DEMO_UNITS.PLAYER.id);
    expect(unitState?.pilotWounds).toBe(DEMO_UNITS.PLAYER.pilotWounds);
  });

  test('units are not destroyed in demo', async ({ page }) => {
    const playerState = await getUnitState(page, DEMO_UNITS.PLAYER.id);
    const opponentState = await getUnitState(page, DEMO_UNITS.OPPONENT.id);

    expect(playerState?.destroyed).toBe(false);
    expect(opponentState?.destroyed).toBe(false);
  });
});
