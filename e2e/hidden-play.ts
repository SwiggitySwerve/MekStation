/**
 * Six units in a five-round hosted game. Run with hidden-play.sh after
 * building with the E2E flags. Uses the shared play-box network harness.
 * @spec packages/engine/src/lib/battle-session/fogView/FogView.RULES.md
 */
import { expect, type Page } from '@playwright/test';

import type { IMatchEvent } from './play-box-record';

import { plotGroundRoute } from './helpers/interactiveQuickSkirmish';
import { aimWheelIfTarget, battlePhase } from './helpers/sharedBattle';
import { nextOrder } from './play-box-orders';

const alpha = ['player-1', 'player-2', 'player-3', 'player-4'];
const bravo = ['opponent-1', 'opponent-2'];
const token = (p: Page, id: string) => p.getByTestId('unit-token-' + id);

// The host's pair withdraws while Robin's pair keeps both enemies in view.
// Check each visible token against the owning side's displayed map hex.
async function checkBoard(host: Page, game: Page, phone: Page, round: number) {
  for (const id of [...alpha, ...bravo]) {
    const owner = bravo.includes(id) ? phone : host;
    const hex = await token(owner, id).getAttribute('data-token-map-position');
    expect(hex).toMatch(/^-?\d+,-?\d+$/);
    for (const page of [host, game, phone]) {
      const drawing = token(page, id);
      if (round === 4 && page === phone && alpha.slice(0, 2).includes(id)) {
        await expect(
          page.locator(
            '[data-testid="unit-token-' + id + '"][data-fog-status="visible"]',
          ),
        ).toHaveCount(0);
        continue;
      }
      await expect(drawing).toBeVisible();
      await expect(drawing).toHaveAttribute('data-fog-status', 'visible');
      await expect(drawing).toHaveAttribute('data-token-map-position', hex!);
    }
  }
  console.log('Board checked', round);
}

export async function playHidden(players: Page[], record: () => IMatchEvent[]) {
  const [host, game, phone] = players;
  for (const page of players) {
    const friendly = page === phone ? bravo : alpha;
    for (const id of friendly) await expect(token(page, id)).toBeVisible();
    await expect(page.locator('[data-testid^="unit-token-"]')).toHaveCount(
      friendly.length,
    );
  }
  const checked = new Set<number>();
  console.log('Opening formation verified');
  let reloaded = false;
  for (let step = 0; step < 350; step++) {
    const before = record();
    if (before.at(-1)?.type === 'game_ended') break;

    const phase = (await battlePhase(host).innerText()).split('\n')[0];
    const round = Number(phase.match(/Round (\d+)/)?.[1]);
    // One side can display the phase lock while the other still owes orders.
    const pending =
      /Movement|Shooting/.test(phase) &&
      (
        await Promise.all(
          players.map((p) => p.getByTestId('compact-pending').isVisible()),
        )
      ).some(Boolean);
    const next = await nextOrder(players, pending);
    if (!next) continue;
    const { action, actor, choosing } = next;
    if ((await battlePhase(host).innerText()).split('\n')[0] !== phase)
      continue;
    const label = await action.evaluateAll((nodes) => nodes[0]?.textContent);
    if (label == null) continue;
    // Revealing a contact may offset a completed activation in the count.
    // Wait for this particular unit to stop acting.
    const active = choosing
      ? await actor
          .locator('[data-testid^="unit-active-marker-"]')
          .first()
          .getAttribute('data-testid', { timeout: 3000 })
      : null;
    const roll = !choosing && label.includes('Roll Initiative');
    console.log(phase, players.indexOf(actor), choosing ? 'order' : 'advance');
    if (phase.includes('Shooting') && !choosing) {
      await checkBoard(host, game, phone, round);
      checked.add(round);
    }
    if (
      choosing &&
      actor !== phone &&
      phase.includes('Movement') &&
      (round <= 2 || actor === host)
    ) {
      await move(actor, round === 3 || round === 4);
    } else if (
      phase.includes('Shooting') &&
      choosing &&
      (await actor.getByTestId('weapon-wheel-grip').isVisible())
    ) {
      const aim = await aimWheelIfTarget(actor);
      if (aim) {
        await expect(token(actor, aim.targetId!)).toBeVisible();
        console.log('Firing', aim.targetId);
        await aim.fire.click();
      } else await action.click();
    } else await action.click();
    await expect
      .poll(() => record().length, { timeout: 10000 })
      .toBeGreaterThan(before.length);
    if (roll) await expect(action).toBeHidden({ timeout: 15000 });
    if (!choosing && !roll)
      await expect(battlePhase(host)).not.toContainText(phase, {
        timeout: 15000,
      });
    if (active)
      await expect(actor.getByTestId(active)).toHaveCount(0, {
        timeout: 15000,
      });

    if (
      !reloaded &&
      round === 2 &&
      phase.includes('Movement') &&
      actor === game
    ) {
      await game.reload();
      await expect(token(game, 'player-3')).toBeVisible({ timeout: 30000 });
      console.log('Reloaded');
      reloaded = true;
    }
  }
  const rows = record();
  expect(rows.at(-1)?.type).toBe('game_ended');
  expect(reloaded).toBe(true);
  expect([...checked]).toEqual([1, 2, 3, 4, 5]);
  const shots = rows.filter((e) => e.type === 'attack_resolved');
  const hits = shots.filter((e) => e.payload.hit);
  console.log('Shots', shots.length, 'hits', hits.length);
  expect(hits.length).toBeGreaterThan(0);
  expect(rows.some((e) => e.type === 'damage_applied')).toBe(true);
}
async function move(page: Page, retreat: boolean) {
  const cells = page.locator(
    '[data-reachable="true"][data-movement-option-states*="walk:reachable"]',
  );
  await expect(cells.first()).toBeAttached();
  const id = await cells.evaluateAll(
    (nodes, back) =>
      nodes
        .flatMap((node) => {
          const match = /^hex-(-?\d+)-(-?\d+)$/.exec(
            node.getAttribute('data-testid') ?? '',
          );
          const rect = node.getBoundingClientRect();
          if (
            !match ||
            !node.contains(
              document.elementFromPoint(
                rect.x + rect.width / 2,
                rect.y + rect.height / 2,
              ),
            ) ||
            !/walk:[1-9]/.test(
              node.getAttribute('data-movement-option-costs') ?? '',
            )
          )
            return [];
          return [
            {
              id: match[0],
              score:
                (back ? -1 : 1) * Number(match[2]) * 100 +
                Math.abs(Number(match[1])),
            },
          ];
        })
        .sort((a, b) => a.score - b.score)[0]?.id,
    retreat,
  );
  console.log('Walk', id);
  if (!id) throw Error('No walk');
  await plotGroundRoute(page, 'mouse', id);
  const walk = page.getByTestId('budget-option-walk');
  if (!(await walk.isVisible()))
    await page.getByTestId('compact-orders').click();
  await walk.click();
  await page.getByTestId('movement-lock-in-btn').click();
}
