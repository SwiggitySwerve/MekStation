/** Hosted movement planning on the active seat: mode list, a real map
 * destination and the commit check's MP budget per mode, without ordering.
 */
import { expect, type Page } from '@playwright/test';

import { plotGroundRoute } from './interactiveQuickSkirmish';

/**
 * Unit ids of the 'Mechs the live match picks, and their stock MP.
 * Both units' catalog files (public/data/units/battlemechs: Warhammer WHM-6R,
 * BattleMaster BLR-1G) say walk 4 and jump 0. Neither has MASC or a
 * supercharger, so MegaMek 48fcb2f64 Entity.java:4016 gives run
 * ceil(1.5 x walk) = 6. Turn one carries no heat, so these are the budgets.
 */
const ACTORS = {
  warhammer: { unitId: 'player-1-warhammer-whm-6r', walk: 4, run: 6 },
  battlemaster: { unitId: 'opponent-1-battlemaster-blr-1g', walk: 4, run: 6 },
} as const;

export interface IHostedMovementBudget {
  /** `hex-q-r` test id of the previewed destination. */
  readonly destination: string;
  readonly walk: { readonly used: number; readonly budget: number };
  readonly run: { readonly used: number; readonly budget: number };
}

/** Cheapest walk destination whose cell centre is not covered on screen. */
function cheapestExposedWalkHex(): string | null {
  let best: { id: string; cost: number } | null = null;
  const cells = document.querySelectorAll(
    '[data-reachable="true"][data-movement-option-costs]',
  );
  for (const cell of cells) {
    // Hosted cells merge run and walk into one option list per hex.
    const costs = cell.getAttribute('data-movement-option-costs') ?? '';
    const states = cell.getAttribute('data-movement-option-states') ?? '';
    const walk = /(?:^|\|)walk:(\d+)/.exec(costs);
    if (!walk || !/(?:^|\|)run:\d+/.test(costs)) continue;
    if (!/walk:reachable/.test(states) || !/run:reachable/.test(states))
      continue;
    const cost = Number(walk[1]);
    if (cost < 1 || (best && best.cost <= cost)) continue;
    const rect = cell.getBoundingClientRect();
    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    if (!cell.contains(hit)) continue;
    best = { id: cell.getAttribute('data-testid') ?? '', cost };
  }
  return best?.id || null;
}

export async function plotHostedWalk(
  page: Page,
  pointer: 'mouse' | 'touch' = 'mouse',
): Promise<string> {
  const handle = await page.waitForFunction(cheapestExposedWalkHex, null, {
    timeout: 9000,
  });
  const destination = (await handle.jsonValue()) as string;
  await handle.dispose();

  await plotGroundRoute(page, pointer, destination);
  const orders = page.getByTestId('compact-orders');
  if (
    (await orders.isVisible()) &&
    !(await page.getByTestId('budget-option-walk').isVisible())
  )
    await orders.click();
  const walk = page.getByTestId('budget-option-walk');
  if (pointer === 'touch') await walk.tap();
  else await walk.click();
  await expect(walk).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('waypoint-route-total')).toHaveAttribute(
    'data-route-total-mode',
    'walk',
  );
  await expect(page.getByTestId('movement-lock-in-btn')).toBeEnabled();
  return destination;
}

async function previewBudget(page: Page, mode: 'walk' | 'run', budget: number) {
  const option = page.getByTestId('budget-option-' + mode);
  await expect(option).toHaveAccessibleName(
    new RegExp(mode + ' budget ' + budget + ' MP', 'i'),
  );
  await option.click();
  await expect(option).toHaveAttribute('aria-pressed', 'true');
  const total = page.getByTestId('waypoint-route-total');
  await expect(total).toHaveAttribute('data-route-total-mode', mode);
  const used = Number(await total.getAttribute('data-route-total-mp'));
  expect(used).toBeGreaterThanOrEqual(1);
  expect(used).toBeLessThanOrEqual(budget);
  await expect(option).toContainText(used + ' of ' + budget + ' MP');
  return { used, budget };
}

export async function removeHostedLeg(page: Page): Promise<void> {
  const marker = page.locator('[data-waypoint-interactive="true"]');
  await expect(marker).toBeVisible();
  await marker.press('Enter');
  await expect(marker).toHaveCount(0);
  await expect(page.getByTestId('waypoint-route-total')).toHaveCount(0);
  await expect(page.getByTestId('movement-lock-in-btn')).toHaveAccessibleName(
    /Hold position/,
  );
}

/** Read the actual cost with each mode selected, then remove the leg without submitting it. */
export async function checkHostedMovementBudget(
  page: Page,
  actor: 'warhammer' | 'battlemaster',
): Promise<IHostedMovementBudget> {
  const { unitId, walk, run } = ACTORS[actor];
  await expect(page.getByTestId('unit-token-' + unitId)).toBeVisible();
  const destination = await plotHostedWalk(page);
  const walkBudget = await previewBudget(page, 'walk', walk);
  const runBudget = await previewBudget(page, 'run', run);
  await expect(page.getByTestId('budget-option-jump')).toHaveCount(0);
  await removeHostedLeg(page);
  return { destination, walk: walkBudget, run: runBudget };
}
