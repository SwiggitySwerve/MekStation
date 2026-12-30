import { expect, type Page } from '@playwright/test';

import type { IMatchEvent } from './play-box-record';

// launch() orders the seated pages as host, first guest (both Alpha), phone (Bravo).
export const playBoxSides = ['player', 'player', 'opponent'] as const;

export function checkResult(
  end: Pick<IMatchEvent, 'type' | 'turn' | 'payload'>,
  results: { round: string; phase: string }[],
  limit: boolean,
): void {
  expect(end.type).toBe('game_ended');
  expect(end.payload.turns).toBe(end.turn);
  if (limit)
    expect(end).toMatchObject({ turn: 5, payload: { reason: 'turn_limit' } });
  const winner = end.payload.winner;
  if (winner !== 'draw' && winner !== 'player' && winner !== 'opponent')
    throw Error('Unexpected winner: ' + String(winner));
  expect(results).toEqual(
    playBoxSides.map((side) => ({
      round: String(end.turn),
      phase:
        winner === 'draw' ? 'Draw' : winner === side ? 'You won' : 'You lost',
    })),
  );
}

// Identical chassis names can act consecutively. The rendered number left
// distinguishes these activations even when the Pass title stays the same.
export async function pendingUnits(page: Page) {
  return page
    .getByTestId('compact-pending')
    .locator('strong')
    .evaluateAll((nodes) =>
      nodes.length === 0 ? 0 : Number(nodes[0].textContent),
    );
}

export async function waitForActivationChange(
  before: number,
  read: () => Promise<number>,
) {
  expect(before).toBeGreaterThan(0);
  await expect
    .poll(read, {
      timeout: 15000,
      message: 'rendered units left to act decreased',
    })
    .toBeLessThan(before);
}
