/**
 * Play a full Quick Game turn using the public controls. The store is read only.
 */
import { expect, test, type Page } from '@playwright/test';

import {
  closeBattleRoster,
  showForce,
  expectBattleRoster,
  expectSharedDesktopBattle,
  openBattleRoster,
} from './helpers/battleRail';
import {
  completePhase,
  preparePhysicalLayout,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import {
  battleAdvance as advance,
  battlePanel,
  declineActivation as pass,
  reviewShots,
} from './helpers/sharedBattle';

async function readTurn(page: Page) {
  return page.evaluate(() => {
    const session = window.__ZUSTAND_STORES__?.gameplay.getState().session;
    if (!session) throw new Error('No Quick Game session');
    const { turn, phase, firstMover, initiativeWinner, units, sequencedTurns } =
      session.currentState;
    const events = session.events.filter((e) => e.turn === turn);
    return {
      turn,
      phase,
      firstMover,
      initiativeWinner,
      sequencedTurns,
      players: session.units.filter((u) => u.side === 'player').length,
      // Reinforcements join the roster on the turn they arrive.
      enemies: session.units.filter(
        (u) => u.side === 'opponent' && !u.arrivesOnTurn,
      ).length,
      moves: events
        .filter((e) => e.type === 'movement_locked')
        .map((e) => units[e.actorId!].side),
      shots: events
        .filter((e) => e.type === 'attack_locked')
        .map((e) => units[e.actorId!].side),
      rolls: events.filter((e) => e.type === 'initiative_rolled').length,
      choices: events.filter((e) => e.type === 'initiative_order_set').length,
      resolved: events.filter((e) => e.type === 'attack_resolved').length,
    };
  });
}

/**
 * Desktop live board: the map fills the viewport, the shared phase pill sits
 * top left, and both teams with morale live in the turn order it opens.
 * Hold sits with the shared edge controls, outside the roster.
 */
async function expectDesktopBoard(page: Page, unitCount: number) {
  const view = page.viewportSize()!;
  const map = page.getByTestId('hex-map-container');
  const status = page.getByTestId('compact-status');
  await expectSharedDesktopBattle(page);
  await expect(status.getByTestId('phase-name')).toBeVisible();
  await expect(
    page
      .getByTestId('compact-hold')
      .getByRole('button', { name: /^Hold Position/ }),
  ).toBeVisible();

  const mapBox = (await map.boundingBox())!;
  expect(Math.abs(mapBox.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(mapBox.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(mapBox.width - view.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(mapBox.height - view.height)).toBeLessThanOrEqual(1);

  // The status and the units left are one line, and the line is centred.
  const statusBox = (await status.boundingBox())!;
  const pending = page.getByTestId('compact-pending');
  const last = (await pending.count())
    ? (await pending.boundingBox())!
    : statusBox;
  expect(
    Math.abs((statusBox.x + last.x + last.width) / 2 - view.width / 2),
  ).toBeLessThanOrEqual(1);
  expect(statusBox.y).toBeLessThan(view.height / 4);
  expect(statusBox.width).toBeLessThanOrEqual(view.width / 3);
  expect(statusBox.height).toBeLessThanOrEqual(view.height / 4);

  // Opened from the pill: both forces reachable, nothing overlapping.
  const { panel, rail } = await expectBattleRoster(page);
  await expect(rail.getByTestId('phase-name')).toHaveCount(0);
  await expect(
    rail.getByRole('button', { name: 'Pass Activation' }),
  ).toHaveCount(0);
  const panelBox = (await panel.boundingBox())!;
  expect(panelBox.y).toBeGreaterThanOrEqual(statusBox.y + statusBox.height);
  expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(view.height);

  // Both teams and morale stay in the roster, named and visible over the map.
  await expect(rail.getByRole('meter')).toHaveCount(2);
  await expect(rail.getByTestId(/^morale-row-/)).toHaveCount(2);

  // Unit labels are the topmost element at their centres once scrolled into
  // the panel, so the map underneath never swallows a click on the roster.
  let count = 0;
  for (const side of ['allied', 'opposing']) {
    const list = await showForce(rail, side);
    const targets = list.getByTestId(/^rail-unit-.*-label$/);
    const rows = await list.getByRole('listitem').count();
    await expect(targets).toHaveCount(rows);
    count += rows;
    const covered = await targets.evaluateAll((all) =>
      all
        .filter((el) => {
          el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          const r = el.getBoundingClientRect();
          if (
            !r.width ||
            !r.height ||
            r.top < 0 ||
            r.left < 0 ||
            r.bottom > window.innerHeight ||
            r.right > window.innerWidth
          )
            return true;
          const hit = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          return !hit || !(el.contains(hit) || hit.contains(el));
        })
        .map((el) => el.getAttribute('data-testid')),
    );
    expect(covered).toEqual([]);
  }
  expect(count).toBe(unitCount);
  await closeBattleRoster(page);
}

test('an enemy initiative win automatically hands the first movement to the player @game', async ({
  page,
}) => {
  test.setTimeout(100_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startInteractiveQuickSkirmish(page, undefined, 42);
  await advance(page).click();
  await expect(pass(page)).toBeEnabled();
  expect(await readTurn(page)).toMatchObject({
    turn: 1,
    phase: 'movement',
    rolls: 1,
    choices: 1,
    initiativeWinner: 'opponent',
    firstMover: 'player',
    moves: [],
  });
});

test('the winner defers, both teams alternate, and a second turn needs fresh initiative @game', async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await startInteractiveQuickSkirmish(page, undefined, 987);
  await expect(advance(page)).toContainText('Roll Initiative');
  await advance(page).click();
  const order = page.getByRole('region', { name: 'Initiative order' });
  await expect(order).toContainText('You won initiative');
  const initial = await readTurn(page);
  expect(initial).toMatchObject({
    sequencedTurns: true,
    turn: 1,
    phase: 'initiative',
    rolls: 1,
    choices: 0,
    players: 2,
    initiativeWinner: 'player',
  });
  expect(initial.firstMover).toBeUndefined();
  await page.screenshot({ path: info.outputPath('quick-choice.png') });
  await order.getByRole('button', { name: 'Let the enemy go first' }).click();
  await expect(pass(page)).toBeVisible();
  await expect(pass(page)).toBeEnabled();
  expect((await readTurn(page)).moves).toEqual(['opponent']);
  await expectDesktopBoard(page, initial.players + initial.enemies);
  await page.screenshot({ path: info.outputPath('quick-partial.png') });
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(page.getByTestId('compact-orders')).toBeInViewport({ ratio: 1 });
  await expect(pass(page)).toBeHidden();
  await expect(advance(page)).toBeHidden();
  await page.screenshot({ path: info.outputPath('quick-mobile.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByTestId('compact-battle')).toHaveCount(0);
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  const expected: string[] = [];
  for (let i = 0; i < Math.max(initial.players, initial.enemies); i++) {
    if (i < initial.enemies) expected.push('opponent');
    if (i < initial.players) expected.push('player');
  }
  for (const playerPhase of ['moves', 'shots'] as const) {
    for (let i = 0; i < initial.players; i++) {
      await expect(pass(page)).toBeEnabled();
      await expect(advance(page)).toHaveCount(0);
      await pass(page).click();
    }
    await expect(advance(page)).toBeEnabled();
    const locked = await readTurn(page);
    expect(locked[playerPhase]).toEqual(expected);
    expect(locked.resolved).toBe(0);
    expect(locked.choices).toBe(1);
    // Every unit shows its locked check, drawn inside its box, in the roster.
    const { rail } = await openBattleRoster(page);
    await expect(
      rail.locator('[data-force-heading] button[aria-expanded="false"]'),
    ).not.toHaveCount(0);
    for (const [side, count] of [
      ['allied', initial.players],
      ['opposing', initial.enemies],
    ] as const) {
      await showForce(rail, side);
      const checks = rail.getByTestId(/rail-unit-.*-check$/);
      await expect(checks).toHaveCount(count);
      expect(
        await checks.evaluateAll((boxes) =>
          boxes.every((box) => {
            const rect = box.getBoundingClientRect();
            const glyph = box.querySelector('svg')!.getBoundingClientRect();
            return (
              glyph.width > 0 &&
              glyph.height > 0 &&
              glyph.width <= rect.width &&
              glyph.height <= rect.height
            );
          }),
        ),
      ).toBe(true);
    }
    await page.screenshot({
      path: info.outputPath('quick-' + playerPhase + '.png'),
    });
    await closeBattleRoster(page);
    await completePhase(
      page,
      playerPhase === 'moves' ? 'Lock Movement' : 'Lock Shooting',
    );
    await expect(page.getByTestId('movement-arrow')).toHaveCount(0);
  }
  await expect(page.getByTestId('phase-name')).toHaveText('Melee');
  const reviewed = await readTurn(page);
  if (reviewed.resolved) {
    await expect(await reviewShots(page)).toContainText(
      '1 of ' + reviewed.resolved,
    );
    await page.keyboard.press('Escape');
  }
  await completePhase(page, 'Resolve Melee');
  await expect(advance(page)).toContainText('Resolve Heat');
  await advance(page).click();
  await expect(advance(page)).toContainText('End Turn');
  await advance(page).click();
  await expect(advance(page)).toContainText('Roll Initiative');
  expect(await readTurn(page)).toMatchObject({ turn: 2, rolls: 0, choices: 0 });
  await advance(page).click();
  await expect.poll(async () => (await readTurn(page)).rolls).toBe(1);
});

async function readEarlyMelee(page: Page) {
  return page.evaluate(() => {
    const session = window.__ZUSTAND_STORES__?.gameplay.getState().session;
    if (!session) throw new Error('No Quick Game session');
    const { turn, phase, units } = session.currentState;
    const events = session.events.filter((e) => e.turn === turn);
    const payload = (e: (typeof events)[number]) =>
      e.payload as Record<string, unknown>;
    return {
      turn,
      phase,
      movement: Object.fromEntries(
        Object.entries(units).map(([id, u]) => [id, u.movementThisTurn]),
      ),
      phases: events
        .filter((e) => e.type === 'phase_changed')
        .map((e) => payload(e).fromPhase + '>' + payload(e).toPhase),
      declared: events
        .filter((e) => e.type === 'physical_attack_declared')
        .map((e) => ({
          sequence: e.sequence,
          attackerId: payload(e).attackerId,
          targetId: payload(e).targetId,
          attackType: payload(e).attackType,
        })),
      resolved: events
        .filter((e) => e.type === 'physical_attack_resolved')
        .map((e) => ({
          sequence: e.sequence,
          attackerId: payload(e).attackerId,
        })),
      shootingEntry: events.findLast(
        (e) =>
          e.type === 'phase_changed' &&
          payload(e).fromPhase === 'physical_attack' &&
          payload(e).toPhase === 'weapon_attack',
      )?.sequence,
    };
  });
}

test('a run into contact declares an early charge that resolves before shooting @game @combat', async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  const { player, enemy } = await preparePhysicalLayout(page, 'run');

  // Setup stops at the engine's movement-to-melee edge, before resolution.
  const opened = await readEarlyMelee(page);
  expect(opened.phase).toBe('physical_attack');
  expect(opened.phases.at(-1)).toBe('movement>physical_attack');
  expect(opened.movement[player]).toBe('run');
  expect(opened.declared).toEqual([]);
  expect(opened.resolved).toEqual([]);
  await expect(advance(page)).toHaveCount(0);
  await expect(page.getByTestId('phase-name')).toHaveText('Early Melee');
  await expect(pass(page)).toBeEnabled();
  await page.getByTestId('compact-orders').click();
  const panel = battlePanel(page);
  await expect(panel).toHaveAttribute('data-battle-panel', 'orders');
  await expect(
    panel.getByText(/An early attack uses this turn.s melee/),
  ).toBeVisible();
  const planning = panel.getByTestId('combat-planning-panel-physical');
  await expect(planning).toBeVisible();
  const target = planning.getByTestId('physical-attack-target-' + enemy);
  await expect(target).toBeVisible();
  if ((await target.getAttribute('aria-checked')) !== 'true')
    await target.click();
  await expect(target).toHaveAttribute('aria-checked', 'true');
  // Early melee offers only the movement attack this unit earned.
  const rows = planning.locator(
    '[data-testid^="physical-attack-option-"][data-eligible]',
  );
  await expect(rows).not.toHaveCount(0);
  expect(
    await rows.evaluateAll((all) =>
      all.map((row) => row.getAttribute('data-testid')),
    ),
  ).toEqual(['physical-attack-option-charge-body']);
  await expect(
    planning.getByTestId('physical-attack-option-charge-body'),
  ).toHaveAttribute('data-eligible', 'true');
  await page.screenshot({ path: info.outputPath('early-melee-charge.png') });

  await planning
    .getByTestId('physical-attack-preview-toggle-charge-body')
    .click();
  await page.getByTestId('physical-forecast-confirm-button').click();
  await expect(
    page.getByRole('dialog', { name: /physical attack/i }),
  ).toHaveCount(0);
  await expect
    .poll(async () => (await readEarlyMelee(page)).declared)
    .toEqual([
      expect.objectContaining({
        attackerId: player,
        targetId: enemy,
        attackType: 'charge',
      }),
    ]);
  expect((await readEarlyMelee(page)).resolved).toEqual([]);

  await completePhase(page, 'Resolve Early Melee');
  await expect(page.getByTestId('phase-name')).toHaveText('Shooting');
  await expect(pass(page)).toBeEnabled();
  await expect(advance(page)).toHaveCount(0);
  const shooting = await readEarlyMelee(page);
  expect(shooting).toMatchObject({
    turn: opened.turn,
    phase: 'weapon_attack',
  });
  expect(shooting.phases.slice(-2)).toEqual([
    'movement>physical_attack',
    'physical_attack>weapon_attack',
  ]);
  expect(shooting.resolved).toEqual([
    expect.objectContaining({ attackerId: player }),
  ]);
  expect(shooting.declared[0].sequence).toBeLessThan(
    shooting.resolved[0].sequence,
  );
  expect(shooting.resolved[0].sequence).toBeLessThan(
    shooting.shootingEntry ?? -1,
  );
  await page.screenshot({ path: info.outputPath('early-melee-shooting.png') });
});
