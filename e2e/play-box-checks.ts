import { expect, type Page } from '@playwright/test';

import type { IMatchEvent } from './play-box-record';

export function checkResult(
  end: Pick<IMatchEvent, 'type' | 'turn' | 'payload'>,
  results: string[],
  limit: boolean,
) {
  expect(end.type).toBe('game_ended');
  expect(end.payload.turns).toBe(end.turn);
  if (limit)
    expect(end).toMatchObject({ turn: 5, payload: { reason: 'turn_limit' } });
  const winner = end.payload.winner;
  const label =
    winner === 'draw'
      ? 'Draw'
      : winner === 'player'
        ? 'Alpha wins'
        : winner === 'opponent'
          ? 'Bravo wins'
          : undefined;
  if (!label) throw Error('Unexpected winner: ' + String(winner));
  const status = 'Round ' + end.turn + ' · ' + label;
  expect(results).toEqual([status, status, status]);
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
