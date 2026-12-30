/**
 * Game Session E2E Tests
 *
 * The games list, the playable demo battle at /gameplay/games/demo, its
 * recorded replay at /gameplay/games/demo/replay and the missing-game error.
 * Orders go through the visible battle controls. The store is read only.
 *
 * @tags @game
 */

import { test, expect, type Browser, type Page } from '@playwright/test';

import {
  getGameSession,
  getSelectedUnitId,
  readDemoTurn,
  watchApiWrites,
  DEMO_UNITS,
  DEMO_INITIAL_STATE,
  DEMO_WEAPONS,
} from './fixtures/game';
import { expectSharedDesktopBattle } from './helpers/battleRail';
import { waitForStoreReady } from './helpers/gameplayStore';
import {
  beginPlayerMovement,
  completePhase,
  plotGroundRoute,
} from './helpers/interactiveQuickSkirmish';
import { aimWheelAtFirstTarget, battlePanel } from './helpers/sharedBattle';
import {
  GameListPage,
  GameListReadPage,
  GameSessionPage,
  GameReplayPage,
  type IReplayCursorView,
} from './pages/game.page';

// =============================================================================
// Test Configuration
// =============================================================================

test.setTimeout(30000);

const DESKTOP = { width: 1440, height: 900 } as const;
const PHONE = { width: 390, height: 844 } as const;
const PLAYER = DEMO_UNITS.PLAYER;
const OPPONENT = DEMO_UNITS.OPPONENT;

const advance = (page: Page) => page.getByTestId('sp-advance-phase-button');

async function openDemo(page: Page): Promise<GameSessionPage> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(DESKTOP);
  const session = new GameSessionPage(page);
  await session.navigate('demo');
  await waitForStoreReady(page);
  await session.waitForGameLoaded();
  await expect(advance(page)).toContainText('Roll Initiative');
  return session;
}

// =============================================================================
// Game List Page Tests
// =============================================================================

test.describe('Game List Page @smoke @game', () => {
  let listPage: GameListPage;
  let listReadPage: GameListReadPage;

  test.beforeEach(async ({ page }) => {
    listPage = new GameListPage(page);
    listReadPage = new GameListReadPage(page);
    await listPage.navigate();
    await waitForStoreReady(page);
  });

  test('shows games or empty state correctly', async ({ page }) => {
    // The list loads after the page.
    await expect(
      page
        .locator(
          '[data-testid^="game-card-"], [data-testid="games-empty-state"]',
        )
        .first(),
    ).toBeVisible();
    const cardCount = await listReadPage.getCardCount();
    if (cardCount === 0) {
      await expect(page.getByTestId('games-empty-state')).toBeVisible();
    } else {
      await expect(page.getByTestId('games-empty-state')).toHaveCount(0);
      await expect(
        page.locator('[data-testid^="game-card-"]').first(),
      ).toBeVisible();
    }
  });

  test('new game opens the playable demo battle', async ({ page }) => {
    await listPage.clickNewGameButton();
    await expect(page).toHaveURL(/\/gameplay\/games\/demo$/);
    await expect(page.getByTestId('game-session')).toBeVisible({
      timeout: 15000,
    });
    await expect(advance(page)).toContainText('Roll Initiative');
  });
});

// =============================================================================
// Demo Battle Opening
// =============================================================================

test.describe('Demo Battle Opening @smoke @game', () => {
  test('opens a fresh first-round version 4 duel of two stock designs', async ({
    page,
  }) => {
    const writes = watchApiWrites(page);
    const sessionPage = await openDemo(page);

    expect(await sessionPage.status.isLoading()).toBe(false);
    expect(await sessionPage.status.hasError()).toBe(false);

    const session = await getGameSession(page);
    expect(session).not.toBeNull();
    expect(session!.id).toBe(DEMO_INITIAL_STATE.id);
    expect(session!.currentState).toMatchObject({
      turn: DEMO_INITIAL_STATE.turn,
      phase: DEMO_INITIAL_STATE.phase,
      status: DEMO_INITIAL_STATE.status,
      sequencedTurns: true,
    });
    expect(session!.events[0].payload).toMatchObject({
      replayFidelityVersion: DEMO_INITIAL_STATE.replayFidelityVersion,
      turnSequence: DEMO_INITIAL_STATE.turnSequence,
    });
    // Deployment is recorded before GameStarted opens the first round.
    expect(session!.events[0]).toMatchObject({ type: 'game_created', turn: 0 });
    expect(session!.events[1]).toMatchObject({ type: 'game_started', turn: 1 });
    expect(session!.events.slice(1).every((e) => e.turn === 1)).toBe(true);
    expect(
      session!.events.filter((e) => e.type === 'initiative_rolled'),
    ).toEqual([]);

    // Two real stock designs, one per side, undamaged and cool.
    expect(
      session!.units.map((u) => [u.id, u.side, u.unitRef, u.name, u.pilotRef]),
    ).toEqual([
      [PLAYER.id, 'player', PLAYER.unitRef, PLAYER.name, PLAYER.pilotName],
      [
        OPPONENT.id,
        'opponent',
        OPPONENT.unitRef,
        OPPONENT.name,
        OPPONENT.pilotName,
      ],
    ]);
    for (const unit of [PLAYER, OPPONENT]) {
      expect(session!.currentState.units[unit.id]).toMatchObject({
        heat: unit.initialHeat,
        pilotWounds: unit.pilotWounds,
        destroyed: false,
      });
    }

    // The shared desktop battle owns the turn.
    await expect(page.getByTestId('desktop-battle')).toBeVisible();
    await expect(page.getByTestId('compact-battle')).toHaveCount(0);
    await expect(page.getByTestId('turn-number')).toHaveText(/^Round 1\b/);
    await expect(page.getByTestId('phase-name')).toHaveText('Initiative');

    // Both Mechs stand on the board at their engine positions.
    const opening = await readDemoTurn(page);
    for (const unit of [PLAYER, OPPONENT]) {
      await expect(page.getByTestId('unit-token-' + unit.id)).toHaveAttribute(
        'data-token-source-position',
        opening.positions[unit.id],
      );
    }

    // The camera controls change the view without touching the battle.
    expect(await sessionPage.map.isHexMapVisible()).toBe(true);
    await sessionPage.map.clickZoomIn();
    await sessionPage.map.clickZoomOut();
    await sessionPage.map.clickResetView();
    await expect(page.getByTestId('unit-token-' + PLAYER.id)).toBeVisible();
    expect((await readDemoTurn(page)).eventCount).toBe(opening.eventCount);
    expect(writes).toEqual([]);
  });

  test('reopening the demo starts a fresh battle', async ({ page }) => {
    await openDemo(page);
    await advance(page).click();
    await expect.poll(async () => (await readDemoTurn(page)).rolls).toBe(1);

    await page.reload();
    await waitForStoreReady(page);
    await new GameSessionPage(page).waitForGameLoaded();
    await expect(advance(page)).toContainText('Roll Initiative');
    expect(await readDemoTurn(page)).toMatchObject({
      turn: 1,
      phase: 'initiative',
      rolls: 0,
      moves: [],
    });
  });
});

// =============================================================================
// Live Demo Play
// =============================================================================

test.describe('Live Demo Play @game', () => {
  test('moves and fires the Atlas through the live controls', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const writes = watchApiWrites(page);
    await openDemo(page);
    const opening = await readDemoTurn(page);

    // Either initiative result hands the first move to the player: a win
    // offers Go first, an enemy win defers automatically.
    const start = await beginPlayerMovement(page);
    expect(start.sessionId).toBe(DEMO_INITIAL_STATE.id);
    const moving = await readDemoTurn(page);
    expect(moving).toMatchObject({
      turn: 1,
      phase: 'movement',
      rolls: 1,
      firstMover: 'player',
      moves: [],
    });
    expect(['player', 'opponent']).toContain(moving.initiativeWinner);
    await expectSharedDesktopBattle(page);
    await expect.poll(() => getSelectedUnitId(page)).toBe(PLAYER.id);

    // Plot a real walk on the board. Nothing is recorded until Lock In.
    const atlas = page.getByTestId('unit-token-' + PLAYER.id);
    await expect(atlas).toHaveAttribute(
      'data-token-source-position',
      opening.positions[PLAYER.id],
    );
    await plotGroundRoute(page, 'mouse');
    // A wide board shows the speeds in the panel for the whole move.
    await expect(page.getByTestId('compact-orders')).toHaveCount(0);
    const panel = battlePanel(page);
    await expect(panel).toHaveAttribute('data-battle-panel', 'orders');
    const walk = page.getByTestId('budget-option-walk');
    await walk.click();
    await expect(walk).toHaveAttribute('aria-pressed', 'true');
    // Escape does not put the speeds away, and keeps the choice.
    await page.keyboard.press('Escape');
    await expect(panel).toHaveAttribute('data-battle-panel', 'orders');
    await expect(walk).toHaveAttribute('aria-pressed', 'true');
    expect((await readDemoTurn(page)).eventCount).toBe(start.eventCount);

    await page.getByTestId('movement-lock-in-btn').click();
    await expect
      .poll(async () =>
        (await readDemoTurn(page)).moves.filter((m) => m.unitId === PLAYER.id),
      )
      .toEqual([expect.objectContaining({ movementType: 'walk' })]);
    const walked = await readDemoTurn(page);
    const to = walked.moves.find((m) => m.unitId === PLAYER.id)!.to;
    const destination = to.q + ',' + to.r;
    expect(destination).not.toBe(opening.positions[PLAYER.id]);
    expect(walked.positions[PLAYER.id]).toBe(destination);
    await expect(atlas).toHaveAttribute(
      'data-token-source-position',
      destination,
    );

    // The Hunchback answers on its own; then the player closes movement.
    await expect
      .poll(async () =>
        (await readDemoTurn(page)).moves.map((m) => m.unitId).sort(),
      )
      .toEqual([PLAYER.id, OPPONENT.id].sort());
    await completePhase(page, 'Lock Movement');
    await expect(page.getByTestId('phase-name')).toHaveText('Shooting');

    // Aim at the Hunchback with all that reaches it. Aiming records nothing.
    await expect(page.getByTestId('attack-intent-composer')).toBeVisible({
      timeout: 15_000,
    });
    await expect.poll(() => getSelectedUnitId(page)).toBe(PLAYER.id);
    const aiming = await readDemoTurn(page);
    expect(aiming.shotsLocked).not.toContain(PLAYER.id);
    const aim = await aimWheelAtFirstTarget(page);
    expect(aim.targetId).toBe(OPPONENT.id);
    expect(DEMO_WEAPONS[PLAYER.id].map((w) => w.id)).toContain(aim.id);
    expect((await readDemoTurn(page)).eventCount).toBe(aiming.eventCount);

    await aim.fire.click();
    await expect
      .poll(async () =>
        (await readDemoTurn(page)).shotsLocked.filter((id) => id === PLAYER.id),
      )
      .toHaveLength(1);
    await completePhase(page, 'Lock Shooting');
    await expect(page.getByTestId('phase-name')).toHaveText('Melee');

    // Exactly the ordered weapons resolved against the Hunchback.
    const shot = await readDemoTurn(page);
    expect(shot.turn).toBe(1);
    expect(shot.resolved.filter((r) => r.attackerId === PLAYER.id)).toEqual(
      aim.ids.map(() => expect.objectContaining({ targetId: OPPONENT.id })),
    );
    const reviewButton = page.getByRole('button', {
      name: /Review \d+ shots?/,
    });
    await reviewButton.click();
    const closeShots = page.getByRole('button', { name: 'Close Shots' });
    await expect(closeShots).toHaveAttribute('aria-expanded', 'true');
    await expect(closeShots).toHaveText('');
    await expect(
      page.getByRole('region', { name: 'Shooting Results', exact: true }),
    ).toContainText('1 of ' + shot.resolved.length);
    await page.keyboard.press('Escape');

    // A demo never creates a match or posts its outcome.
    expect(writes).toEqual([]);
  });
});

// =============================================================================
// Demo Replay
// =============================================================================

async function stepTo(
  replay: GameReplayPage,
  previous: IReplayCursorView,
  input: 'click' | 'tap',
  control: 'step-forward' | 'step-back' = 'step-forward',
): Promise<IReplayCursorView> {
  const button = replay.controls.control(control);
  await expect(button).toBeEnabled();
  if (input === 'tap') await button.tap();
  else await button.click();
  await expect
    .poll(async () => (await replay.read.cursorView()).cursor)
    .not.toBe(previous.cursor);
  return replay.read.cursorView();
}

async function openPhone(browser: Browser): Promise<Page> {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    viewport: PHONE,
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  });
  return context.newPage();
}

/** `target` is the shared Button's height: 32 px with a mouse, 44 px for touch. */
async function expectDemoSource(view: Page, total: number, target: 32 | 44) {
  const source = view.getByTestId('jsonl-loader-status');
  const caption = source.locator(':scope > div');
  await expect(caption).toContainText('Demo battle');
  await expect(caption).toContainText(/Turns \d+.\d+/);
  await expect(caption).not.toContainText(total + ' events');
  await expect(view.getByTestId('replay-current-event')).toContainText(
    '/ ' + total,
  );
  await expect(view.getByTestId('replay-event-count')).toHaveCount(0);
  await expect(view.getByTestId('replay-current-line')).toHaveCount(0);
  expect(
    await caption.evaluate((el) => el.scrollWidth <= el.clientWidth),
    'the recording name and turn range fit the details panel',
  ).toBe(true);
  const clear = source.getByRole('button', { name: 'Clear Demo Replay' });
  const bounds = await clear.boundingBox();
  expect(Math.min(bounds!.width, bounds!.height)).toBeGreaterThanOrEqual(
    target,
  );
}

test.describe('Demo Replay @game', () => {
  test('steps and rewinds the recorded demo on desktop and reaches the same events on a phone', async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize(DESKTOP);
    const writes = watchApiWrites(page);
    const matchReads: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/matches/'))
        matchReads.push(request.url());
    });

    // Reach the recording from the games list, with nothing seeded.
    await new GameListPage(page).navigate();
    await page
      .getByRole('link', { name: 'Watch Demo Replay', exact: true })
      .click();
    await expect(page).toHaveURL(/\/gameplay\/games\/demo\/replay$/, {
      timeout: 30_000,
    });
    const replay = new GameReplayPage(page);
    await replay.waitForReplayLoaded();
    await expect(page.getByTestId('replay-loaded-source')).toHaveText(
      'Demo battle',
      { timeout: 30_000 },
    );
    // The source already appears in the header above the open details.
    await expect(
      page.getByText('Demo battle', { exact: true }).filter({ visible: true }),
    ).toHaveCount(1);
    const total = await replay.read.getEventTotal();
    expect(total).toBeGreaterThan(20);
    const desktopDetails = page.getByTestId('replay-details-toggle');
    await expect(desktopDetails).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('replay-current-event')).toHaveCount(0);
    await expect(page.getByTestId('replay-current-line')).toBeVisible();
    await desktopDetails.click();
    await expect(desktopDetails).toHaveAttribute('aria-expanded', 'true');
    const opening = page
      .getByTestId('replay-current-event')
      .getByText('Forces deployed');
    await expect(opening).toBeVisible();
    expect((await opening.boundingBox())!.width).toBeGreaterThan(1);
    const { controls, read } = replay;
    await expect(controls.control('step-back')).toBeDisabled();
    await expect(controls.control('step-forward')).toBeEnabled();

    // Walk forward until the first resolved shot is on screen, recording what the
    // viewer sees at each event.
    const views = [await read.cursorView()];
    expect(views[0].stage).toBe('Deployment');
    const kinds = [await read.currentEventType()];
    let firstMove = -1;
    let firstShot = -1;
    while (firstShot < 0) {
      expect(views.length, 'a resolved attack before the end').toBeLessThan(
        total,
      );
      views.push(await stepTo(replay, views.at(-1)!, 'click'));
      const kind = await read.currentEventType();
      kinds.push(kind);
      if (firstMove < 0 && kind === 'movement_declared')
        firstMove = views.length - 1;
      if (kind === 'attack_resolved') firstShot = views.length - 1;
    }
    expect(kinds[0]).toBe('game_created');
    expect(views[1].stage).toBe('Turn 1 · Initiative');
    expect(firstMove).toBeGreaterThan(0);
    expect(firstShot).toBeGreaterThan(firstMove);
    const shotDetails = (view: Page) =>
      view.getByRole('region', { name: 'Current Event' });
    const summary = shotDetails(page);
    await expect(summary).toContainText(
      /Hunchback HBK-4G.*Small Laser hit Atlas AS7-D/,
    );
    await expect(summary).toContainText('rolled 7, needed 6+');
    await expect(summary).toContainText(' 3 damage to Left Arm');
    await expectDemoSource(page, total, 32);
    await expect(summary).not.toContainText(
      /attackerId|weaponId|targetId|unit-opponent-1/,
    );
    const desktopSummary = await summary.getByText(/rolled \d+/).innerText();
    await page.screenshot({
      path: test.info().outputPath('demo-replay-desktop.png'),
      animations: 'disabled',
    });

    // Both Mechs are placed before anyone moves, and the board first changes
    // on the first declared move.
    const placed = views.findIndex((v) => Object.keys(v.units).length === 2);
    expect(placed).toBeGreaterThanOrEqual(0);
    expect(placed).toBeLessThan(firstMove);
    expect(Object.keys(views[placed].units).sort()).toEqual(
      [PLAYER.id, OPPONENT.id].sort(),
    );
    for (let i = placed; i < firstMove; i++)
      expect(views[i].units).toEqual(views[placed].units);
    expect(views[firstMove].units).not.toEqual(views[firstMove - 1].units);

    // Rewinding restores the exact earlier view, by button and by keyboard.
    let view = views.at(-1)!;
    for (let i = views.length - 2; i >= firstMove - 1; i--) {
      view = await stepTo(replay, view, 'click', 'step-back');
      expect(view).toEqual(views[i]);
    }
    await page.getByRole('slider', { name: 'Timeline Scrubber' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => read.cursorView()).toEqual(views[firstMove]);
    await expect(read.currentEvent()).toContainText('Walked');
    await expect(read.currentEvent()).toContainText(`Event ${firstMove + 1}`);
    // The original sequence is already on the timeline.
    await expect(read.currentEvent()).not.toContainText(/#\d+$/);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => read.cursorView()).toEqual(views[firstMove - 1]);
    await controls.control('skip-back').click();
    await expect.poll(() => read.cursorView()).toEqual(views[0]);
    await expect(controls.control('step-back')).toBeDisabled();

    // The recording plays to a finished battle and returns from the end.
    await controls.control('skip-forward').click();
    await expect(controls.control('step-forward')).toBeDisabled();
    await expect(read.currentEvent()).toContainText('Game ended');
    const end = await read.cursorView();
    expect(end.cursor).not.toBe(views[0].cursor);
    await stepTo(replay, end, 'click', 'step-back');
    await expect(controls.control('step-forward')).toBeEnabled();
    await controls.control('skip-back').click();
    await expect.poll(() => read.cursorView()).toEqual(views[0]);

    await page.getByRole('button', { name: 'Close Replay Details' }).click();
    await expect(desktopDetails).toBeFocused();
    await expect(desktopDetails).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('replay-current-line')).toBeVisible();
    // Play advances the cursor on its own and Pause holds it.
    await controls.control('play-pause').click();
    await expect
      .poll(async () => (await read.cursorView()).cursor, { timeout: 10_000 })
      .not.toBe(views[0].cursor);
    await controls.control('play-pause').click();
    const paused = await read.cursorView();
    await page.waitForTimeout(1500);
    expect(await read.cursorView()).toEqual(paused);

    expect(matchReads).toEqual([]);
    expect(writes).toEqual([]);

    // A phone reaches the same events, one tap at a time.
    const phone = await openPhone(browser);
    try {
      const phoneWrites = watchApiWrites(phone);
      const phoneReplay = new GameReplayPage(phone);
      await phoneReplay.navigate('demo');
      await phoneReplay.waitForReplayLoaded();
      await expect
        .poll(() => phoneReplay.read.getEventTotal(), { timeout: 30_000 })
        .toBe(total);
      await expect.poll(() => phoneReplay.read.cursorView()).toEqual(views[0]);
      let shown = views[0];
      for (let i = 1; i <= firstShot; i++) {
        shown = await stepTo(phoneReplay, shown, 'tap');
        expect(shown, 'phone view at event ' + i).toEqual(views[i]);
      }
      for (const id of ['step-back', 'play-pause', 'step-forward'] as const)
        await expect(phoneReplay.controls.control(id)).toBeInViewport({
          ratio: 1,
        });
      expect(
        await phone.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(1);

      await phone.screenshot({
        path: test.info().outputPath('demo-replay-phone.png'),
        animations: 'disabled',
      });
      // The phone's details drawer names the same resolved attack.
      const details = phone.getByTestId('replay-details-toggle');
      await details.tap();
      await expect(details).toHaveAttribute('aria-expanded', 'true');
      await expect(phoneReplay.read.currentEvent()).toHaveAttribute(
        'data-event-type',
        'attack_resolved',
      );
      await expect(shotDetails(phone)).toContainText(desktopSummary);
      await expectDemoSource(phone, total, 44);
      await phone.screenshot({
        path: test.info().outputPath('demo-replay-shot-phone.png'),
        animations: 'disabled',
      });
      await phone
        .getByRole('button', { name: 'Close Replay Details', exact: true })
        .tap();
      await expect(details).toHaveAttribute('aria-expanded', 'false');

      // And rewinds to the first move exactly as the desktop did.
      for (let i = firstShot - 1; i >= firstMove; i--) {
        shown = await stepTo(phoneReplay, shown, 'tap', 'step-back');
        expect(shown, 'phone view at event ' + i).toEqual(views[i]);
      }
      expect(phoneWrites).toEqual([]);
    } finally {
      await phone.context().close();
    }
  });
});

// =============================================================================
// Error Handling Tests
// =============================================================================

test.describe('Game Error Handling @game', () => {
  let sessionPage: GameSessionPage;

  test.beforeEach(async ({ page }) => {
    sessionPage = new GameSessionPage(page);
  });

  test('non-existent game shows error state', async ({ page }) => {
    await sessionPage.navigate('nonexistent-game-id');
    await expect(page.getByTestId('game-error')).toBeVisible({
      timeout: 15000,
    });
    expect(await sessionPage.status.hasError()).toBe(true);
    await expect(page.getByTestId('game-session')).toHaveCount(0);
  });

  test('error state shows retry button', async ({ page }) => {
    await sessionPage.navigate('nonexistent-game-id');
    await expect(page.getByTestId('game-retry-btn')).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByTestId('game-retry-btn')).toBeEnabled();
  });
});
