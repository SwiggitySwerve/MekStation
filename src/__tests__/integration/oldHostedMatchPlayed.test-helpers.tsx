/**
 * Plays a match of release v2.1.3 to its end on the current battle screen, by
 * every player, through the screen's own controls. Each saved match has a test
 * file of its own, so that they can run at the same time.
 */
import { GamePhase, GameStatus } from '@/types/gameplay';

import {
  closeMatches,
  openMatch,
  reduceMotion,
  resize,
  savedMatch,
  type Seat,
  servePublicFolder,
  settle,
} from './oldHostedMatch.test-helpers';

export type OldMatchName = Parameters<typeof savedMatch>[0];

const layout = [window.innerWidth, window.innerHeight] as const;
export function setUpPlayedMatches() {
  beforeAll(servePublicFolder);
  beforeEach(reduceMotion);
  afterEach(async () => {
    await closeMatches();
    resize(...layout);
  });
}

const HOLD = '[data-testid="compact-hold"] button';
const PASS = '[data-testid="compact-pass"] button';
const TARGET = '[data-testid="compact-targets"] button:not([disabled])';
const MELEE =
  '[data-testid^="physical-attack-preview-toggle-"]:not([disabled])';
const ready = (seat: Seat, selector: string) =>
  seat.find(selector)?.disabled === false;

/** One order from a player who may give one; null for one who waits. */
async function giveOrder(seat: Seat, phase: GamePhase) {
  const end = '[data-testid="sp-advance-phase-button"]';
  if (ready(seat, end)) {
    await seat.click(end);
    return 'end phase';
  }
  if (seat.find(end)) return null;
  if (phase === GamePhase.Movement) {
    if (!seat.find(HOLD) && !seat.byId('movement-lock-in-btn'))
      await seat.clickId('compact-orders');
    await seat.click(
      seat.find(HOLD) ? HOLD : '[data-testid="movement-lock-in-btn"]',
    );
    return 'hold position';
  }
  if (phase === GamePhase.WeaponAttack) {
    if (seat.byId('lock-facing')) await seat.clickId('lock-facing');
    if (seat.byId('target-list-toggle'))
      await seat.clickId('target-list-toggle');
    if (seat.find(TARGET)) {
      await seat.click(TARGET);
      if (ready(seat, '[data-testid="volley-fire-button"]')) {
        await seat.clickId('volley-fire-button');
        return 'fire';
      }
    }
    await seat.clickId('volley-hold-fire-button');
    return 'hold fire';
  }
  const target = 'button[data-testid^="physical-attack-target-"]';
  if (seat.byId('compact-orders')?.getAttribute('aria-expanded') === 'false')
    await seat.clickId('compact-orders');
  if (seat.find(target)) await seat.click(target);
  if (seat.find(MELEE)) {
    await seat.click(MELEE);
    await seat.clickId('physical-forecast-confirm-button');
    return 'melee';
  }
  // A phone keeps it with the melee orders.
  if (!seat.find(PASS)) await seat.clickId('compact-orders');
  await seat.click(PASS);
  return 'end phase';
}

export async function playToTheEnd(
  name: OldMatchName,
  from: number,
  width: number,
  height: number,
) {
  resize(width, height);
  const saved = savedMatch(name);
  const { host, seats, state } = await openMatch(saved, from);
  const events = () => host.getSessionForTests().events;
  const given: Record<string, number> = {};
  for (let step = 0; state().status === GameStatus.Active; step += 1) {
    if (step > 400) throw new Error('The match does not end');
    let acted = false;
    for (const seat of Object.values(seats)) {
      if (state().status !== GameStatus.Active) break;
      const { phase, turn } = state();
      const sent = seat.sent.length;
      const order = await giveOrder(seat, phase);
      if (!order) continue;
      acted = true;
      given[order] = (given[order] ?? 0) + 1;
      await settle();
      // Only holding fire is not told to the server.
      if (order !== 'hold fire' && seat.sent.length === sent)
        throw new Error(`"${order}" did nothing in ${phase} of turn ${turn}`);
    }
    if (!acted)
      throw new Error(`Nobody can act in ${state().phase} of ${state().turn}`);
  }
  await settle(100);
  expect(given['end phase']).toBeGreaterThan(0);
  expect(given.fire).toBeGreaterThan(0);
  expect(state().result).toBeDefined();
  // The old events are untouched and no Pass was sent.
  expect(events().slice(0, from)).toEqual(saved.events.slice(0, from));
  for (const seat of Object.values(seats))
    expect(seat.sent.map(({ kind }) => kind)).not.toContain('Pass');
}
