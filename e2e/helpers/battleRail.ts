/**
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { battlePanel } from './sharedBattle';

/** Check the actual text boxes, including the cells reachable by scrolling. */
export async function expectReadableRoster(page: Page): Promise<void> {
  const rail = page.getByTestId('tactical-turn-rail');
  await expect(rail).toBeVisible();
  const problems = await rail.evaluate((root) => {
    const errors: string[] = [];
    const labels = new Set<string>();
    for (const label of root.querySelectorAll<HTMLElement>(
      '[data-testid^="rail-unit-"][data-testid$="-label"]',
    )) {
      const text = label.textContent?.trim() ?? '';
      const stem = label.querySelector<HTMLElement>(
        '[data-testid$="-label-stem"]',
      );
      if (
        !stem ||
        !stem.clientWidth ||
        stem.scrollWidth > stem.clientWidth + 1 ||
        label.scrollWidth > label.clientWidth + 1
      )
        errors.push(
          text +
            ' needs ' +
            stem?.scrollWidth +
            'px in ' +
            stem?.clientWidth +
            'px',
        );
      if (!text || labels.has(text)) errors.push('Ambiguous label ' + text);
      labels.add(text);
    }
    if (!labels.size) errors.push('No unit labels');
    for (const cue of root.querySelectorAll(
      '[data-testid$="-more-after"], [data-testid$="-more-before"]',
    )) {
      const range = document.createRange();
      range.selectNodeContents(cue);
      const text = range.getBoundingClientRect();
      const box = cue.getBoundingClientRect();
      const inset = cue.getAttribute('data-testid')?.endsWith('-after')
        ? text.left - box.left
        : box.right - text.right;
      if (inset > 5)
        errors.push(
          cue.getAttribute('data-testid') +
            ' separated by ' +
            Math.round(inset) +
            'px',
        );
    }
    return errors;
  });
  expect
    .soft(
      problems,
      'Unit labels and offscreen counts at ' + page.viewportSize()?.width,
    )
    .toEqual([]);
}

/** Edge controls every live desktop battle shows over the map. */
const EDGE_CONTROLS = [
  'compact-status',
  'compact-menu',
  'compact-map',
  'compact-terrain',
  'compact-targeting',
  'compact-focus',
] as const;
/** Present only for some phases or units. Checked whenever they show. */
const OPTIONAL_EDGE_CONTROLS = [
  'compact-unit',
  'compact-pass',
  'compact-orders',
] as const;

async function visibleEdgeControls(page: Page): Promise<string[]> {
  const ids: string[] = [...EDGE_CONTROLS];
  for (const id of OPTIONAL_EDGE_CONTROLS)
    if (await page.getByTestId(id).isVisible()) ids.push(id);
  return ids;
}

/**
 * Normal sequenced desktop battle: only the root keeps a desktop name, the
 * shared compact-* edge controls sit fully on screen over the map, each takes
 * the pointer at its centre and none overlaps another.
 */
export async function expectSharedDesktopBattle(page: Page): Promise<void> {
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  await expect(page.getByTestId('compact-battle')).toHaveCount(0);
  await expect
    .poll(() =>
      page
        .locator('[data-testid^="desktop-"]')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('data-testid')),
        ),
    )
    .toEqual(['desktop-battle']);
  const controls = page.getByTestId('compact-controls');
  await expect(controls).toBeVisible();
  for (const id of EDGE_CONTROLS)
    await expect(controls.getByTestId(id), id).toBeVisible();
  const ids = await visibleEdgeControls(page);
  for (const id of ids)
    await expect(controls.getByTestId(id), id).toBeInViewport({ ratio: 1 });
  const errors = await page.evaluate((ids) => {
    const found: string[] = [];
    const boxes = ids.map((id) => {
      const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(
        r.left + r.width / 2,
        r.top + r.height / 2,
      );
      if (!hit || !el.contains(hit))
        found.push(
          id +
            ' is under ' +
            (hit?.closest('[data-testid]')?.getAttribute('data-testid') ??
              hit?.tagName),
        );
      return { id, r };
    });
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        if (
          a.r.left < b.r.right - 0.5 &&
          b.r.left < a.r.right - 0.5 &&
          a.r.top < b.r.bottom - 0.5 &&
          b.r.top < a.r.bottom - 0.5
        )
          found.push(a.id + ' overlaps ' + b.id);
    return found;
  }, ids);
  expect(
    errors,
    'Shared edge controls at ' + JSON.stringify(page.viewportSize()),
  ).toEqual([]);
}

/**
 * Open the turn order from the phase pill with the keyboard. Focus moves into
 * the panel and the single turn rail shows inside it.
 */
export async function openBattleRoster(
  page: Page,
): Promise<{ panel: Locator; rail: Locator }> {
  const status = page.getByTestId('compact-status');
  const panel = battlePanel(page);
  const rail = page.getByTestId('tactical-turn-rail');
  if ((await panel.getAttribute('data-battle-panel')) !== 'roster') {
    await expect(status).toHaveAttribute('aria-expanded', 'false');
    await status.focus();
    await page.keyboard.press('Enter');
  }
  await expect(status).toHaveAttribute('aria-expanded', 'true');
  await expect(panel).toHaveAttribute('data-battle-panel', 'roster');
  await expect(rail).toHaveCount(1);
  await expect(panel.getByTestId('tactical-turn-rail')).toBeVisible();
  await expect(panel.locator(':focus')).toHaveCount(1);
  return { panel, rail };
}

/** Escape closes the turn order and returns focus to the phase pill. */
export async function closeBattleRoster(page: Page): Promise<void> {
  const status = page.getByTestId('compact-status');
  await page.keyboard.press('Escape');
  await expect(battlePanel(page)).toBeHidden();
  await expect(page.getByTestId('tactical-turn-rail')).toBeHidden();
  await expect(status).toHaveAttribute('aria-expanded', 'false');
  await expect(status).toBeFocused();
}

const FORCES = ['allied', 'opposing'] as const;

/**
 * Desktop battle roster: both teams live in the turn order behind the phase
 * pill. The opened panel stays on screen, overlaps no edge control, shows the
 * acting unit without scrolling, and every unit button can be reached by
 * pointer (after scrolling the panel) and by Tab.
 */
export async function expectBattleRoster(
  page: Page,
): Promise<{ panel: Locator; rail: Locator }> {
  const { panel, rail } = await openBattleRoster(page);
  await expect(panel).toBeInViewport({ ratio: 1 });
  const forces: string[] = [...FORCES];
  if (await rail.getByTestId('rail-force-unassigned-list').count())
    forces.push('unassigned');
  for (const force of forces) {
    const list = rail.getByTestId(`rail-force-${force}-list`);
    await expect(list).toBeVisible();
    await expect(list).toHaveAccessibleName(/ Force$/);
  }
  const active = rail.locator('button[aria-current="true"]');
  if (await active.count()) await expect(active).toBeInViewport({ ratio: 1 });

  const controls = await visibleEdgeControls(page);
  const report = await panel.evaluate(
    (panelEl, { forces, controls }) => {
      const errors: string[] = [];
      const fmt = (r: DOMRect) =>
        `[${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}]`;
      const meets = (a: DOMRect, b: DOMRect) =>
        a.left < b.right - 0.5 &&
        b.left < a.right - 0.5 &&
        a.top < b.bottom - 0.5 &&
        b.top < a.bottom - 0.5;
      const box = panelEl.getBoundingClientRect();
      for (const id of controls) {
        const r = document
          .querySelector(`[data-testid="${id}"]`)!
          .getBoundingClientRect();
        if (meets(box, r))
          errors.push('roster ' + fmt(box) + ' intersects ' + id + fmt(r));
      }
      const view = {
        left: 0,
        top: 0,
        right: window.innerWidth,
        bottom: window.innerHeight,
      };
      const reach: Record<string, { reachable: number; covered: string[] }> =
        {};
      const scrollers = new Map<Element, number>();
      for (const force of forces) {
        const list = panelEl.querySelector<HTMLElement>(
          `[data-testid="rail-force-${force}-list"]`,
        )!;
        const tally = { reachable: 0, covered: [] as string[] };
        for (const button of list.querySelectorAll<HTMLElement>(
          'button[data-testid^="rail-unit-"]',
        )) {
          let scroller = button.parentElement;
          while (scroller && scroller !== panelEl) {
            if (scroller.scrollHeight > scroller.clientHeight + 1) {
              if (!scrollers.has(scroller))
                scrollers.set(scroller, scroller.scrollTop);
            }
            scroller = scroller.parentElement;
          }
          button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          const r = button.getBoundingClientRect();
          const clip = panelEl.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          const name = button.getAttribute('data-testid')!;
          const hit =
            r.width &&
            r.height &&
            [clip, view].every(
              (c) => x >= c.left && x <= c.right && y >= c.top && y <= c.bottom,
            )
              ? document.elementFromPoint(x, y)
              : null;
          if (hit && button.contains(hit)) tally.reachable += 1;
          else
            tally.covered.push(
              name +
                ' ' +
                fmt(r) +
                ' under ' +
                (hit?.closest('[data-testid]')?.getAttribute('data-testid') ??
                  hit?.tagName ??
                  'nothing'),
            );
        }
        reach[force] = tally;
        if (!tally.reachable)
          errors.push(force + ' has no unit button that takes the pointer');
        errors.push(...tally.covered.map((c) => 'Unreachable ' + c));
      }
      for (const [scroller, top] of scrollers) scroller.scrollTop = top;
      return { errors, reach };
    },
    { forces, controls },
  );
  expect(
    report.errors,
    'Battle roster at ' +
      JSON.stringify(page.viewportSize()) +
      ' ' +
      JSON.stringify(report.reach),
  ).toEqual([]);

  // Every unit button is a Tab stop, in order, scrolled on screen on focus.
  const buttons = rail.locator('button[data-testid^="rail-unit-"]');
  const count = await buttons.count();
  expect(count).toBeGreaterThan(0);
  await buttons.first().focus();
  await expect(buttons.first()).toBeInViewport({ ratio: 1 });
  for (let i = 1; i < count; i++) {
    await page.keyboard.press('Tab');
    await expect(buttons.nth(i)).toBeFocused();
    await expect(buttons.nth(i)).toBeInViewport({ ratio: 1 });
  }
  await expect(panel).toHaveAttribute('data-battle-panel', 'roster');
  return { panel, rail };
}
