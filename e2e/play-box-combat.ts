import { expect, type Locator, type Page } from '@playwright/test';

import type { IMatchEvent } from './play-box-record';

import { openBattleRoster } from './helpers/battleRail';
import { plotGroundRoute } from './helpers/interactiveQuickSkirmish';
import {
  aimWheelIfTarget,
  battlePhase,
  declineActivation,
} from './helpers/sharedBattle';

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
    (await page.getByTestId('weapon-wheel-grip').isVisible())
  ) {
    const aim = await aimWheelIfTarget(page);
    if (aim) {
      console.log('Fire', aim.id, aim.targetId);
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
          '[data-testid^="physical-attack-declare-' + attack + '-"]:enabled',
        )
        .first();
      if (await declare.isVisible()) return declare;
    }
  }
  return fallback;
}

// Friendly units have a record sheet. The opponent inspector deliberately
// reports a condition band. The pointer trial inspects every loss too.
async function readRoster(page: Page, ids: string[], pointer: boolean) {
  const units: Record<string, string[]> = {};
  for (const id of ids) {
    const { rail, panel } = await openBattleRoster(page);
    const entry = rail.getByTestId('rail-unit-' + id);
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
      if (await band.isVisible()) {
        await expect(panel.getByTestId('location-armor-head')).toHaveCount(0);
        if (destroyed)
          await expect(
            panel.getByTestId('inspector-status-flags'),
          ).toContainText('Destroyed');
        units[id] = [await band.innerText()];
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
  const units = rows[0].payload.units as {
    id: string;
    armorByLocation: Record<string, number>;
    structureByLocation: Record<string, number>;
  }[];
  const ids = units.map((unit) => unit.id);
  expect(new Set(ids).size).toBe(6);
  const views = await Promise.all(
    players.map((p) => readRoster(p, ids, pointer)),
  );
  expect(views).toHaveLength(3);
  for (const view of views) expect(Object.keys(view)).toEqual(ids);
  expect(views[1]).toEqual(views[0]);
  for (const unit of units) {
    const { id } = unit;
    const history = rows.filter((e) => e.payload?.unitId === id);
    const destroyed = history.some((e) => e.type === 'unit_destroyed');
    for (const view of views)
      expect(view[id][0] === 'destroyed').toBe(destroyed);
    if (destroyed && !pointer) continue;
    // Compare the displayed current values to recorded post-event totals.
    // No rerolls or client-side combat resolution.
    const sheets = views
      .map((view) => view[id])
      .filter((lines) => lines.some((line) => line.startsWith('heat-value=')));
    expect(sheets.length, id).toBeGreaterThan(0);
    const heat =
      history.findLast(
        (e) => e.type === 'heat_generated' || e.type === 'heat_dissipated',
      )?.payload.newTotal ?? 0;
    for (const sheet of sheets) {
      expect(sheet).toContain('heat-value=' + heat);
      for (const [kind, initial] of [
        ['armor', unit.armorByLocation],
        ['structure', unit.structureByLocation],
      ] as const) {
        for (const [location, points] of Object.entries(initial)) {
          const last = history.findLast(
            (e) =>
              e.type === 'damage_applied' && e.payload.location === location,
          );
          const left = last?.payload[kind + 'Remaining'] ?? points;
          const key = 'location-' + kind + '-' + location + '=';
          const cell = sheet.find((line) => line.startsWith(key));
          expect(cell?.slice(key.length).split('/')[0], id + ' ' + key).toBe(
            String(left),
          );
        }
      }
    }
  }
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
