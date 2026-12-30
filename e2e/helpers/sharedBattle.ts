/** Exercise the controls shared by local, campaign and hosted battles.
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { confirmFacing, compareTargets } from './mobileBattle';

export async function expectQuestionInset(question: Locator) {
  const inset = await question.evaluate((group) => {
    const title = document.getElementById(
      group.getAttribute('aria-labelledby')!,
    )!;
    return (
      title.getBoundingClientRect().top - group.getBoundingClientRect().top
    );
  });
  expect(inset).toBeGreaterThanOrEqual(4);
}

export const battlePanel = (page: Page): Locator =>
  page.getByTestId('compact-panel');
export const battleMenu = (page: Page): Locator =>
  page.getByTestId('compact-menu');
export const battlePhase = (page: Page): Locator =>
  page.getByTestId('compact-status');
/** Exercise the longest common labels in the live layout without changing
 * a match, creating extra players or waiting twelve rounds for a winner. */
export async function expectLongWinner(page: Page, label: string) {
  const overflow = await battlePhase(page).evaluate((button, winner) => {
    const round = button.querySelector('[data-testid="turn-number"] b')!;
    const name = button.querySelector('[data-testid="phase-name"]')!;
    const numberText = round.firstChild!;
    const winnerText = name.firstChild!;
    const original = [numberText.nodeValue, winnerText.nodeValue];
    try {
      numberText.nodeValue = '12';
      winnerText.nodeValue = winner;
      const tap = button.getBoundingClientRect();
      const bounds = name.getBoundingClientRect();
      return Math.max(
        name.scrollWidth - name.clientWidth,
        name.scrollHeight - name.clientHeight,
        tap.top - bounds.top,
        bounds.bottom - tap.bottom,
        tap.left - bounds.left,
        bounds.right - tap.right,
      );
    } finally {
      [numberText.nodeValue, winnerText.nodeValue] = original;
    }
  }, label);
  const size = page.viewportSize()!;
  expect
    .soft(overflow, `Round 12 with ${label} at ${size.width}×${size.height}`)
    .toBeLessThanOrEqual(1);
}

/** "Round 2 Movement" while the battle runs, however the bar draws it. */
export const phaseLine = async (page: Page): Promise<string> =>
  ((await battlePhase(page).textContent()) ?? '').replace(/\s+/g, ' ').trim();
export const battleAdvance = (page: Page): Locator =>
  page.getByTestId('sp-advance-phase-button');
/**
 * Only one of these can end an empty activation. Locators stay strict. Open
 * movement tools offer Hold Position in the place of Pass.
 */
export const declineActivation = (page: Page): Locator =>
  page.getByRole('button', {
    name: /^(Pass Activation|Hold Fire|Hold Position\b.*)$/,
  });

export async function openBattleObjective(page: Page): Promise<Locator> {
  await battleMenu(page).click();
  await page.getByRole('button', { name: 'Objective', exact: true }).click();
  const goal = page.getByTestId('battle-goal-full');
  await expect(goal).toBeVisible();
  return goal;
}

/** Only the root name changes when a live battle crosses the breakpoint. */
export async function expectBattleRoot(
  page: Page,
  wide = true,
): Promise<Locator> {
  const root = page.getByTestId(wide ? 'desktop-battle' : 'compact-battle');
  await expect(root).toBeVisible();
  await expect(page.locator('[data-battle-root]')).toHaveCount(1);
  await expect(
    page.getByTestId(wide ? 'compact-battle' : 'desktop-battle'),
  ).toHaveCount(0);
  await expect(
    page.locator('[data-testid^="desktop-"]:not([data-battle-root])'),
  ).toHaveCount(0);
  return root;
}

/**
 * What the moving unit has to do next, in `data-move-step`. A phone has it on
 * the button that opens the speeds. A wide board has no such button and says
 * it to a screen reader only.
 */
export const moveStep = (page: Page): Locator =>
  page.locator(
    '[data-testid="movement-step"], [data-testid="compact-orders"][data-move-step]',
  );

/** Only there while a wide board shows the speeds for the whole move. */
const standingSpeeds = (page: Page): Locator =>
  page.getByTestId('movement-step');

/**
 * A wide board shows the orders of the acting unit for the whole move.
 * Closing any other panel gives the scroll target back to those orders.
 * Everywhere else a button opens them.
 */
export async function openOrders(page: Page): Promise<Locator> {
  const panel = battlePanel(page);
  const opener = page.getByTestId('compact-orders');
  await expect(opener.or(standingSpeeds(page))).toBeAttached();
  if ((await panel.getAttribute('data-battle-panel')) !== 'orders') {
    if (await opener.count()) await opener.click();
    else await page.keyboard.press('Escape');
  }
  await expect(panel).toHaveAttribute('data-battle-panel', 'orders');
  return panel;
}

/**
 * Back to the board. A phone folds the orders away and focus returns to their
 * button. On a wide board there is nothing to close: Escape leaves the speeds
 * where they are.
 */
export async function leaveOrders(page: Page): Promise<void> {
  const panel = battlePanel(page);
  await expect(panel).toHaveAttribute('data-battle-panel', 'orders');
  const stands = (await standingSpeeds(page).count()) > 0;
  await page.keyboard.press('Escape');
  if (stands) {
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute('data-battle-panel', 'orders');
    return;
  }
  await expect(panel).toBeHidden();
  await expect(page.getByTestId('compact-orders')).toBeFocused();
}

/**
 * The route's price for the chosen speed, without opening anything: on the
 * chip beside the unit and on the speed button.
 */
export async function expectMovePrice(
  page: Page,
  mode: string,
  spent: number,
  capacity: number,
): Promise<void> {
  const chip = page
    .getByTestId('focused-movement-effects')
    .locator('[data-effect="route"]');
  await expect(chip).toBeInViewport({ ratio: 1 });
  await expect(chip).toHaveText(`${spent}/${capacity}`);
  await expect(chip).toHaveAttribute(
    'title',
    `${mode} ${spent} of ${capacity} MP`,
  );
  const speed = page.getByTestId('budget-option-' + mode.toLowerCase());
  await expect(speed).toBeInViewport({ ratio: 1 });
  await expect(speed).toHaveAttribute('aria-pressed', 'true');
  await expect(speed).toHaveAttribute(
    'title',
    new RegExp(`^${mode} · Up to ${capacity} MP · `),
  );
  await expect(speed).toHaveAccessibleDescription(
    new RegExp(`Route uses ${spent} of ${capacity} MP\\.`),
  );
}

/** Open the Battle menu and return the history button it reveals. */
export async function showEventLogToggle(page: Page): Promise<Locator> {
  const toggle = page.getByTestId('event-log-toggle');
  await expect(toggle).toBeHidden();
  await battleMenu(page).click();
  await expect(battlePanel(page)).toHaveAttribute('data-battle-panel', 'menu');
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await expect(toggle).toHaveAccessibleName('Event log');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  return toggle;
}

/** Concede a local interactive session through the explicit loss warning. */
export async function concedeLocalBattle(page: Page): Promise<void> {
  const menu = battleMenu(page);
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
  const panel = battlePanel(page);
  await expect(panel).toHaveAttribute('data-battle-panel', 'menu');
  const concede = panel.getByTestId('concede-button');
  await expect(concede).toBeEnabled();
  await concede.click();
  const review = panel.getByRole('group', { name: 'Concede Match?' });
  await expect(review.getByTestId('concede-confirm-text')).toContainText(
    'This cannot be undone.',
  );
  await expect(review.getByTestId('concede-cancel')).toBeFocused();
  await review.getByTestId('concede-confirm').click();
}

export async function openBattleDetails(
  page: Page,
  name: 'Campaign' | 'Match Details',
): Promise<void> {
  const panel = battlePanel(page);
  if ((await panel.getAttribute('data-battle-panel')) === 'details') return;
  // A new activation closes the menu, also between these two clicks.
  await expect(async () => {
    if ((await panel.getAttribute('data-battle-panel')) !== 'menu')
      await battleMenu(page).click({ timeout: 2_000 });
    await panel
      .getByRole('button', { name, exact: true })
      .click({ timeout: 2_000 });
    await expect(panel).toHaveAttribute('data-battle-panel', 'details', {
      timeout: 2_000,
    });
  }).toPass({ timeout: 15_000 });
}

/**
 * Nothing the player opened covers the board. During a move on a wide board
 * the speeds are the only remaining panel.
 */
export async function expectPanelClosed(page: Page): Promise<void> {
  const panel = battlePanel(page);
  await expect
    .poll(async () => {
      if (!(await panel.isVisible())) return 'closed';
      const shown = await panel.getAttribute('data-battle-panel');
      return shown === 'orders' && (await standingSpeeds(page).count())
        ? 'closed'
        : shown;
    })
    .toBe('closed');
}

export async function closeBattlePanel(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expectPanelClosed(page);
}

/** The same map actions are in the phone menu or the desktop rail. */
export async function mapTools(
  page: Page,
  section: 'View' | 'Terrain' | 'Targeting',
): Promise<Locator> {
  const trigger = page.getByTestId(
    section === 'View' ? 'compact-map' : 'compact-' + section.toLowerCase(),
  );
  const panel = battlePanel(page);
  if (await page.locator('[data-phone-battle]').isVisible()) {
    if ((await panel.getAttribute('data-map-section')) === section)
      return panel;
    if (!(await trigger.isVisible())) {
      if (await panel.isVisible()) await closeBattlePanel(page);
      await battleMenu(page).click();
    }
  }
  await expect(trigger).toBeVisible();
  if ((await trigger.getAttribute('aria-expanded')) !== 'true')
    await trigger.click();
  await expect(panel).toHaveAttribute('data-map-section', section);
  await expect(panel).toBeInViewport({ ratio: 1 });
  return panel;
}

/** The key to the movement bands, folded behind Map Key in the View tools. */
export async function openMovementKey(page: Page): Promise<Locator> {
  const view = await mapTools(page, 'View');
  const toggle = view.getByRole('button', { name: 'Map Key', exact: true });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true')
    await toggle.click();
  const key = view.getByTestId('mp-legend');
  await expect(key).toBeInViewport({ ratio: 1 });
  return key;
}

export async function reviewShots(page: Page): Promise<Locator> {
  const toggle = page.getByRole('button', {
    name: /^(Review \d+ shots?|Close Shots)$/,
  });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true')
    await toggle.click();
  await expect(toggle).toHaveAccessibleName('Close Shots');
  await expect(toggle).toHaveText('');
  const review = page.getByRole('region', {
    name: 'Shooting Results',
    exact: true,
  });
  await expect(review).toBeVisible();
  return review;
}

/** The two lines share one tap beside two full-size arrows. */
export async function expectCompactShot(shots: Locator) {
  const summary = shots.getByTestId('shot-summary');
  const reading = shots.getByTestId('shot-reading');
  await expect(summary).toHaveAttribute('aria-expanded', 'false');
  await expect(shots.getByTestId('shot-description')).toBeHidden();
  await expect(shots).toBeInViewport({ ratio: 1 });
  const pager = shots.getByRole('group', { name: 'Shot navigation' });
  await expect(pager).toHaveCSS('height', '44px');
  await expect(pager.getByRole('button')).toHaveCount(3);
  for (const button of await pager.getByRole('button').all()) {
    const box = (await button.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await expect(reading).toBeInViewport({ ratio: 1 });
  expect((await reading.boundingBox())!.height).toBeLessThanOrEqual(22);
  const cut = await reading.evaluate((line) =>
    [line, ...line.children]
      .filter(
        (el) =>
          el.scrollWidth > el.clientWidth + 1 ||
          el.scrollHeight > el.clientHeight + 1,
      )
      .map((el) => el.textContent),
  );
  expect(cut, 'Weapon, target, location and roll on one line').toEqual([]);
  await expect(reading).not.toContainText(/\b(hit|missed|arc|WHM-6R|BLR-1G)\b/);
}

export interface IBattleAimed {
  /** The first weapon ordered, and every one of them. */
  readonly id: string;
  readonly ids: readonly string[];
  readonly targetId: string;
  readonly fire: Locator;
}

/** Choose the nearest enemy in reach. Every weapon that reaches it is ordered
 * with it. Nothing is submitted until the caller clicks the Fire button. */
export async function aimWheelAtFirstTarget(page: Page): Promise<IBattleAimed> {
  const aim = await aimWheelIfTarget(page);
  expect(aim, 'an enemy in reach').not.toBeNull();
  return aim!;
}

/** The same, or null when no weapon reaches anybody from here. */
export async function aimWheelIfTarget(
  page: Page,
): Promise<IBattleAimed | null> {
  await confirmFacing(page);
  const fire = page.getByTestId('volley-fire-button');
  await expect(fire).toBeDisabled();
  const targets = await compareTargets(page);
  const target = targets.locator('[data-target-unit]').first();
  const noTargets = targets.getByText('No Valid Targets');
  await expect(target.or(noTargets)).toBeVisible();
  if (!(await target.isVisible())) return null;
  await expect(target).toHaveAccessibleName(
    /\d+ weapons? can reach \d+\+ \d+%$/,
  );
  const reach = await target.getAttribute('data-reach');
  const targetId = (await target.getAttribute('data-target-unit'))!;
  await target.click();
  await expect(page.getByTestId('compact-shot-modifiers')).toBeHidden();
  await page.getByTestId('shot-details').click();
  await expect(page.getByTestId('compact-shot-modifiers')).toBeVisible();
  await closeBattlePanel(page);
  await expect(page.getByTestId('attack-focused-target')).toHaveAttribute(
    'data-target-id',
    targetId,
  );
  await expect(page.getByTestId('compact-shot-results')).toBeHidden();
  await expect(fire).toBeEnabled();
  const ids = await orderedWeapons(page);
  // A prone 'Mech fires one arm, so not all that could reach need be ordered.
  expect(ids.length).toBeGreaterThan(0);
  expect(ids.length).toBeLessThanOrEqual(Number(reach));
  await expect(fire).toHaveText(String(ids.length));
  return { id: ids[0], ids, targetId, fire };
}

/** The weapons that the menu shows as aimed at the chosen enemy, in a local
 * battle or on a server. */
async function orderedWeapons(page: Page): Promise<readonly string[]> {
  return page
    .locator('[data-aimed-weapons]')
    .evaluateAll((rows) =>
      rows.flatMap((row) => row.getAttribute('data-aimed-weapons')!.split(' ')),
    );
}
