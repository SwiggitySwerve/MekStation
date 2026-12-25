/**
 * Orders a spec writes by hand and sends on a page's own socket. The journal
 * takes an order only from a viewer who names the last delivery it was sent,
 * so each one quotes the head of the frames that page received.
 */
import { expect } from '@playwright/test';

import type { tapErrorFrames } from './gmTwoPlayerMatchFlow';

import { viewerHeadFromFrames } from './gmTwoPlayerViewerHead';

type ISocketTap = ReturnType<typeof tapErrorFrames>;

/** One seated player: who they are, where, and the socket of their page. */
export interface IOrderingPlayer {
  readonly tap: ISocketTap;
  readonly matchId: string;
  readonly playerId: string;
}

export function sendOrder(
  player: IOrderingPlayer,
  intentId: string,
  intent: Record<string, unknown>,
): void {
  const { tap, matchId, playerId } = player;
  tap.inject({
    kind: 'Intent',
    matchId,
    ts: new Date().toISOString(),
    playerId,
    intentId,
    expectedHead: viewerHeadFromFrames(tap.received),
    intent,
  });
}

/**
 * Two players give the same kind of order at once. The server takes one and
 * refuses the other, which was given on a battle that has moved on. That
 * player's page is brought up to date and the order is given again. Returns
 * the two committed order ids, first one first.
 */
export async function orderAtOnce(
  players: readonly [IOrderingPlayer, IOrderingPlayer],
  intent: Record<string, unknown>,
  committed: (intentId: string) => boolean,
): Promise<readonly [string, string]> {
  const ids = players.map(() => `at-once-${crypto.randomUUID()}`);
  const stale = (index: number) =>
    players[index].tap.received.findIndex((raw) => {
      const frame = JSON.parse(raw) as Record<string, unknown>;
      return frame.code === 'STALE_BRANCH' && frame.intentId === ids[index];
    });
  players.forEach((player, index) => sendOrder(player, ids[index], intent));
  await expect
    .poll(() => [0, 1].filter((index) => committed(ids[index])).length)
    .toBe(1);
  const late = committed(ids[0]) ? 1 : 0;
  await expect.poll(() => stale(late)).toBeGreaterThanOrEqual(0);
  await expect
    .poll(() =>
      players[late].tap.received
        .slice(stale(late))
        .some(
          (raw) => (JSON.parse(raw) as { kind?: string }).kind === 'ReplayEnd',
        ),
    )
    .toBe(true);
  expect(committed(ids[late])).toBe(false);
  const again = `again-${crypto.randomUUID()}`;
  sendOrder(players[late], again, intent);
  await expect.poll(() => committed(again), { timeout: 20_000 }).toBe(true);
  return [ids[1 - late], again];
}
