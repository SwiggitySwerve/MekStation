/**
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-presets/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { test, expect, type Page } from '@playwright/test';

import { convertedCompany } from './helpers/convertedSoloCompany';
import { assertPreviewAccessibility } from './helpers/multiplayerPreviewAccessibility';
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
    const initial = await createCompany(page);
    const reviewed = await stage(page, initial, initial.units[0].unit.unitId);
    const editor = await context.newPage();
    expect(await openCompany(editor, initial.campaignId)).toEqual(reviewed);
    await button(editor, 'Edit battle rules').click();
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
    await button(editor, 'Reset all choices').click();
    await button(editor, 'Keep changes').click();
    await expect(button(editor, 'Reset all choices')).toBeFocused();
    await button(editor, 'Cancel rule changes').click();
    const updated = await resetRules(editor);
    expect(updated.operation?.kind).toBe('review');
    const refreshed = await after(page, 'Desk', async () => {
      const response = await command(page, 'Launch', 'Launch battle', 409);
      expect(response.code).toBe('STALE_REVIEW');
    });
    expect(refreshed.desk).toEqual(updated);
    await expect(summary(page, 'Rules for this battle')).toContainText(
      'Using defaults',
    );
    await expect(page.getByTestId('solo-battle-board')).toHaveCount(0);
    const { desk } = await command(page, 'Cancel', 'Cancel deployment');
    expect(desk.operation).toBeNull();
    expect(desk.missions).toEqual(initial.missions);
    expect(desk.pilots).toEqual(initial.pilots);
    expect(desk.units).toEqual(initial.units);
    expect(desk.balance).toBe(initial.balance);
    expect(desk.receipts).toEqual([]);
    await editor.close();
    expect(await openCompany(page, initial.campaignId)).toEqual(desk);
  });
});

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
    // The armor-ring and glyph clearance contract belongs to top-down
    // counters. Exercise it through the view picker, then play on Tabletop.
    await page.getByTestId('projection-toggle').click();
    await expect(page.getByTestId('map-projection-layer')).toHaveAttribute(
      'data-projection-mode',
      'topDown',
    );
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      const rings = page.getByTestId('armor-pip-ring');
      await expect(rings).toHaveCount(2);
      await page.getByTestId('hex-map-container').screenshot({
        path: test.info().outputPath('solo-board-' + width + '.png'),
        animations: 'disabled',
      });
      // Measure the actual rendered glyphs, including their outlines. The
      // SVG geometry tests use estimates because JSDOM cannot measure text.
      const clearance = await rings.evaluateAll((nodes) =>
        nodes.map((ring) => {
          const label =
            ring.parentElement?.querySelector<SVGTextElement>(':scope > text');
          if (!label?.textContent) throw new Error('Missing unit designation');
          const box = label.getBoundingClientRect();
          const outline = (node: SVGGraphicsElement) =>
            (parseFloat(getComputedStyle(node).strokeWidth) *
              (node.getScreenCTM()?.a ?? 1)) /
            2;
          const dots = [
            ...ring.querySelectorAll<SVGCircleElement>('[data-pip-location]'),
          ];
          return Math.min(
            ...dots.map((dot) => {
              const rect = dot.getBoundingClientRect();
              const x = (rect.left + rect.right) / 2,
                y = (rect.top + rect.bottom) / 2;
              return (
                Math.hypot(
                  Math.max(box.left - x, 0, x - box.right),
                  Math.max(box.top - y, 0, y - box.bottom),
                ) -
                rect.width / 2 -
                outline(dot) -
                outline(label)
              );
            }),
          );
        }),
      );
      for (const gap of clearance) {
        expect(Number.isFinite(gap)).toBe(true);
        expect(gap).toBeGreaterThan(0);
      }
    }
    await page.setViewportSize(originalSize);
    await page.getByTestId('projection-tabletop').click();
    await expect(page.getByTestId('tabletop-mech')).toHaveCount(2);
  }
  checkOpening(desk, unitId, start);
  expect(start.session.config.houseRules.values).toMatchObject(changedRules);
  await expect(summary(page, 'Rules frozen for this battle')).toContainText(
    'Stack',
  );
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
  const resumed = await command(reopened, 'Battle', 'Resume battle');
  expect(resumed.battle).toEqual(mid);
  await expect(summary(reopened, 'Rules frozen for this battle')).toContainText(
    'Stack',
  );
  const final = await finish(reopened);
  await checkNarrowReview(reopened);
  await assertPreviewAccessibility(reopened);
  const checkFinal = await recordedCondition(reopened, final);
  expect(final.session.id).toBe(start.session.id);
  await expect(reopened.getByTestId('solo-review-turns')).toHaveText(
    String(final.session.currentState.turn),
  );
  await expect(button(reopened, 'Apply battle result')).toBeEnabled();
  const receipt = await settleOnce(reopened, desk, final);
  const returned = await command(reopened, 'Desk', 'Return to campaign');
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
    await button(next, 'Edit battle rules').click();
    await expect(
      next.getByRole('combobox', { name: 'Saved presets' }),
    ).toHaveValue('Valley rules');
    await button(next, 'Apply preset').click();
    await expect(
      next.getByRole('list', { name: 'Differences' }).getByRole('listitem'),
    ).toHaveCount(2);
    await button(next, 'Apply to draft').click();
    await expect(
      next.getByRole('radio', { name: 'Stack', exact: true }),
    ).toBeChecked();
    await button(next, 'Delete preset').click();
    await button(next, 'Delete').click();
    await expect(next.getByText('No saved presets yet.')).toBeVisible();
    await button(next, 'Cancel rule changes').click();
    await expect(summary(next, 'Saved rules for future battles')).toContainText(
      'Using defaults',
    );
    const assignment = summary(next, 'Pilot Assignment');
    await assignment
      .getByRole('combobox', { name: 'Unit', exact: true })
      .selectOption(unitId);
    await assignment
      .getByRole('combobox', { name: 'Reserve Pilot' })
      .selectOption(desk.pilots[2].pilotId);
    updated = (await command(next, 'AssignPilot', 'Assign Pilot')).desk;
    expect(updated.units[0].unit.pilotId).toBe(desk.pilots[2].pilotId);
  }
  const recordedMission = summary(next, 'Mission history')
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
  await command(next, 'Desk', 'Return to campaign');
  await stage(next, updated, unitId);
  const second = await launch(next);
  expect(second.session.id).not.toBe(start.session.id);
  checkOpening(updated, unitId, second);
  expect(second.session.config.houseRules.values).toMatchObject({
    rangedPenaltyPerWound: 1,
    hullDownCover: 'replace',
  });
  await expect(summary(next, 'Rules frozen for this battle')).toContainText(
    'Using defaults',
  );
  const checkSecond = await recordedCondition(next, await finish(next));
  const applied = await command(next, 'Apply', 'Apply battle result');
  const saved = await command(next, 'Desk', 'Return to campaign');
  checkSecond(saved.desk, applied.receipt);
  await checkSettledDesk(next, updated, saved.desk, applied.receipt);
  expect(designs(saved.desk)).toBe(original);
  await next.close();
}

/**
 * On a 1920x1080 desktop, as the battle opens and before any scrolling, the
 * scroller that holds the board (Layout's <main>) is at its top and the
 * page title, the whole map and every deployed unit are on screen. The
 * launch came from a scrolled desk, so this proves the arrival alignment;
 * the test never scrolls. The frozen rules follow the board.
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
  const scroller = await page
    .getByTestId('solo-battle-board')
    .evaluate((board) => {
      for (let node = board.parentElement; node; node = node.parentElement) {
        const { overflowY } = getComputedStyle(node);
        if (overflowY === 'auto' || overflowY === 'scroll')
          return { tag: node.tagName, top: node.scrollTop };
      }
      return { tag: 'page', top: document.scrollingElement?.scrollTop ?? -1 };
    });
  expect(scroller).toEqual({ tag: 'MAIN', top: 0 });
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
  const labels = map.getByTestId('tabletop-label');
  // Both campaigns select the stock Locust as their opponent. Its pilot
  // remains in the full name while its design chooses the miniature.
  await expect(
    labels.filter({ has: page.getByTestId('tabletop-label-side-opposing') }),
  ).toHaveAttribute('aria-label', /^Locust LCT-1V \(.+\), opposing, facing /);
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
  const heading = page.getByRole('heading', { name: 'Campaign battle' });
  await expect(heading).toBeInViewport({ ratio: 1 });
  const headingBox = await heading.boundingBox();
  expect(headingBox && inView(headingBox), JSON.stringify(headingBox)).toBe(
    true,
  );
  const order = await page
    .getByTestId('solo-battle-board')
    .evaluate((board) => {
      const rules = document.querySelector(
        '[data-testid="battle-rules-summary"]',
      );
      return rules
        ? Boolean(
            board.compareDocumentPosition(rules) &
            Node.DOCUMENT_POSITION_FOLLOWING,
          )
        : 'missing';
    });
  expect(order).toBe(true);
  await page.setViewportSize(originalSize);
}
