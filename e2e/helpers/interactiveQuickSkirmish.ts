/** Shared UI setup for command, movement and targeting journeys.
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { expect, type Page } from '@playwright/test';

import { makeAdvanceFixturePhase } from './advanceFixturePhase';

export async function startInteractiveQuickSkirmish(
  page: Page,
  unitNames: readonly (RegExp | { readonly stock: string })[] = [
    /Atlas AS7-D/i,
    /Marauder MAD-3R/i,
  ],
  seed?: number,
  beforeLaunch?: (page: Page) => Promise<void>,
): Promise<void> {
  // The engine seed only selects combat dice. Scenario generation reads the
  // clock for terrain, forces and deployment. Keep both repeatable in tests.
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
  await page.goto(
    '/gameplay/quick' + (seed === undefined ? '' : '?seed=' + seed),
    { waitUntil: 'domcontentloaded', timeout: 90_000 },
  );
  await expect(page).toHaveURL(/\/gameplay\/quick/);

  const startQuickGame = page.getByRole('button', {
    name: /start quick game/i,
  });
  const selectUnits = page.getByRole('heading', { name: /select your units/i });
  await expect(startQuickGame.or(selectUnits)).toBeVisible({ timeout: 30_000 });
  if (await startQuickGame.isVisible()) await startQuickGame.click();
  await expect(selectUnits).toBeVisible({ timeout: 30_000 });
  for (const name of unitNames) {
    if (name instanceof RegExp) {
      await page.getByRole('button', { name }).click();
      continue;
    }
    await page.getByRole('button', { name: 'Browse 3D models' }).click();
    await page
      .getByRole('searchbox', { name: 'Search 3D units' })
      .fill(name.stock);
    await page
      .getByRole('button', { name: 'Add ' + name.stock, exact: true })
      .click();
    await expect(
      page.getByRole('combobox', {
        name: 'Pilot skill for ' + name.stock,
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Show starter units' }).click();
  }
  await page.getByTestId('next-step-btn').click();

  await expect(
    page.getByRole('heading', { name: /configure scenario/i }),
  ).toBeVisible();
  await page.getByTestId('generate-scenario-btn').click();
  await expect(page.getByTestId('interactive-skirmish-btn')).toBeEnabled({
    timeout: 20_000,
  });
  await beforeLaunch?.(page);
  await page.getByTestId('interactive-skirmish-btn').click();

  await page.waitForURL(/\/gameplay\/games\/[^/?]+$/, { timeout: 90_000 });
  await expect(page.getByTestId('game-session')).toBeVisible({
    timeout: 20_000,
  });
  await expect(
    page
      .getByTestId('tactical-action-dock')
      .filter({ visible: true })
      .or(page.locator('[data-battle-root]')),
  ).toBeVisible();
}

/** A read-only snapshot. Opening UI must never change an actor or issue an order. */
export async function readBattleDraft(page: Page) {
  return page.evaluate(() => {
    const state = window.__ZUSTAND_STORES__!.gameplay.getState();
    return {
      actor: state.ui.selectedUnitId,
      target: state.ui.targetUnitId,
      items: state.movementIntent.items,
      attack: state.attackIntent,
      events: state.session?.events.length,
    };
  });
}

/** Select a real destination through the visible board after its camera settles.
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 */
export async function plotGroundRoute(
  page: Page,
  pointer: 'touch' | 'mouse',
  id?: string,
) {
  const handle = await page.waitForFunction(
    (target) => {
      const options = document.querySelectorAll(
        '[data-reachable="true"][data-movement-option-costs*="walk:"]',
      );
      for (const cell of options) {
        if (target && cell.getAttribute('data-testid') !== target) continue;
        const costs = cell.getAttribute('data-movement-option-costs') ?? '';
        if (!/walk:[1-9]/.test(costs) || !costs.includes('run:')) continue;
        const rect = cell.getBoundingClientRect();
        const x = rect.left + rect.width / 2,
          y = rect.top + rect.height / 2;
        if (cell.contains(document.elementFromPoint(x, y))) return { x, y };
      }
      return null;
    },
    id,
    { timeout: 9000 },
  );
  const point = await handle.jsonValue();
  await handle.dispose();
  if (!point) throw new Error('No exposed walk and run destination');
  if (pointer === 'touch') await page.touchscreen.tap(point.x, point.y);
  else {
    await page.mouse.click(point.x, point.y);
    await page.mouse.move(1, 1);
  }
}

/** A human can go first after winning. An automated winner defers.
 * @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
 */
export async function beginPlayerMovement(page: Page) {
  const advance = page.getByTestId('sp-advance-phase-button');
  await expect(advance).toContainText('Roll initiative');
  await advance.click();
  const choose = page.getByRole('button', { name: 'Go first', exact: true });
  const shared = await page.locator('[data-battle-root]').isVisible();
  const moving = page
    .getByTestId(shared ? 'compact-status' : 'phase-name')
    .filter({ hasText: 'Movement' });
  await expect(choose.or(moving)).toBeVisible();
  if (await choose.isVisible()) await choose.click();
  await expect(moving).toBeVisible();
  if (shared) await expect(page.getByTestId('compact-orders')).toBeEnabled();
  else
    await expect(
      page.getByRole('button', { name: 'Pass activation', exact: true }),
    ).toBeEnabled();
  return page.evaluate(() => {
    const session = window.__ZUSTAND_STORES__?.gameplay.getState().session;
    if (!session || session.currentState.firstMover !== 'player')
      throw new Error('Expected the player to lead movement');
    return { sessionId: session.id, eventCount: session.events.length };
  });
}

export async function completePhase(page: Page, name: string) {
  await expect(page.getByTestId('sp-advance-phase-button')).toContainText(name);
  await expect(page.getByTestId('sp-advance-phase-button')).toBeEnabled();
  await page.getByTestId('sp-advance-phase-button').click();
  await page
    .getByRole('button', { name: 'Confirm ' + name, exact: true })
    .click();
}

/** Preserve starting positions for composer layout and targeting fixtures.
 * Pass every unit through the same engine method as an explicit pass.
 */
export async function holdAllForShooting(page: Page): Promise<void> {
  await beginPlayerMovement(page);
  // Hold everyone in place using the host, then use the live phase control
  // so the store exits movement and starts a fresh shooting selection.
  await page.evaluate(makeAdvanceFixturePhase(), 'pass-only' as const);
  await completePhase(page, 'Lock movement');
  await expect(page.getByTestId('phase-name')).toHaveText('Shooting');
}

/** Close the lead units through public host commands and stop in melee.
 * `contact: 'run'` makes the player's last one-hex step into contact a Run,
 * after the enemy has finished moving, so the engine opens early melee for
 * a charge. The setup stops before that window resolves.
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 */
export async function preparePhysicalLayout(
  page: Page,
  contact: 'walk' | 'run' = 'walk',
): Promise<{ player: string; enemy: string }> {
  await startInteractiveQuickSkirmish(page, [/Atlas AS7-D/i], 42);
  await beginPlayerMovement(page);
  const advance = await page.evaluateHandle(makeAdvanceFixturePhase);
  try {
    return await page.evaluate(
      ({ next, contact }) => {
        const gameplay = window.__ZUSTAND_STORES__?.gameplay;
        const host = gameplay?.getState().interactiveSession;
        if (!gameplay || !host) throw new Error('Missing interactive host');
        const lead = (side: string) =>
          host.getSession().units.find((u) => u.side === side)!.id;
        const player = lead('player');
        const enemy = lead('opponent');
        // Walk the two lead units down their common deployment column. No
        // artificial state edits, bypass of pending activations or free attacks.
        const distance = () =>
          host.getState().units[player].position.r -
          host.getState().units[enemy].position.r;
        const ran = contact === 'run';
        for (let round = 0; round < 8; round++) {
          if (host.getState().phase !== 'movement')
            throw new Error('Expected a movement phase');
          let charged = false;
          for (const _unit of host.getSession().units) {
            const actor = host.getActiveUnitId();
            if (!actor) break;
            // In run mode the enemy stops two hexes out so the player makes
            // the final step and the target has completed its movement.
            const gap = ran && actor === enemy ? 2 : 1;
            if (distance() <= gap || (actor !== player && actor !== enemy)) {
              host.passActivation(actor);
              continue;
            }
            const step = ran && actor === player && distance() === 2;
            const unit = host.getState().units[actor];
            const to = {
              q: unit.position.q,
              r: unit.position.r + (actor === player ? -1 : 1),
            };
            host.applyMovement(
              actor,
              to,
              unit.facing,
              (step ? 'run' : 'walk') as Parameters<
                typeof host.applyMovement
              >[3],
            );
            if (host.getActiveUnitId() === actor)
              throw new Error(
                (step ? 'Run' : 'Walk') +
                  ' rejected ' +
                  JSON.stringify(host.getSession().events.at(-1)?.payload),
              );
            charged ||= step;
          }
          if (charged) {
            next(); // Movement to early melee
            const entry = host
              .getSession()
              .events.filter((e) => e.type === 'phase_changed')
              .at(-1)?.payload as
              | { fromPhase?: string; toPhase?: string }
              | undefined;
            if (
              host.getState().phase !== 'physical_attack' ||
              entry?.fromPhase !== 'movement'
            )
              throw new Error('Expected early melee ' + JSON.stringify(entry));
            if (host.getActiveUnitId() !== player)
              throw new Error('Expected the running player to act first');
            gameplay.getState().selectUnit(player);
            return { player, enemy };
          }
          next(); // Movement to shooting
          next(); // Shooting to regular melee
          if (host.getState().phase !== 'physical_attack')
            throw new Error('Expected a melee phase');
          if (host.getActiveUnitId() === player) {
            gameplay.getState().selectUnit(player);
            return { player, enemy };
          }
          next(); // Melee to heat
          next(); // Heat to end
          next(); // End to initiative
          next(); // Roll and choose player first
        }
        throw new Error('Player never reached adjacent melee');
      },
      { next: advance, contact },
    );
  } finally {
    await advance.dispose();
  }
}
