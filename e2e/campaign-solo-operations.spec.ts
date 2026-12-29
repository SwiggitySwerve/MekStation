import { test, expect, type Page } from '@playwright/test';

import { convertedCompany } from './helpers/convertedSoloCompany';
import { assertPreviewAccessibility } from './helpers/multiplayerPreviewAccessibility';
import {
  battleMenu,
  closeBattlePanel,
  expectQuestionInset,
  mapTools,
  openBattleDetails,
} from './helpers/sharedBattle';
import {
  button,
  command,
  createCompany,
  finish,
  launch,
  openCompany,
  playManually,
  stage,
  summary,
  changedRules,
  checkOpening,
  resetRules,
  after,
  reviewReplay,
  checkNarrowReview,
  type IDesk,
} from './helpers/soloCampaign';
import {
  settleOnce,
  checkSettledDesk,
  designs,
  recordedCondition,
} from './helpers/soloCampaignSettlement';
import { seatOf, seatReserve } from './helpers/soloCustomJourney';

// The lost-reply check must intercept the Apply request. WebKit can send
// requests from a controlled page past Playwright's route handler.
test.use({ trace: 'off', video: 'off', serviceWorkers: 'block' });
test.describe('Solo campaign operations @campaign', () => {
  test.setTimeout(240_000);
  test('create, deploy, close, recover and review a real battle', async ({
    page,
  }) => {
    const desk = await createCompany(page);
    await assertPreviewAccessibility(page);
    await journey(page, desk);
  });
  test('rehearse a converted campaign on an isolated copy', async ({
    page,
    context,
  }) => {
    const { campaignId, unchanged } = await convertedCompany(context);
    const desk = await openCompany(page, campaignId);
    expect(desk.head.kind).toBe('snapshot');
    expect(desk.pilots[0]).toMatchObject({
      pilotName: 'Ilse Varga',
      wounds: 1,
    });
    expect(desk.units[0].condition).toBeDefined();
    expect(desk.units[1].condition).toBeUndefined();
    await assertPreviewAccessibility(page);
    await journey(page, desk);
    unchanged();
  });
  test('review changes in two tabs, refuse a stale launch and withdraw the reviewed selection', async ({
    page,
    context,
  }) => {
    // Windows of one browser tell each other about a save. This one hears
    // nothing, as on another device, so the server has to refuse it.
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'BroadcastChannel');
    });
    const initial = await createCompany(page);
    const reviewed = await stage(page, initial, initial.units[0].unit.unitId);
    const editor = await context.newPage();
    expect(await openCompany(editor, initial.campaignId)).toEqual(reviewed);
    await button(editor, 'Edit Battle Rules').click();
    await editor.getByRole('button', { name: /^Reset Ranged penalty/ }).click();
    const inherited = editor.getByRole('radio', {
      name: '+1 (default)',
      exact: true,
    });
    await expect(inherited).toBeChecked();
    await expect(inherited).toBeFocused();
    // The default is last. Move to the preceding choice without relying
    // on a browser wrapping from the end of a native radio group.
    await inherited.press('ArrowUp');
    await expect(
      editor.getByRole('radio', { name: '0', exact: true }),
    ).toBeChecked();
    await button(editor, 'Reset All Choices').click();
    await button(editor, 'Keep Changes').click();
    await expect(button(editor, 'Reset All Choices')).toBeFocused();
    await button(editor, 'Cancel Rule Changes').click();
    const updated = await resetRules(editor);
    expect(updated.operation?.kind).toBe('review');
    const refreshed = await after(page, 'Desk', async () => {
      const response = await command(page, 'Launch', 'Launch Battle', 409);
      expect(response.code).toBe('STALE_REVIEW');
    });
    expect(refreshed.desk).toEqual(updated);
    await expect(summary(page, 'Rules for This Battle')).toContainText(
      'Using defaults',
    );
    await expect(page.getByTestId('solo-battle-board')).toHaveCount(0);
    const { desk } = await command(page, 'Cancel', 'Cancel Deployment');
    expect(desk.operation).toBeNull();
    expect(desk.missions).toEqual(initial.missions);
    expect(desk.pilots).toEqual(initial.pilots);
    expect(desk.units).toEqual(initial.units);
    expect(desk.balance).toBe(initial.balance);
    expect(desk.receipts).toEqual([]);
    await editor.close();
    expect(await openCompany(page, initial.campaignId)).toEqual(desk);
  });

  test('campaign decisions and recovery stay on the live board', async ({
    page,
  }) => {
    const desk = await createCompany(page);
    await stage(page, desk, desk.units[0].unit.unitId);
    const opening = await launch(page);
    const picture = (name: string, width: number) =>
      page.screenshot({
        path: test.info().outputPath(`solo-${name}-${width}.png`),
        animations: 'disabled',
      });
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
      [320, 568],
      [568, 320],
    ]) {
      await page.setViewportSize({ width, height });
      await openBattleDetails(page, 'Campaign');
      const row = page.getByRole('group', { name: 'Campaign actions' });
      const actions = row.getByRole('button');
      await expect(actions).toHaveCount(3);
      for (const action of await actions.all()) {
        await expect(action).toHaveText('');
        await expect(action).toBeInViewport({ ratio: 1 });
        const box = await action.boundingBox();
        expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
      }
      await picture('actions', width);
      const rules = summary(page, 'Rules Frozen for This Battle');
      await expect(rules.getByRole('heading')).toHaveText('Rules');
      await expect(rules).toContainText('2 changed');
      const toggle = rules.getByRole('button', { name: 'Show All Rules' });
      await toggle.scrollIntoViewIfNeeded();
      await expect(rules).toBeInViewport({ ratio: 1 });
      const lines = await rules
        .getByRole('heading')
        .evaluate(
          (el) =>
            el.getBoundingClientRect().height /
            parseFloat(getComputedStyle(el).lineHeight),
        );
      expect(lines).toBeLessThanOrEqual(1.01);
      expect(
        await rules.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await expect(toggle).toBeInViewport({ ratio: 1 });
      await picture('rules', width);
      for (const [name, kind, confirm] of [
        ['Finish with AI', 'simulate', 'Confirm Finish with AI'],
        ['Concede Battle', 'concede', 'Confirm Concede'],
      ]) {
        const opener = button(page, name);
        await opener.click();
        const question = page.getByRole('group', { name: name + '?' });
        await expect(question).toBeInViewport({ ratio: 1 });
        await expectQuestionInset(question);
        await expect(button(page, 'Cancel')).toBeFocused();
        await expect(button(page, confirm)).toBeInViewport({ ratio: 1 });
        await expect(button(page, 'Return to Campaign')).toBeHidden();
        const answer = button(page, confirm);
        const red = await answer.evaluate((el) => {
          // Read the computed colour, since a token may use percentages in Lab.
          const sample = document.createElement('span');
          sample.style.color = 'var(--color-red-600)';
          el.append(sample);
          const color = getComputedStyle(sample).color;
          sample.remove();
          return color;
        });
        await expect(answer).toHaveCSS('background-color', red);
        await expect(answer.locator('svg')).toHaveCSS(
          'color',
          'rgb(255, 255, 255)',
        );
        await picture(kind, width);
        await button(page, 'Cancel').click();
        await expect(opener).toBeFocused();
      }
      await closeBattlePanel(page);
    }

    // Lose the request before it reaches the server, then read the saved
    // opening. Reload must never resubmit the simulation.
    await page.setViewportSize({ width: 390, height: 844 });
    await openBattleDetails(page, 'Campaign');
    await button(page, 'Finish with AI').click();
    await page.route(
      '**/api/campaigns/*/solo',
      async (route) => {
        expect(route.request().postDataJSON().kind).toBe('Simulate');
        await route.abort('connectionreset');
      },
      { times: 1 },
    );
    await button(page, 'Confirm Finish with AI').click();
    const feed = page.getByRole('list', { name: 'Battle messages' });
    await expect(feed.getByRole('alert')).toContainText(
      'No reply from the campaign server',
    );
    await expect(page.getByTestId('hex-grid')).toBeVisible();
    await closeBattlePanel(page);
    for (const [width, height] of [
      [390, 844],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(button(page, 'Reload Saved State')).toBeInViewport({
        ratio: 1,
      });
      await picture('reload', width);
    }
    const restored = await command(page, 'Battle', 'Reload Saved State');
    expect(restored.battle).toEqual(opening);
    await expect(page.getByTestId('hex-grid')).toBeVisible();
    await expect(button(page, 'Reload Saved State')).toHaveCount(0);
  });
});

async function checkSoloHistory(page: Page, layout: 'desktop' | 'phone') {
  const board = page.getByTestId('solo-battle-board');
  await battleMenu(page).click();
  const trigger = board.getByTestId('event-log-toggle');
  const drawer = page.getByRole('dialog', { name: 'Event Log' });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.press('Enter');
  const search = drawer.getByRole('searchbox');
  if (layout === 'phone') {
    await expect(search).toHaveCount(0);
    await drawer.getByTestId('event-log-search-open').press('Enter');
  }
  await expect(search).toBeFocused();
  await search.fill('Forces deployed');
  await expect(drawer.getByTestId('event-log-search-count')).toHaveText(
    '1 of 1',
  );
  // The found word is drawn as the icon of its row.
  await expect(drawer.locator('mark')).toHaveText('Forces deployed');
  await expect(
    drawer.getByTitle('Forces deployed', { exact: true }),
  ).toBeInViewport();
  await page.screenshot({
    path: test.info().outputPath('solo-history-' + layout + '.png'),
    animations: 'disabled',
  });
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await search.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(battleMenu(page)).toBeFocused();
}

async function checkFrozenRules(page: Page, expected: string) {
  await openBattleDetails(page, 'Campaign');
  const frozen = summary(page, 'Rules Frozen for This Battle');
  const toggle = frozen.getByRole('button', { name: 'Show All Rules' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(frozen).toContainText(expected);
  await expect(button(page, 'Return to Campaign')).toBeEnabled();
  await expect(button(page, 'Finish with AI')).toBeEnabled();
  await closeBattlePanel(page);
  await expect(battleMenu(page)).toBeFocused();
}

async function journey(page: Page, desk: IDesk) {
  expect(desk.rules.recorded.values).toMatchObject(changedRules);
  const unitId = desk.units[0].unit.unitId;
  const original = designs(desk);
  await stage(page, desk, unitId);
  await assertPreviewAccessibility(page);
  const start = await launch(page);
  await assertPreviewAccessibility(page);
  await checkDesktopBoardFits(page);
  if (desk.head.kind === 'head') {
    const originalSize = page.viewportSize()!;
    // The flat map draws both counters at desktop and phone width. Exercise
    // the wide picker, then return via the narrow toolbar.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await mapTools(page, 'View');
    await page.getByTestId('projection-toggle').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('map-projection-layer')).toHaveAttribute(
      'data-projection-mode',
      'topDown',
    );
    await mapTools(page, 'Terrain');
    const cover = page.getByRole('button', { name: 'Cover', exact: true });
    await cover.focus();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      if (width === 390) {
        await expect(page.getByTestId('compact-battle')).toBeVisible();
        // The same trigger and focused tool survive the breakpoint.
        await expect(cover).toBeFocused();
        await expect(cover).toBeInViewport({ ratio: 1 });
        await closeBattlePanel(page);
        await checkSoloHistory(page, 'phone');
      }
      await expect(page.getByTestId('mech-sprite')).toHaveCount(2);
      await page.getByTestId('hex-map-container').screenshot({
        path: test.info().outputPath('solo-board-' + width + '.png'),
        animations: 'disabled',
      });
    }
    await mapTools(page, 'View');
    await page.getByTestId('projection-tabletop').click();
    await closeBattlePanel(page);
    await page.setViewportSize(originalSize);
    await expect(page.getByTestId('tabletop-mech')).toHaveCount(2);
  }
  checkOpening(desk, unitId, start);
  expect(start.session.config.houseRules.values).toMatchObject(changedRules);
  await checkFrozenRules(page, 'Stack');
  const mid = await playManually(page, start);
  const context = page.context();
  await page.close();
  const reopened = await context.newPage();
  const playing = await openCompany(reopened, desk.campaignId);
  expect(playing.operation).toMatchObject({
    kind: 'playing',
    matchId: mid.session.id,
  });
  await expect(summary(reopened, 'Campaign battle rules')).toContainText(
    'The current battle keeps its original rules',
  );
  const reset = await resetRules(reopened);
  expect(reset.operation).toEqual(playing.operation);
  const resumed = await command(reopened, 'Battle', 'Resume Battle');
  expect(resumed.battle).toEqual(mid);
  await checkFrozenRules(reopened, 'Stack');
  const final = await finish(reopened);
  await checkNarrowReview(reopened);
  await assertPreviewAccessibility(reopened);
  const checkFinal = await recordedCondition(reopened, final);
  expect(final.session.id).toBe(start.session.id);
  await expect(reopened.getByTestId('solo-review-turns')).toHaveText(
    String(final.session.currentState.turn),
  );
  await expect(button(reopened, 'Apply Battle Result')).toBeEnabled();
  const receipt = await settleOnce(reopened, desk, final);
  const returned = await command(reopened, 'Desk', 'Return to Campaign');
  await reopened.close();
  const next = await context.newPage();
  const settled = await openCompany(next, desk.campaignId);
  expect(settled).toEqual(returned.desk);
  expect(settled.rules).toEqual(reset.rules);
  checkFinal(settled, receipt);
  expect(designs(settled)).toBe(original);
  await checkSettledDesk(next, desk, settled, receipt);
  await assertPreviewAccessibility(next);
  let updated = settled;
  if (updated.head.kind === 'head') {
    await button(next, 'Edit Battle Rules').click();
    await expect(
      next.getByRole('combobox', { name: 'Saved Presets' }),
    ).toHaveValue('Valley rules');
    await button(next, 'Apply Preset').click();
    await expect(
      next.getByRole('list', { name: 'Differences' }).getByRole('listitem'),
    ).toHaveCount(2);
    await button(next, 'Apply to Draft').click();
    await expect(
      next.getByRole('radio', { name: 'Stack', exact: true }),
    ).toBeChecked();
    await button(next, 'Delete Preset').click();
    await button(next, 'Delete').click();
    await expect(next.getByText('No saved presets yet.')).toBeVisible();
    await button(next, 'Cancel Rule Changes').click();
    await expect(summary(next, 'Saved Rules for Future Battles')).toContainText(
      'Using defaults',
    );
    // A destroyed Atlas stays in the roster but cannot take a new pilot.
    const deployed = seatOf(settled, unitId);
    let assignmentId = unitId;
    if (deployed.readiness === 'Destroyed') {
      expect(deployed.status).toBe('blocked');
      const units = summary(next, 'Pilot Assignment').getByRole('combobox', {
        name: 'Unit',
        exact: true,
      });
      await expect(units.locator(`option[value="${unitId}"]`)).toHaveCount(0);
      assignmentId = desk.units[1].unit.unitId;
    }
    updated = await seatReserve(next, assignmentId, desk.pilots[2].pilotId);
  }
  const recordedMission = summary(next, 'Mission History')
    .getByRole('listitem')
    .filter({ has: next.getByRole('button', { name: /Replay / }) })
    .first();
  await expect(recordedMission).toContainText(
    'Ended on turn ' + final.session.currentState.turn,
  );
  const replay = await after(next, 'Battle', () =>
    recordedMission.getByRole('button', { name: /Replay / }).click(),
  );
  expect(replay.battle).toEqual({ ...final, receipt });
  await reviewReplay(next, replay.battle);
  await command(next, 'Desk', 'Return to Campaign');
  // The dice decide whether the first unit comes home fit for another mission.
  const ready = updated.units.find(({ status }) => status !== 'blocked')!;
  await stage(next, updated, ready.unit.unitId);
  const second = await launch(next);
  expect(second.session.id).not.toBe(start.session.id);
  checkOpening(updated, ready.unit.unitId, second);
  expect(second.session.config.houseRules.values).toMatchObject({
    rangedPenaltyPerWound: 1,
    hullDownCover: 'replace',
  });
  await checkFrozenRules(next, 'Using defaults');
  const checkSecond = await recordedCondition(next, await finish(next));
  const applied = await command(next, 'Apply', 'Apply Battle Result');
  const saved = await command(next, 'Desk', 'Return to Campaign');
  checkSecond(saved.desk, applied.receipt);
  await checkSettledDesk(next, updated, saved.desk, applied.receipt);
  expect(designs(saved.desk)).toBe(original);
  await next.close();
}

/**
 * Launch from a scrolled desk. Enter the same full-height board as a
 * skirmish, with every deployed unit inside the screen. The campaign
 * rules and exit stay available through the battle menu.
 */
async function checkDesktopBoardFits(page: Page) {
  const originalSize = page.viewportSize()!;
  await page.setViewportSize({ width: 1920, height: 1080 });
  const inView = (box: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) =>
    box.x >= 0 &&
    box.y >= 0 &&
    box.x + box.width <= 1920 &&
    box.y + box.height <= 1080;
  await expect(page.getByTestId('desktop-battle')).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() => page.getByRole('main').evaluate((node) => node.scrollTop))
    .toBe(0);
  const map = page.getByTestId('hex-map-container');
  await expect(map).toBeVisible();
  await expect
    .poll(async () => {
      const box = await map.boundingBox();
      return box && inView(box) ? 'fits' : JSON.stringify(box);
    })
    .toBe('fits');
  await expect(map.getByTestId('map-projection-layer')).toHaveAttribute(
    'data-projection-mode',
    'tabletop',
  );
  await expect
    .poll(() => map.boundingBox())
    .toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
  await checkSoloHistory(page, 'desktop');
  const tools = await mapTools(page, 'Targeting');
  const arcs = tools.getByRole('button', { name: 'Firing arcs', exact: true });
  await expect(arcs).toHaveAttribute('aria-pressed', 'true');
  await arcs.click();
  await expect(arcs).toHaveAttribute('aria-pressed', 'false');
  await expect(map.getByTestId('firing-arc-overlay')).toHaveCount(0);
  await map.screenshot({
    path: test.info().outputPath('solo-wide-map.png'),
    animations: 'disabled',
  });
  await arcs.click();
  await expect(arcs).toHaveAttribute('aria-pressed', 'true');
  // Initiative has no acting unit. Check the actual arcs during movement.
  await closeBattlePanel(page);
  await expect(page.getByTestId('compact-targeting')).toBeFocused();
  await page.getByTestId('reset-view-btn').click({ trial: true });
  const labels = map.getByTestId('tabletop-label');
  // Both campaigns select the stock Locust as their opponent. It goes by its
  // design, which also chooses the miniature, and never by its pilot.
  await expect(
    labels.filter({ has: page.getByTestId('tabletop-label-side-opposing') }),
  ).toHaveAttribute('aria-label', /^Locust LCT-1V, opposing, facing /);
  await expect(
    map
      .locator('[data-testid="tabletop-mech"][data-profile="strider"]')
      .first(),
  ).toBeVisible();
  for (const pieces of [
    map.getByTestId('tabletop-mech-model'),
    labels,
    map.getByTestId('tabletop-heading-arrow'),
  ]) {
    await expect(pieces).toHaveCount(2);
    for (const piece of await pieces.all()) {
      await expect(piece).toBeInViewport({ ratio: 1 });
      const box = await piece.boundingBox();
      expect(box && inView(box), JSON.stringify(box)).toBe(true);
    }
  }
  await expect(
    page.getByRole('heading', { name: /Round \d+/, level: 1 }),
  ).toBeAttached();
  await expect(page.getByTestId('battle-rules-summary')).toHaveCount(0);
  await page.setViewportSize(originalSize);
}
