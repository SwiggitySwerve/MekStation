/** Hosted movement planning on the active seat: mode list, a real map
 * destination and the commit check's MP budget per mode, without ordering.
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
import { expect, type Page } from '@playwright/test';

import { plotGroundRoute } from './interactiveQuickSkirmish';

/** Unit ids the 1v1 lobby roster assigns, and their stock MP.
 * Local data: walk at public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json:50
 * and 3-succession-wars/standard/Marauder MAD-3R.json:50, both jump 0 (:51).
 * Pinned sources (goalPins in config/reference-policy/derivation.json):
 * - mm-data 50f7efef data/mekfiles/meks/3039u/Atlas AS7-D.mtf: mass:100 (:38),
 *   engine:300 Fusion Engine (:39), myomer:Standard (:41), walk mp:3 (:44),
 *   jump mp:0 (:45). Marauder MAD-3R.mtf in the same folder: mass:75 (:38),
 *   engine:300 Fusion Engine (:39), myomer:Standard (:41), walk mp:4 (:44),
 *   jump mp:0 (:45).
 * - MegaMek 48fcb2f64 megamek/src/megamek/common/loaders/MtfFile.java: jump MP
 *   is read from the file (:364); the walk mp line is skipped (:1722-1723) and
 *   the engine is built from its rating (:398, :403). Mek.java:1711 then sets
 *   walk to calculateWalk(), rating / tonnage (:1733): 300/100 = 3, 300/75 = 4.
 * - Run: neither unit has MASC or a supercharger, so Mek.java:1758 defers to
 *   Entity.java:4016, ceil(1.5 x walk): Atlas 5, Marauder 6. Both carry
 *   armor:Standard(Inner Sphere) (.mtf:47), so the hardened-armor reduction
 *   at Mek.java:1761 is zero (Mek.java:6670).
 * Turn one carries no heat, so these are the budgets.
 */
const ACTORS = {
  atlas: { unitId: 'player-1-atlas-as7-d', walk: 3, run: 5 },
  marauder: { unitId: 'opponent-1-marauder-mad-3r', walk: 4, run: 6 },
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
  actor: 'atlas' | 'marauder',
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
