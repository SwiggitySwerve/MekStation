import { expect, type Locator, type Page } from '@playwright/test';

import type { IMatchEvent } from './play-box-record';

import { recordedRoster } from '../scripts/e2e/play-box-sheets';
import { findRosterUnit } from './helpers/battleRail';
import { openBattleRoster } from './helpers/battleRail';
import { plotGroundRoute } from './helpers/interactiveQuickSkirmish';
import {
  aimWheelIfTarget,
  battlePhase,
  declineActivation,
} from './helpers/sharedBattle';

export function openingWalkPending(
  rows: readonly Pick<IMatchEvent, 'type' | 'payload'>[],
): boolean {
  // Only the phone walks into melee range. Alpha may have held first.
  return !rows.some(
    (event) =>
      event.type === 'movement_declared' &&
      event.payload.movementType === 'walk',
  );
}

export async function combatOrder(
  page: Page,
  fallback: Locator,
  walk: boolean,
) {
  const phase = await battlePhase(page).innerText();
  if (!(await declineActivation(page).isVisible())) return fallback;
  if (walk && phase.includes('Movement')) {
    await page.keyboard.press('Escape');
    const destination = 'hex--2-3';
    await plotGroundRoute(page, 'touch', destination);
    const walk = page.getByTestId('budget-option-walk');
    if (!(await walk.isVisible()))
      await page.getByTestId('compact-orders').tap();
    await walk.tap();
    console.log('Walk to', destination);
    return page.getByTestId('movement-lock-in-btn');
  }
  if (
    phase.includes('Shooting') &&
    (await page.getByTestId('attack-intent-composer').isVisible())
  ) {
    const aim = await aimWheelIfTarget(page);
    if (aim) {
      console.log('Fire', aim.ids, aim.targetId);
      return aim.fire;
    }
  }
  if (phase.includes('Melee')) {
    const orders = page.getByTestId('compact-orders');
    if (
      (await orders.isVisible()) &&
      !(await page.getByTestId('compact-panel').isVisible())
    )
      await orders.click();
    const target = page
      .getByTestId('physical-attack-target-list')
      .getByRole('radio')
      .first();
    if (await target.isVisible()) await target.click();
    for (const attack of ['kick', 'punch']) {
      const declare = page
        .locator(
          '[data-testid^="physical-attack-preview-toggle-' +
            attack +
            '-"]:enabled',
        )
        .first();
      if (await declare.isVisible()) {
        await declare.click();
        return page.getByTestId('physical-forecast-confirm-button');
      }
    }
  }
  return fallback;
}

// Friendly units have a record sheet. The opponent inspector deliberately
// reports a condition band for survivors and only the loss for wrecks.
async function readRoster(page: Page, ids: string[], pointer: boolean) {
  const units: Record<string, string[]> = {};
  for (const id of ids) {
    const { rail, panel } = await openBattleRoster(page);
    const entry = await findRosterUnit(rail, id);
    const destroyed = (await entry.getAttribute('data-status')) === 'destroyed';
    if (destroyed && !pointer) {
      units[id] = ['destroyed'];
    } else {
      const hit = await entry.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        const target = document.elementFromPoint(
          rect.x + rect.width / 2,
          rect.y + rect.height / 2,
        );
        return node.contains(target) ? null : target?.outerHTML.slice(0, 150);
      });
      if (hit)
        console.log('Roster center covered', id, page.viewportSize(), hit);
      if (pointer) await entry.click({ timeout: 5000 });
      else await entry.press('Enter');
      if ((await panel.getAttribute('data-battle-panel')) !== 'unit') {
        const inspect = page.getByTestId('compact-unit');
        if (!(await inspect.isVisible()))
          await page.getByTestId('compact-focus').click();
        await inspect.click();
      }
      await expect(panel).toHaveAttribute('data-battle-panel', 'unit');
      const band = panel.getByTestId('inspector-damage-band');
      if (await panel.getByTestId('inspector-target').isVisible()) {
        await expect(
          panel.locator(
            '[data-testid^="location-armor-"], [data-testid^="location-structure-"], [data-testid="heat-value"], [data-testid="inspector-armor"], [data-testid="inspector-structure"], [data-testid="inspector-heat"]',
          ),
        ).toHaveCount(0);
        if (destroyed) {
          await expect(panel.getByTestId('inspector-status-flags')).toHaveText(
            'Destroyed',
          );
          await expect(band).toHaveCount(0);
          units[id] = [];
        } else {
          await expect(band).toBeVisible();
          units[id] = [await band.innerText()];
        }
      } else {
        if (destroyed)
          await expect(
            panel.getByTestId('record-sheet-destroyed'),
          ).toBeVisible();
        const fields = panel.locator(
          '[data-testid^="location-armor-"], [data-testid^="location-structure-"], [data-testid="heat-value"]',
        );
        await expect(panel.getByTestId('heat-value')).toBeVisible();
        await expect(panel.getByTestId('location-armor-head')).toBeVisible();
        await expect(
          panel.getByTestId('location-structure-head'),
        ).toBeVisible();
        units[id] = await fields.evaluateAll((nodes) =>
          nodes
            .map((n) => n.getAttribute('data-testid') + '=' + n.textContent)
            .sort(),
        );
      }
      if (destroyed) units[id].unshift('destroyed');
    }
    console.log('Roster', id, units[id]);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  }
  return units;
}

export async function verifySheets(
  players: Page[],
  rows: IMatchEvent[],
  pointer: boolean,
  combat: boolean,
) {
  const ids = (rows[0].payload.units as { id: string }[]).map(
    (unit) => unit.id,
  );
  expect(ids).toHaveLength(6);
  const views = await Promise.all(
    players.map((p) => readRoster(p, ids, pointer)),
  );
  verifyRosterViews(rows, views, pointer);
  console.log('PROOF roster, damage and heat', views);
  if (combat) {
    const counts = Object.fromEntries(
      [
        'movement_declared',
        'attack_resolved',
        'physical_attack_resolved',
        'damage_applied',
        'heat_generated',
        'heat_dissipated',
        'unit_destroyed',
      ].map((type) => [type, rows.filter((e) => e.type === type).length]),
    );
    console.log('PROOF combat', counts);
    for (const [type, count] of Object.entries(counts))
      if (type !== 'unit_destroyed') expect(count, type).toBeGreaterThan(0);
  }
}

export function verifyRosterViews(
  rows: IMatchEvent[],
  views: Record<string, string[]>[],
  pointer: boolean,
): void {
  const expected = recordedRoster(rows);
  const ids = Object.keys(expected);
  expect(views).toHaveLength(3);
  for (const view of views) expect(Object.keys(view)).toEqual(ids);
  expect(views[1]).toEqual(views[0]);
  for (const id of ids) {
    const history = rows.filter((e) => e.payload?.unitId === id);
    const destroyed = history.some((e) => e.type === 'unit_destroyed');
    for (const view of views)
      expect(view[id][0] === 'destroyed').toBe(destroyed);
    if (destroyed && !pointer) continue;
    // Host and first guest are Alpha. The phone controls Bravo.
    const seats = ['player', 'player', 'opponent'];
    const heat =
      history.findLast(
        (e) => e.type === 'heat_generated' || e.type === 'heat_dissipated',
      )?.payload.newTotal ?? 0;
    const flags = destroyed ? ['destroyed'] : [];
    for (const [index, seat] of seats.entries()) {
      const value = expected[id];
      const wanted =
        seat === value.side
          ? ['heat-value=' + heat, ...value.cells]
          : destroyed
            ? []
            : [value.band];
      expect(views[index][id], id + ' on ' + seat).toEqual([
        ...flags,
        ...wanted,
      ]);
    }
  }
}
