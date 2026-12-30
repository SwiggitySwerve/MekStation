import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { existsSync } from 'node:fs';

import { watchApiWrites as observeApiWrites } from './fixtures/game';
import { DUEL_MODELS, LANCE_MODELS } from './fixtures/guidedBattleModels';
import {
  expectContentFits,
  expectNoAxeViolations,
  expectTouchTargets,
} from './helpers/compactLayout';
import {
  logButton,
  optionsButton,
  closeTool,
  expectBoardFits,
  expectGuideClear,
  expectGuidedNamesClear,
  expectContactLabels,
  expectDamageFits,
  expectLandingPair,
  expectActionColumn,
  splitWords,
} from './helpers/guideLayout';
import { clearBoardPercent } from './helpers/mobileBattle';

test.use({ serviceWorkers: 'block' });
test.setTimeout(180_000);

async function checkFigures(board: Locator, ids: readonly string[]) {
  for (const id of ids) {
    if (
      existsSync('public/miniatures/' + id + '.board.glb') ||
      process.env.MEKSTATION_REQUIRE_MODELS === '1'
    ) {
      await expect(
        board.locator('[data-miniature-asset="' + id + '"] image'),
      ).toBeVisible();
    }
  }
}

async function freeze(page: Page, label: string, fraction: number) {
  const compact = await logButton(page).isVisible();
  if (compact) await logButton(page).click();
  await page.getByLabel('Jump to Effect').selectOption({ label });
  if (compact) await optionsButton(page).click();
  const slider = page.getByRole('slider', { name: 'Step Progress' });
  const maximum = Number(await slider.getAttribute('max'));
  await slider.fill(String(Math.round(fraction * maximum)));
  if (compact) await closeTool(page);
  await expect(
    page.getByRole('button', { name: 'Play', exact: true }),
  ).toBeVisible();
}

async function frame(page: Page, info: TestInfo, name: string) {
  await page.screenshot({
    path: info.outputPath(name + '.png'),
    animations: 'disabled',
  });
}

/**
 * Where `target` actually shows inside its scrolling list: the visible band
 * runs from the bottom of its group's sticky heading (or the list top) to the
 * list bottom, clipped to the viewport. Every size is read from the rendered
 * layout, and the hit tests prove nothing (a heading or bar) paints over it.
 */
async function shownInList(target: Locator) {
  return target.evaluate((node) => {
    let list = node.parentElement;
    while (list && !/auto|scroll/.test(getComputedStyle(list).overflowY))
      list = list.parentElement;
    if (!list) throw new Error('no scrolling list around target');
    const box = list.getBoundingClientRect();
    const heading = node.closest('[role="group"]')?.firstElementChild;
    const headingBottom =
      heading && heading !== node && !heading.contains(node)
        ? heading.getBoundingClientRect().bottom
        : box.top;
    const top = Math.max(box.top, headingBottom, 0);
    const bottom = Math.min(box.bottom, innerHeight);
    const rect = node.getBoundingClientRect();
    const hits = (y: number) => {
      const hit = document.elementFromPoint(rect.left + rect.width / 2, y);
      return !!hit && node.contains(hit);
    };
    const firstShown = Math.max(rect.top, top);
    return {
      bandTop: top,
      bandBottom: bottom,
      height: rect.height,
      fully:
        rect.top >= top - 0.5 &&
        rect.bottom <= bottom + 0.5 &&
        hits(rect.top + 1) &&
        hits(rect.bottom - 1),
      partly:
        firstShown + 1 < bottom && rect.bottom > top && hits(firstShown + 1),
    };
  });
}

function observeRequests(
  page: Page,
  matches: (pathname: string, method: string) => boolean,
) {
  const seen: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (matches(pathname, request.method()))
      seen.push(request.method() + ' ' + pathname);
  });
  return seen;
}

// A stock Atlas design and its permitted model in the miniature pack. The
// guided battle's units are not stock designs, so the guide has no reason to
// read or rewrite this choice.
const MINIATURE_CHOICES_KEY = 'mekstation.miniatures.v1';
const SAVED_MINIATURE_CHOICE = JSON.stringify({ 'atlas-as7-d': 'atlas-r3' });

async function openDemo(page: Page) {
  await page.goto('/gameplay/demo', {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
}

test.describe('Guided battle @game', () => {
  test('shows the raised grid, seeks through hits and never posts a live game', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const writes = observeApiWrites(page);
    const failures: string[] = [];
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('console', (message) => {
      if (
        message.type() === 'error' &&
        /hydrat|server rendered HTML/i.test(message.text())
      )
        failures.push(message.text().slice(0, 180));
    });
    await openDemo(page);
    const board = page.getByTestId('demo-board');
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page).toHaveTitle(/Guided Battle/);
    await expect(board.getByTestId('tabletop-mech')).toHaveCount(2);
    await checkFigures(board, DUEL_MODELS);
    await frame(page, info, 'opening');
    const progress = page.getByRole('slider', { name: 'Step Progress' });
    const seek = async (value: number) =>
      progress.fill(
        String(Math.round(Number(await progress.getAttribute('max')) * value)),
      );
    const play = page.getByRole('button', { name: 'Play', exact: true });
    const stepLabel = page.getByTestId('demo-step-progress');
    const hold = page.getByRole('button', { name: 'Pause at Step End' });
    await hold.click();
    await expect(hold).toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('Playback Speed').selectOption('2');
    await seek(0.97);
    await expect(stepLabel).toContainText(/^Step 1 of \d+/);
    await play.click();
    await expect(stepLabel).toContainText('Step complete');
    await expect(stepLabel).toContainText(/^Step 1 of \d+/);
    await expect(play).toBeVisible();
    await play.click();
    await expect(stepLabel).toContainText(/^Step 2 of \d+/);
    await seek(0.97);
    await play.click();
    await expect(stepLabel).toContainText('Step complete');
    await expect(stepLabel).toContainText(/^Step 2 of \d+/);
    await expect(play).toBeVisible();
    await hold.click();
    await expect(hold).toHaveAttribute('aria-pressed', 'false');
    await page.getByLabel('Playback Speed').selectOption('1');
    await freeze(page, 'Jump', 0.45);
    await expect(board.getByTestId('demo-moving-unit')).toBeVisible();
    await frame(page, info, 'jump');
    const phases = page.getByRole('navigation', { name: 'Turn Sequence' });
    await expect(board.getByTestId('movement-arrow')).toHaveCount(2);
    await seek(1);
    await expect(board.getByTestId('movement-arrow')).toHaveCount(2);
    await frame(page, info, 'move-plans');
    await page.getByRole('button', { name: 'Next Step' }).click();
    await seek(0.4);
    await expect(board.getByTestId('movement-arrow')).toHaveCount(2);
    await seek(0.65);
    await expect(board.getByTestId('movement-arrow')).toHaveCount(0);
    await phases.getByRole('button', { name: 'Go to Early Melee' }).click();
    await seek(0.57);
    await expect(board.getByTestId('demo-melee')).toBeVisible();
    await frame(page, info, 'early-melee');
    await phases.getByRole('button', { name: 'Go to Declare Shots' }).click();
    await seek(0.7);
    await expect(board.getByTestId('demo-target')).toBeVisible();
    await expect(board.locator('[data-demo-flight]')).toHaveCount(0);
    await frame(page, info, 'declare');
    await phases.getByRole('button', { name: 'Go to Melee' }).click();
    await seek(0.55);
    const kick = page.getByRole('region', { name: 'Current Action' });
    await expect(kick.getByRole('heading')).toHaveAccessibleName(
      /Lantern attacks Bramble/,
    );
    await expect(kick.getByText('Kick', { exact: true })).toBeVisible();
    await freeze(page, 'PPC · Center torso destroyed', 0.45);
    await phases.getByRole('button', { name: 'Go to Lock Shooting' }).click();
    await page.getByRole('tab', { name: 'Units' }).click();
    const roster = page.getByRole('tabpanel', { name: 'Units' });
    await seek(0.49);
    await expect(roster).not.toContainText('Destroyed');
    await seek(0.53);
    await expect(roster).toContainText('Destroyed');
    await frame(page, info, 'volley');
    // Settled volley: every reciprocal shot shows a hit or miss glyph, and the
    // Units breakdown offers one real replay button per shot whose outcome
    // words agree with those glyphs. Order is read, never assumed.
    const glyphs = board.locator('[data-volley-outcome]');
    await expect(glyphs.first()).toBeVisible();
    const outcomes = await glyphs.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-volley-outcome')),
    );
    expect(outcomes.length).toBeGreaterThanOrEqual(2);
    for (const outcome of outcomes) expect(outcome).toMatch(/^(hit|miss)$/);
    const breakdown = roster.getByTestId('demo-volley-breakdown');
    const shots = breakdown.getByRole('button');
    await expect(shots).toHaveCount(outcomes.length);
    const names: string[] = [];
    for (const shot of await shots.all()) {
      await shot.scrollIntoViewIfNeeded();
      await expect(shot).toBeVisible();
      await expect(shot).toBeEnabled();
      expect((await shownInList(shot)).fully).toBe(true);
      await shot.click({ trial: true });
      const name =
        (await shot.getAttribute('aria-label')) ?? (await shot.innerText());
      expect(name).toMatch(/\b(hits?|miss(es|ed)?)\b/i);
      names.push(name);
    }
    const said = (kind: RegExp) => names.filter((n) => kind.test(n)).length;
    expect(said(/\bhits?\b/i)).toBe(outcomes.filter((o) => o === 'hit').length);
    expect(said(/\bmiss(es|ed)?\b/i)).toBe(
      outcomes.filter((o) => o === 'miss').length,
    );
    await page.screenshot({
      path: info.outputPath('volley-breakdown.png'),
      animations: 'disabled',
      fullPage: true,
    });
    const lockLabel = await stepLabel.innerText();
    const chosen = shots.filter({ hasText: /\bmiss(es|ed)?\b/i }).first();
    const target = (await chosen.count()) ? chosen : shots.first();
    const chosenName =
      (await target.getAttribute('aria-label')) ?? (await target.innerText());
    await target.click();
    await expect(stepLabel).not.toHaveText(lockLabel);
    await expect(roster).toContainText(/Shot Review · \d+ of \d+/);
    await expect(play).toBeVisible({ timeout: 30000 });
    const current = page.getByRole('region', { name: 'Current Action' });
    const missed = /\bmiss(es|ed)?\b/i.test(chosenName);
    await expect(current).toContainText(missed ? /\bmiss/i : /\bhit/i);
    // The reviewed shot names the same attacker and target as the button.
    const reviewed = await current.innerText();
    const shared = reviewed
      .split(/[^\w/-]+/)
      .filter((w) => /^[A-Z]/.test(w) && chosenName.includes(w));
    expect(shared.length).toBeGreaterThanOrEqual(2);
    await frame(page, info, 'volley-replayed');
    // Restore the settled lock so the existing review sequence is unchanged.
    await phases.getByRole('button', { name: 'Go to Lock Shooting' }).click();
    await seek(0.53);
    await expect(roster).toContainText('Destroyed');
    await phases.getByRole('button', { name: 'Go to Shot Review' }).click();
    await seek(0.63);
    await expect(roster).toContainText('Shot Review');
    const details = page.getByRole('button', { name: 'Action Details' });
    await expect(current.getByRole('heading')).toHaveAccessibleName(
      'Bramble fires at Lantern',
    );
    await expect(current).not.toContainText('return fire');
    await details.click();
    await expect(page.getByRole('dialog')).toContainText('return fire');
    await closeTool(page);
    await page.getByRole('tab', { name: 'Timeline' }).click();
    for (const [label, kind] of [
      ['PPC · Hit', 'energy'],
      ['AC/5 · Miss', 'ballistic'],
      ['LRM 10 · Hit', 'missile'],
      ['Medium Laser · Internal hit', 'laser'],
    ] as const) {
      await freeze(page, label, 0.36);
      await expect(
        board.locator('[data-demo-flight="' + kind + '"]'),
      ).toBeVisible();
      await frame(page, info, kind);
    }
    await freeze(page, 'Medium Laser · Internal hit', 0.56);
    await expect(board.locator('[data-discharge]')).toBeVisible();
    await frame(page, info, 'internal');
    const action = page.getByRole('region', { name: 'Current Action' });
    await freeze(page, 'PPC · Center torso destroyed', 0.6);
    await expect(board.locator('[data-shockwave]')).toBeVisible();
    const shotHeading = action.getByRole('heading');
    await expect(shotHeading).toHaveAccessibleName('Lantern fires at Bramble');
    await expect(shotHeading).toHaveAttribute('title', 'Bramble destroyed');
    await expect(shotHeading.locator('[data-attack-pair]')).toBeVisible();
    await expect(action).toContainText('CT destroyed');
    await expect(action).toContainText('10 vs 8+');
    await expect(action).not.toContainText('last 8 points');
    await expect(
      action.getByTitle(/last 8 points of center torso structure/),
    ).toContainText('PPC');
    await frame(page, info, 'engine');
    await details.click();
    const finalHit = page.getByRole('dialog');
    await expect(finalHit).toContainText('The blast is an illustration.');
    await expect(finalHit.getByRole('table')).toContainText(
      /CT\s*—\s*8 IS\s*−8/,
    );
    await closeTool(page);
    await expect(page.getByTestId('map-layers-toggle')).toHaveCount(0);
    await expect(page.getByTestId('overlay-toggles')).toHaveCount(0);
    await board.getByTestId('map-view-toggle').click();
    const effect = board.locator('[data-demo-effects]');
    const first = await effect.getAttribute('transform');
    await page
      .getByRole('button', { name: /Rotate tabletop camera right/i })
      .click();
    await expect(effect).not.toHaveAttribute('transform', first!);
    await page.keyboard.press('Escape');
    await expect(board.getByTestId('map-view-options')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Units' }).click();
    const units = page.getByRole('tabpanel', { name: 'Units' });
    await expect(units).toContainText('Destroyed');
    await frame(page, info, 'engine-rotated');
    await page.getByRole('slider', { name: 'Step Progress' }).press('Home');
    await expect(board.locator('[data-demo-impact]')).toHaveCount(0);
    await expect(units).not.toContainText('Destroyed');
    await expect(action).not.toContainText(/destroyed|Rolled 10/);
    await expect(action.getByTitle(/last 8 points/)).toHaveCount(0);
    await page.getByRole('combobox', { name: 'Team size' }).selectOption('4');
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(board.getByTestId('tabletop-mech')).toHaveCount(8);
    await checkFigures(board, LANCE_MODELS);
    await frame(page, info, 'lances');
    const dfa = page
      .getByLabel('Jump to Effect')
      .locator('option')
      .filter({ hasText: /^Halyard uses Death From Above/ });
    await expect(dfa).toContainText(/Sorrel −[0-9]+, Halyard −[0-9]+/);
    await freeze(page, await dfa.innerText(), 0.54);
    await expect(board.getByTestId('demo-melee')).toBeVisible();
    await frame(page, info, 'dfa');
    await details.click();
    await expectDamageFits(page);
    await expect(page.getByRole('dialog').getByTitle('Left Torso')).toHaveText(
      'LT',
    );
    await frame(page, info, 'damage-wide');
    await closeTool(page);
    await expect(details).toBeFocused();
    // The opening group fills the 4 vs 4 log, with one line for its heading.
    const log = page.getByRole('tabpanel', { name: 'Timeline' });
    const rows = await log.locator('[data-log-line]').all();
    await expectActionColumn(log);
    const sizes = await Promise.all(rows.map(shownInList));
    const visible = sizes.filter((row) => row.fully);
    expect(sizes.filter((row) => row.partly && !row.fully)).toEqual([]);
    await expect(page.getByLabel('Jump to Effect')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
    const tallest = Math.max(...sizes.map((row) => row.height));
    await info.attach('timeline-density', {
      body: JSON.stringify({ visible: visible.length, tallest }),
      contentType: 'application/json',
    });
    const mouseLine = 32;
    expect(new Set(sizes.map(({ height }) => height))).toEqual(
      new Set([mouseLine]),
    );
    const capacity = Math.floor((await log.boundingBox())!.height / mouseLine);
    expect(
      visible.length,
      'whole actions below the heading',
    ).toBeGreaterThanOrEqual(capacity - 1);
    expect(
      (await shownInList(log.locator('[aria-current="step"]'))).fully,
    ).toBe(true);
    await page
      .getByRole('group', { name: 'Turn 1', exact: true })
      .getByRole('button', { name: /Lock Movement/ })
      .click();
    await seek(0.24);
    await expect(board.getByTestId('movement-arrow')).toHaveCount(8);
    await frame(page, info, 'lance-routes');
    await page.getByRole('link', { name: 'Back to gameplay' }).click();
    await expect(page.getByTestId('guided-battle')).toHaveCount(0);
    await expect(page.locator('main a[href="/gameplay/demo"]')).toBeVisible();
    expect(writes).toEqual([]);
    expect(failures).toEqual([]);
  });

  test('steps in either direction, replays a single result and loops before pausing', async ({
    page,
  }) => {
    const writes = observeApiWrites(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await openDemo(page);
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true });
    const board = page.getByTestId('demo-board');
    const progress = page.getByRole('slider', { name: 'Step Progress' });
    const label = page.getByTestId('demo-step-progress');
    await button('Pause').click();
    await page.getByLabel('Playback Speed').selectOption('2');
    const expectResult = async (step: number) => {
      await expect(label).toContainText('Step ' + step + ' of ');
      await expect(label).toContainText('Step complete');
      await expect(board).toHaveAttribute('data-demo-result', 'after');
      await expect(button('Play')).toBeVisible();
    };
    await page
      .getByRole('tabpanel', { name: 'Timeline' })
      .locator('[data-step-index="1"]')
      .click();
    await expectResult(2);
    await button('Next Step').click();
    await expectResult(3);
    await button('Previous Step').click();
    await expectResult(2);
    await button('Replay Step').click();
    await expect(button('Pause')).toBeVisible();
    await expectResult(2);
    // Both controls are enabled. Crossing the end restarts this same step.
    await button('Pause at Step End').click();
    await button('Loop Step').click();
    const max = Number(await progress.getAttribute('max'));
    await progress.fill(String(Math.round(max * 0.97)));
    await button('Play').click();
    await expect
      .poll(async () => Number(await progress.inputValue()))
      .toBeLessThan(max * 0.5);
    await expect(label).toContainText('Step 2 of ');
    await expect(button('Pause')).toBeVisible();
    await button('Loop Step').click();
    await expectResult(2);
    expect(writes).toEqual([]);
  });

  test('opens paused with reduced motion and supports narrow keyboard review', async ({
    page,
  }, info) => {
    const writes = observeApiWrites(page);
    const miniatureRequests = observeRequests(page, (pathname) =>
      pathname.startsWith('/miniatures/'),
    );
    await page.route('**/miniatures/**', (route) =>
      route.fulfill({ status: 503 }),
    );
    // Seed the saved choice once per tab, before any app script runs, so a
    // later navigation cannot restore a value the guide removed.
    await page.addInitScript(
      ([key, value]) => {
        if (sessionStorage.getItem('guided-battle-seeded')) return;
        sessionStorage.setItem('guided-battle-seeded', '1');
        localStorage.setItem(key, value);
      },
      [MINIATURE_CHOICES_KEY, SAVED_MINIATURE_CHOICE] as const,
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 320, height: 720 });
    await openDemo(page);
    const play = page.getByRole('button', { name: 'Play', exact: true });
    await expect(play).toBeVisible();
    await optionsButton(page).press('Enter');
    const options = page.getByRole('dialog', { name: 'Playback Options' });
    await expect(options).toBeVisible();
    await expectGuideClear(page, 'playback options');
    const area = (await options.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(area.width * area.height).toBeLessThanOrEqual(
      viewport.width * viewport.height * 0.3,
    );
    await expectTouchTargets(options);
    const boxes = await options
      .getByRole('button', {
        name: /^(Replay Step|Loop Step|Pause at Step End|Restart Demo)$/,
      })
      .evaluateAll((buttons) =>
        buttons.map((b) => b.getBoundingClientRect().y),
      );
    expect(boxes).toHaveLength(4);
    expect(new Set(boxes).size).toBe(1);
    await expect(
      page.getByRole('slider', { name: 'Step Progress' }),
    ).toHaveValue('0');
    await page.keyboard.press('Escape');
    await expect(optionsButton(page)).toBeFocused();
    await page.getByRole('button', { name: 'Next Step' }).press('Enter');
    await expect(page.getByTestId('demo-board')).toHaveAttribute(
      'data-demo-result',
      'after',
    );
    await expect(page.getByTestId('demo-moving-unit')).toHaveCount(0);
    await frame(page, info, 'narrow');
    await expectBoardFits(page);
    const currentTitle = await page
      .getByRole('region', { name: 'Current Action' })
      .getByRole('heading')
      .innerText();
    await logButton(page).press('Enter');
    // The highlighted row is the step being narrated, it sits wholly below the
    // sticky turn heading, and when the list has room beyond that row the
    // next step shows too, so the reader can see what comes after.
    const timeline = page.getByRole('tabpanel', { name: 'Timeline' });
    const activeRow = timeline.locator('[aria-current="step"]');
    await expect(activeRow).toHaveCount(1);
    await expect(activeRow).toHaveAttribute('data-step-index', '1');
    expect(await activeRow.getAttribute('aria-label')).toContain(
      currentTitle.trim(),
    );
    const active = await shownInList(activeRow);
    expect(active.height, 'phone-sized action with a keyboard').toBe(44);
    expect(active.fully, 'active step row clear of the sticky heading').toBe(
      true,
    );
    const nextRow = timeline.locator('[data-step-index="2"]');
    const next = await shownInList(nextRow);
    if (active.bandBottom - active.bandTop > active.height + 1)
      expect(
        next.partly,
        'next step row partly shown when the list has room for it',
      ).toBe(true);
    await page.keyboard.press('Escape');
    await expect(logButton(page)).toBeFocused();
    await optionsButton(page).click();
    for (const label of ['Step Progress', 'Playback Speed']) {
      const visible = await page.getByLabel(label).evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return (
          y >= 0 &&
          y + height <= innerHeight &&
          document.elementFromPoint(x + width / 2, y + height / 2) === el
        );
      });
      expect(visible, label + ' should be above the bottom bar').toBe(true);
    }
    await closeTool(page);
    await page.getByRole('combobox', { name: 'Team size' }).selectOption('2');
    await expect(page.getByTestId('tabletop-mech')).toHaveCount(4);
    // Same instant as the desktop shockwave check. A static end ring must
    // replace the animated impact, even when seeking within the shot.
    await freeze(page, 'PPC · Center torso destroyed', 0.6);
    await expect(page.locator('[data-demo-effects] circle')).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Current Action' }),
    ).toContainText('CT destroyed');
    await expect(page.locator('[data-spark],[data-shockwave]')).toHaveCount(0);
    // Prove this paused frame is one where normal motion draws sparks, so the
    // reduced-motion absence above is not vacuous. The preference changes live
    // and must not move the frame or start playback.
    const effects = page.locator('[data-demo-effects]');
    const pathLine = effects.locator('line[stroke-dasharray="6 5"]');
    const endRing = effects.locator('circle[r="13"]');
    await optionsButton(page).click();
    const frozenAt = await page
      .getByRole('slider', { name: 'Step Progress' })
      .inputValue();
    await closeTool(page);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect
      .poll(() => effects.locator('[data-spark]').count())
      .toBeGreaterThan(4);
    await expect(effects.locator('[data-spark]').first()).toBeVisible();
    await expect(effects.locator('[data-shockwave]')).toBeVisible();
    await expect(pathLine).toHaveCount(0);
    await expect(endRing).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('[data-spark],[data-shockwave]')).toHaveCount(0);
    await expect(effects.locator('[data-demo-impact]')).toHaveCount(0);
    await optionsButton(page).click();
    await expect(
      page.getByRole('slider', { name: 'Step Progress' }),
    ).toHaveValue(frozenAt);
    await closeTool(page);
    await expect(play).toBeVisible();
    // A vertical or horizontal SVG line has a zero-area DOM box even when
    // painted. Check its stroke and projected segment, including the midpoint.
    await expect(pathLine).toHaveCount(1);
    const drawn = await pathLine.evaluate((line: SVGLineElement) => {
      const style = getComputedStyle(line);
      const matrix = line.getScreenCTM();
      if (
        !matrix ||
        !line.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      )
        return false;
      const start = line.getPointAtLength(0).matrixTransform(matrix);
      const end = line
        .getPointAtLength(line.getTotalLength())
        .matrixTransform(matrix);
      const x = (start.x + end.x) / 2;
      const y = (start.y + end.y) / 2;
      return (
        style.stroke !== 'none' &&
        style.stroke !== 'rgba(0, 0, 0, 0)' &&
        parseFloat(style.strokeWidth) > 0 &&
        Number(style.strokeOpacity) > 0 &&
        Math.hypot(end.x - start.x, end.y - start.y) > 1 &&
        x >= 0 &&
        x < innerWidth &&
        y >= 0 &&
        y < innerHeight
      );
    });
    expect(drawn, 'static shot has a visible stroke on the board').toBe(true);
    await expect(endRing).toBeVisible();
    await expect(effects.locator('circle')).toHaveCount(1);
    const ringOnPathEnd = await effects.evaluate((root) => {
      const line = root.querySelector('line[stroke-dasharray="6 5"]');
      const ring = root.querySelector('circle[r="13"]');
      if (!line || !ring) return false;
      const at = (el: Element, name: string) => Number(el.getAttribute(name));
      const length = Math.hypot(
        at(line, 'x2') - at(line, 'x1'),
        at(line, 'y2') - at(line, 'y1'),
      );
      return (
        length > 0 &&
        at(ring, 'cx') === at(line, 'x2') &&
        at(ring, 'cy') === at(line, 'y2')
      );
    });
    expect(ringOnPathEnd, 'static ring sits on the shot path end').toBe(true);
    await frame(page, info, 'narrow-engine-static');
    await expect(page.getByTestId('demo-board')).toBeInViewport({ ratio: 1 });
    await expect(endRing).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole('region', { name: 'Current Action' }),
    ).toBeInViewport({ ratio: 1 });
    await expectBoardFits(page);
    await logButton(page).click();
    await page.getByRole('tab', { name: 'Timeline' }).press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Units' })).toBeFocused();
    const unitsPanel = page.getByRole('tabpanel', { name: 'Units' });
    await expect(unitsPanel).toContainText('Destroyed');
    // Opening the roster on a shot shows the unit that shot changed, with its
    // status and armor rows clear of the sticky team heading and inside the
    // viewport, before anyone scrolls. Nothing becomes selected on its own.
    const changed = unitsPanel
      .locator('[data-unit-id]')
      .filter({ hasText: 'Destroyed' });
    await expect(changed).toHaveCount(1);
    await expect(changed).toContainText('Bramble');
    await expect(unitsPanel.locator('[aria-pressed="true"]')).toHaveCount(0);
    const status = changed.locator(':scope > span').first();
    await expect(status).toContainText('Destroyed');
    const armor = changed
      .getByText('Armor', { exact: true })
      .locator('xpath=..');
    for (const [name, row] of [
      ['status', status],
      ['armor', armor],
    ] as const) {
      const shown = await shownInList(row);
      expect(shown.fully, 'changed target ' + name + ' shown unscrolled').toBe(
        true,
      );
    }
    await expectContentFits(page.getByRole('dialog'));
    await frame(page, info, 'narrow-units');
    await closeTool(page);
    const overflows = await page
      .locator(
        'main, [data-testid="guided-battle"], [aria-label="Demo Playback"]',
      )
      .evaluateAll((els) =>
        els
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.tagName),
      );
    expect(overflows).toEqual([]);
    const transport = page.getByRole('group', { name: 'Demo Playback' });
    await transport.scrollIntoViewIfNeeded();
    const cramped = await transport
      .locator('button, select')
      .evaluateAll((els) =>
        els
          .filter((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            const hit = document.elementFromPoint(
              x + width / 2,
              y + height / 2,
            );
            return (
              width < 44 ||
              height < 44 ||
              x < 0 ||
              x + width > innerWidth ||
              !el.contains(hit)
            );
          })
          .map((el) => el.getAttribute('aria-label')),
      );
    expect(cramped, 'transport controls at 320px').toEqual([]);
    // The larger lesson must remain usable through rotation and a tablet resize.
    await page.getByRole('combobox', { name: 'Team size' }).selectOption('4');
    await expect(page.getByTestId('tabletop-mech')).toHaveCount(8);
    for (const [width, height] of [
      [320, 720],
      [320, 460],
      [568, 320],
      [740, 390],
      [1024, 540],
      [768, 1024],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(page.getByTestId('demo-board')).toBeInViewport({ ratio: 1 });
      await expect(transport).toBeInViewport({ ratio: 1 });
      await expectBoardFits(page);
      await logButton(page).click();
      await expect(page.getByLabel('Jump to Effect')).toBeInViewport({
        ratio: 1,
      });
      await expect(page.getByRole('tab', { name: 'Timeline' })).toBeInViewport({
        ratio: 1,
      });
      await expectGuideClear(page, 'battle log');
      await expectTouchTargets(page.getByRole('dialog'));
      await closeTool(page);
      // A wide but short mouse viewport still uses the compact options.
      if (width === 1024) {
        await optionsButton(page).click();
        await expect(options).toBeInViewport({ ratio: 1 });
        await expectGuideClear(page, 'playback options');
        await expectTouchTargets(options);
        await closeTool(page);
      }
      if (width === 740) await frame(page, info, 'landscape-lances');
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
        )
        .toBeLessThanOrEqual(1);
      await expect(play).toBeEnabled();
    }
    await frame(page, info, 'tablet-lances');
    await freeze(page, 'Jump', 0.2);
    await optionsButton(page).click();
    await page.getByRole('button', { name: 'Pause at Step End' }).click();
    await closeTool(page);
    await play.click();
    await expect(
      page.getByRole('button', { name: 'Pause', exact: true }),
    ).toBeVisible();
    await expect(
      page.locator(
        '[data-testid="demo-moving-unit"],[data-spark],[data-shockwave]',
      ),
    ).toHaveCount(0);
    await expect(play).toBeVisible();
    await optionsButton(page).click();
    await expect(page.getByRole('dialog')).toContainText('This Step');
    await expect(
      page.getByRole('slider', { name: 'Step Progress' }),
    ).toHaveValue('1000');
    await closeTool(page);
    expect(writes).toEqual([]);
    // Only this lesson's board prints are requested. Missing files leave
    // readable markers and never cause a lookup of the player's Atlas.
    await expect
      .poll(() => [...new Set(miniatureRequests)].sort())
      .toEqual(
        LANCE_MODELS.map((id) => 'GET /miniatures/' + id + '.board.glb'),
      );
    await expect(
      page.getByTestId('demo-board').locator('[data-tactical-marker]'),
    ).toHaveCount(8);
    expect(
      await page.evaluate(
        (key) => localStorage.getItem(key),
        MINIATURE_CHOICES_KEY,
      ),
    ).toBe(SAVED_MINIATURE_CHOICE);
  });
});

test.describe('Guided battle on a touchscreen @game', () => {
  test.use({ hasTouch: true, viewport: { width: 1280, height: 840 } });

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/gameplay/demo');
    await page.getByRole('combobox', { name: 'Team size' }).selectOption('4');
  });

  test('steps through the full lesson with details open and no clipped words or hidden totals', async ({
    page,
  }, info) => {
    await page.addStyleTag({ content: 'html{font-size:200% !important;}' });
    for (const [width, height] of [
      [320, 460],
      [568, 320],
    ]) {
      await page.setViewportSize({ width, height });
      const forward = width === 320;
      const step = page.getByRole('button', {
        name: forward ? 'Next Step' : 'Previous Step',
      });
      const dialog = page.getByRole('dialog');
      if (forward)
        await page.getByRole('button', { name: 'Action Details' }).tap();
      await expect(dialog).toHaveAttribute('aria-live', 'polite');
      const count = Number(
        await page
          .locator('[aria-label="Battle Progress"]')
          .getAttribute('aria-valuemax'),
      );
      expect(count).toBe(68);
      const issues: string[] = [];
      const surface = page.getByTestId('guided-battle');
      let leastClear = { percent: Infinity, step: 0 };
      for (let i = 0; i < count; i++) {
        if (i) await step.tap();
        const position = forward ? i + 1 : count - i;
        await expect(
          page.locator('[aria-label="Battle Progress"]'),
        ).toHaveAttribute('aria-valuenow', String(position));
        const percent = await surface.evaluate(clearBoardPercent);
        if (percent < leastClear.percent)
          leastClear = { percent, step: position };
        const broken = await splitWords(page);
        const clipped = await dialog.evaluate((root) =>
          [root, ...root.querySelectorAll<HTMLElement>('*')]
            .filter(
              (el) =>
                el.clientWidth > 0 &&
                !el.closest('.sr-only,svg') &&
                (el.scrollWidth > el.clientWidth + 1 ||
                  el.scrollHeight > el.clientHeight + 1),
            )
            .map((el) => el.tagName + ' ' + el.textContent?.slice(0, 22)),
        );
        if (broken.length || clipped.length) {
          issues.push(position + ' ' + [...broken, ...clipped].join(' '));
          if (issues.length <= 4)
            await frame(page, info, 'layout-' + width + '-' + position);
        }
        if (position === 36) {
          await frame(page, info, 'heat-' + width);
          if (!forward)
            await expect(
              page.getByTestId('tabletop-label').locator('text').first(),
            ).toBeVisible();
          await expectGuidedNamesClear(dialog);
        }
      }
      expect.soft(issues, 'all action details fit at ' + width).toEqual([]);
      expect
        .soft(
          leastClear.percent,
          `Action details at ${width} × ${height}, step ${leastClear.step}`,
        )
        .toBeGreaterThanOrEqual(70);
    }
  });

  test('keeps playback and tools reachable with large text', async ({
    page,
  }, info) => {
    await page
      .getByRole('tabpanel', { name: 'Timeline' })
      .getByRole('button', { name: /Halyard uses Death From Above/ })
      .first()
      .tap();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(logButton(page)).toHaveAccessibleName(
      'Battle Log, step 15/68',
    );
    await page.addStyleTag({ content: 'html{font-size:200% !important;}' });
    for (const [width, height] of [
      [390, 844],
      [320, 568],
      [320, 460],
      [568, 320],
    ]) {
      await page.setViewportSize({ width, height });
      await expectLandingPair(
        page.getByRole('region', { name: 'Current Action' }),
      );
      await frame(page, info, 'large-' + width + 'x' + height);
      await expectBoardFits(page);
      await expect(
        page.getByTestId('demo-board').getByRole('tooltip'),
      ).toHaveCount(0);
      const dialog = page.getByRole('dialog');
      const size = height === 460 ? '320x460' : String(width);
      for (const name of [
        /^Battle Log, step/,
        /^Units$/,
        /^Playback Options$/,
        /^Action Details$/,
      ]) {
        await page.getByRole('button', { name }).tap();
        await expect(dialog).toBeInViewport({ ratio: 1 });
        await expectGuideClear(page, 'large text ' + name.source);
        await expectContentFits(dialog);
        await expectTouchTargets(dialog);
        if (name.source.includes('Action Details')) {
          await expectLandingPair(dialog);
          await frame(page, info, 'large-details-' + size);
          await expectDamageFits(page);
        }
        if (name.source.includes('Battle Log')) {
          const row = dialog.locator('[aria-current="step"]');
          await expect
            .poll(async () => (await shownInList(row)).fully)
            .toBe(true);
          await expect(row.locator('[data-icon-name="swords"]')).toBeVisible();
          await expectActionColumn(dialog);
          await expect(row.getByTitle('Death From Above')).toHaveText('DFA');
          expect((await shownInList(row)).height).toBeLessThanOrEqual(45);
          await frame(page, info, 'large-log-' + size);
        }
        await closeTool(page);
      }
    }

    // Tap the second weapon directly. Both lines share the same playback
    // boundary, even after closing and reopening the log on a small phone.
    await page.setViewportSize({ width: 320, height: 568 });
    await logButton(page).tap();
    const salvo = page.getByRole('dialog').getByRole('button', {
      name: /Lantern targets Bramble.*Medium Laser.*PPC/,
    });
    const weapons = salvo.locator('[data-log-weapon]');
    await expect(weapons).toHaveText(['ML', 'PPC']);
    await weapons.nth(1).tap();
    await expect(logButton(page)).toHaveAccessibleName(
      'Battle Log, step 48/68',
    );
    await expect(
      page.getByRole('region', { name: 'Current Action' }),
    ).toContainText('Medium Laser · PPC');
    await logButton(page).tap();
    await expect(salvo).toHaveAttribute('aria-current', 'step');
    await expect(weapons).toHaveText(['ML', 'PPC']);
    await expect.poll(async () => (await shownInList(salvo)).fully).toBe(true);
    await frame(page, info, 'salvo-log-320');
  });

  test('keeps the selected unit, camera and turn menu usable at the shortest sizes', async ({
    page,
  }, info) => {
    await page.addStyleTag({ content: 'html{font-size:200% !important;}' });
    for (const [width, height] of [
      [320, 460],
      [568, 320],
    ]) {
      await page.setViewportSize({ width, height });
      await page.getByTestId('unit-token-demo-lantern').tap();
      const dialog = page.getByRole('dialog');
      const selected = dialog.locator('[data-unit-id="demo-lantern"]');
      await expect(selected).toHaveAttribute('aria-pressed', 'true');
      await expect
        .poll(async () => (await shownInList(selected)).fully)
        .toBe(true);
      await expectContentFits(dialog);
      await expectGuideClear(page, 'selected unit');
      await expectGuidedNamesClear(dialog, 'demo-lantern');
      await frame(page, info, 'selected-unit-' + width);
      await closeTool(page);
      await expectBoardFits(page);
      const camera = page.getByTestId('map-view-toggle');
      await camera.tap();
      const view = page.getByTestId('map-view-options');
      await expect(view).toBeInViewport({ ratio: 1 });
      await expectContentFits(view);
      await expectTouchTargets(view);
      await expectGuideClear(page, 'camera');
      await expectGuidedNamesClear(view, 'demo-lantern');
      await frame(page, info, 'camera-' + width);
      const key = view.getByRole('button', { name: 'Map Key' });
      const keyBounds = await key.boundingBox();
      await key.tap();
      await expect(key).toHaveAttribute('aria-expanded', 'true');
      const entries = view.getByRole('listitem');
      await expect(entries).toContainText([
        'Front Arc',
        'Left and Right Arcs',
        'Rear Arc',
      ]);
      for (const entry of await entries.all()) {
        await expect(entry).toBeInViewport({ ratio: 1 });
      }
      expect(await key.boundingBox(), 'the key folds in place').toEqual(
        keyBounds,
      );
      await expectGuideClear(page, 'camera and map key');
      await expectGuidedNamesClear(view, 'demo-lantern');
      await expectContentFits(view);
      await frame(page, info, 'camera-key-' + width);
      await key.tap();
      await expect(view.getByTestId('zoom-in-btn')).toBeInViewport({
        ratio: 1,
      });
      await page.keyboard.press('Escape');
      await expect(camera).toBeFocused();
      const sequence = page.getByRole('navigation', { name: 'Turn Sequence' });
      await sequence.getByRole('button').tap();
      await expectContentFits(dialog);
      await expectTouchTargets(dialog);
      await expectGuideClear(page, 'turn sequence');
      await frame(page, info, 'sequence-' + width);
      await dialog.getByRole('button', { name: 'Go to Lock Movement' }).tap();
      await expect(sequence).toContainText('Lock Movement');
      await expectBoardFits(page);
    }
  });

  test('keeps armor and internal damage legible on a phone, including the last volley', async ({
    page,
  }, info) => {
    await page
      .getByRole('tabpanel', { name: 'Timeline' })
      .getByRole('button', { name: /Lock Shooting/ })
      .last()
      .tap();
    await page.setViewportSize({ width: 320, height: 460 });
    const details = page.getByRole('button', { name: 'Action Details' });
    const dialog = page.getByRole('dialog');
    const table = dialog.getByRole('table', { name: 'Damage by Location' });
    await details.tap();
    await expect(table.locator('tbody tr')).toHaveCount(5);
    await expect(dialog.getByRole('heading')).toHaveText('Volley · 8/9 Hit');
    await expect(table.locator('tbody tr').last()).toHaveText(
      /Bramble\s*CT\s*3\s*\+10 IS\s*−13/,
    );
    await expect(table).toBeInViewport({ ratio: 1 });
    await expectContentFits(dialog);
    await expectNoAxeViolations(page, dialog);
    await frame(page, info, 'damage-volley-320');
    await expectDamageFits(page);
    await closeTool(page);
    await freeze(page, 'AC/20 · Internal hit', 0.2);
    await details.tap();
    await expect(table).toHaveCount(0);
    await expect(dialog).not.toContainText(/Rolled|−20|breaches/);
    await closeTool(page);
    await freeze(page, 'AC/20 · Internal hit', 1);
    await details.tap();
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await expect(dialog.getByRole('heading')).toHaveAccessibleName(
      'Gravel fires at Lantern',
    );
    await expect(dialog.getByText('AC/20', { exact: true })).toBeVisible();
    await expect(dialog.getByText('9 vs 8+')).toBeVisible();
    await expect(dialog.getByTitle('Shot Review')).toContainText('2/9');
    await expect(dialog.locator('[data-step-kind="initiative"]')).toBeVisible();
    await expect(table.getByRole('columnheader')).toHaveText([
      'Loc',
      'Armor',
      'Internal',
      'Total',
    ]);
    await expect(table.locator('tbody')).toHaveText(/LT\s*16\s*\+4 IS\s*−20/);
    await expectContentFits(dialog);
    await frame(page, info, 'damage-shot-320');
    await page.addStyleTag({ content: 'html{font-size:200% !important;}' });
    await expectContentFits(dialog);
    await expect(table).toBeInViewport({ ratio: 1 });
    await frame(page, info, 'damage-shot-large');
    await expectDamageFits(page);
    // The breakdown replaces the caption. Use the transport without closing it.
    await page.getByRole('button', { name: 'Previous Step' }).tap();
    await expect(dialog.getByRole('heading')).toHaveAccessibleName(
      'Bramble fires at Lantern',
    );
    await expect(table.locator('tbody')).toHaveText(/RT\s*4\s*—\s*−4/);
    await expectDamageFits(page);
    await page.getByRole('button', { name: 'Next Step' }).tap();
    await expect(dialog.getByRole('heading')).toHaveAccessibleName(
      'Gravel fires at Lantern',
    );
    await closeTool(page);
    await expect(details).toBeFocused();
  });

  test('returns to the current action after touch, rotation and modal review', async ({
    page,
  }, info) => {
    const timeline = page.getByRole('tabpanel', { name: 'Timeline' });
    const row = timeline
      .getByRole('button', { name: /Halyard uses Death From Above/ })
      .first();
    expect((await shownInList(row)).height).toBeGreaterThanOrEqual(44);
    await row.tap();
    await expect(row).toHaveAttribute('aria-current', 'step');
    await expectLandingPair(
      page.getByRole('region', { name: 'Current Action' }),
    );
    await checkFigures(page.getByTestId('demo-board'), LANCE_MODELS);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(logButton(page)).toHaveAccessibleName(
      'Battle Log, step 15/68',
    );
    await expect(timeline).toHaveCount(0);
    const caption = page.getByRole('region', { name: 'Current Action' });
    await expect(caption).toContainText('Sorrel −17');
    await expect(caption).toContainText('Halyard −11');
    await expect(caption).not.toContainText('melee is spent');
    await expect(
      page.getByRole('progressbar', { name: 'Battle Progress' }),
    ).toHaveAttribute('aria-valuenow', '15');
    await frame(page, info, 'touch-board');
    await expectBoardFits(page);
    await expectContactLabels(page);
    const details = page.getByRole('button', { name: 'Action Details' });
    await details.tap();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await expect(dialog).toHaveAccessibleName('Halyard attacks Sorrel');
    await expectLandingPair(dialog);
    const damage = dialog.getByRole('table', { name: 'Damage by Location' });
    await expect(damage.getByRole('columnheader')).toHaveText([
      'Unit',
      'Cause',
      'Armor',
      'Total',
    ]);
    const losses = damage.locator('tbody tr');
    await expect(losses).toHaveCount(2);
    await expect(losses.nth(0)).toHaveText(
      /Sorrel\s*Impact\s*LA\s*5\s*LT\s*7\s*RA\s*5\s*−17/,
    );
    await expect(losses.nth(1)).toHaveText(
      /Halyard\s*Landing\s*LL\s*6\s*RL\s*5\s*−11/,
    );
    await expect(damage.getByTitle('Left Torso')).toHaveText('LT');
    await expect(damage.getByTitle('Right Leg')).toHaveText('RL');
    await expect(dialog).not.toContainText(
      /Turn 1|Early Melee|loses \d+ armor|self|Action Details/,
    );
    await expect(dialog).not.toContainText(/melee is spent/i);
    await expectNoAxeViolations(page, dialog);
    await expectContentFits(dialog);
    await frame(page, info, 'touch-details');
    await page.setViewportSize({ width: 320, height: 460 });
    await expectContentFits(dialog);
    await expect(damage).toBeInViewport({ ratio: 1 });
    await frame(page, info, 'touch-details-320');
    await expectDamageFits(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press('Escape');
    await expect(details).toBeFocused();
    await logButton(page).tap();
    await expect.poll(async () => (await shownInList(row)).fully).toBe(true);
    await frame(page, info, 'touch-timeline');
    const next = timeline.locator('[data-step-index="15"]');
    expect((await shownInList(next)).fully, 'the next action is in view').toBe(
      true,
    );
    await expectContentFits(dialog);
    await expectTouchTargets(dialog);
    await next.tap();
    await expect(dialog).toHaveCount(0);
    await expect(caption).toBeFocused();
    await expect(logButton(page)).toHaveAccessibleName(
      'Battle Log, step 16/68',
    );
    await logButton(page).tap();
    await expect(next).toHaveAttribute('aria-current', 'step');
    await expect.poll(async () => (await shownInList(next)).fully).toBe(true);
    await closeTool(page);
    await page.getByRole('button', { name: 'Previous Step' }).tap();
    for (const [width, height] of [
      [320, 460],
      [320, 568],
      [375, 667],
      [390, 660],
      [568, 320],
      [844, 390],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await expectBoardFits(page);
      await expect(logButton(page)).toHaveAccessibleName(
        'Battle Log, step 15/68',
      );
      await expectLandingPair(caption);
      await frame(page, info, 'touch-' + width + 'x' + height);
      await expectContactLabels(page);
    }
    const phases = page.getByRole('navigation', { name: 'Turn Sequence' });
    await phases.getByRole('button', { name: /Early Melee/ }).tap();
    await expectContentFits(dialog);
    await expectGuideClear(page, 'turn sequence');
    await expectTouchTargets(dialog);
    await frame(page, info, 'touch-stages');
    await dialog.getByRole('button', { name: 'Go to Lock Movement' }).tap();
    await expect(dialog).toHaveCount(0);
    await expect(phases).toContainText('Lock Movement');
    await page.getByRole('button', { name: 'Units', exact: true }).tap();
    await expect(page.getByRole('tab', { name: 'Units' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expectGuideClear(page, 'units');
    await closeTool(page);
    await page.getByTestId('unit-token-demo-lantern').tap();
    const chosen = page
      .getByRole('tabpanel', { name: 'Units' })
      .locator('[data-unit-id="demo-lantern"]');
    await expect(chosen).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await shownInList(chosen)).fully).toBe(true);
    await closeTool(page);
    await optionsButton(page).tap();
    await expectTouchTargets(dialog);
    await expectGuideClear(page, 'playback options');
    await expectContentFits(dialog);
    await frame(page, info, 'touch-options');
    await expectNoAxeViolations(page, dialog);
    await closeTool(page);
    await expectNoAxeViolations(page, page.getByTestId('guided-battle'));
  });
});
