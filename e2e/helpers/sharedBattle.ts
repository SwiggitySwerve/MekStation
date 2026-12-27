/** Exercise the controls shared by local, campaign and hosted battles.
 */
import { expect, type Locator, type Page } from '@playwright/test';

export const battlePanel = (page: Page): Locator =>
  page.getByTestId('compact-panel');
export const battleMenu = (page: Page): Locator =>
  page.getByTestId('compact-menu');
export const battlePhase = (page: Page): Locator =>
  page.getByTestId('compact-status');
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

export async function openOrders(page: Page): Promise<Locator> {
  const panel = battlePanel(page);
  if ((await panel.getAttribute('data-battle-panel')) !== 'orders')
    await page.getByTestId('compact-orders').click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'orders');
  return panel;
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

export async function closeBattlePanel(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(battlePanel(page)).toBeHidden();
}

/** Switch groups through the visible rail without moving the camera. */
export async function mapTools(
  page: Page,
  section: 'View' | 'Terrain' | 'Targeting',
): Promise<Locator> {
  const trigger = page.getByTestId(
    section === 'View' ? 'compact-map' : 'compact-' + section.toLowerCase(),
  );
  const panel = battlePanel(page);
  await expect(trigger).toBeVisible();
  if ((await trigger.getAttribute('aria-expanded')) !== 'true')
    await trigger.click();
  await expect(panel).toHaveAttribute('data-map-section', section);
  await expect(panel).toBeInViewport({ ratio: 1 });
  return panel;
}

export async function reviewShots(page: Page): Promise<Locator> {
  const open = page.getByRole('button', { name: /Review \d+ shots/ });
  await expect(open).toBeVisible();
  if ((await open.getAttribute('aria-expanded')) !== 'true') await open.click();
  const review = page.getByRole('region', {
    name: 'Shooting Results',
    exact: true,
  });
  await expect(review).toBeVisible();
  return review;
}

/** Use the selected ready mount and a real, reachable target. Nothing
 * is submitted until the caller clicks the explicit Fire button. */
export async function aimWheelAtFirstTarget(
  page: Page,
): Promise<{ id: string; targetId: string | null; fire: Locator }> {
  const aim = await aimWheelIfTarget(page);
  expect(aim, 'a target for the weapon').not.toBeNull();
  return aim!;
}

/** The same, or null when the weapon reaches nobody from here. */
export async function aimWheelIfTarget(
  page: Page,
): Promise<{ id: string; targetId: string | null; fire: Locator } | null> {
  const wheel = page.getByTestId('weapon-wheel-grip');
  const fire = page.getByTestId('volley-fire-button');
  await expect(wheel).toBeVisible();
  await expect(fire).toBeDisabled();
  await wheel.click();
  const mount = page.locator(
    'button[data-current][data-testid^="weapon-toggle-"]',
  );
  const id = (await mount.getAttribute('data-testid'))!.slice(
    'weapon-toggle-'.length,
  );
  await mount.click();
  const targets = page.getByTestId('compact-targets');
  const target = targets.getByRole('button').first();
  await expect(target.or(targets.getByText(/^No targets for/))).toBeVisible();
  if (!(await target.isVisible())) return null;
  await expect(target).toHaveAccessibleName(/\d+\+.*\d+%/);
  const targetId = await target.getAttribute('data-target-unit');
  await target.click();
  await expect(page.getByTestId('compact-shot-modifiers')).toBeVisible();
  await expect(page.getByTestId('attack-focused-target')).toHaveAttribute(
    'data-target-id',
    targetId!,
  );
  await expect(page.getByTestId('compact-shot-results')).toBeHidden();
  await expect(fire).toHaveText('Fire 1');
  await expect(fire).toBeEnabled();
  return { id, targetId, fire };
}
