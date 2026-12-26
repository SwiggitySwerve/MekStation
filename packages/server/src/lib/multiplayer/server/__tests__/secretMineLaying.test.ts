/**
 * A hosted match without fog in which `guest` lays mines from a dispenser: the
 * other player learns of them only if one of their units sees the hex.
 */
import type { IGameEvent, UnitOrder } from '@/types/gameplay';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { CrewBattle, refusals } from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

const SQUAD = 'battlearmor:fa-shih-battle-armor-[mg]sqd4';

const realFetch = global.fetch;
let battle: CrewBattle;
let clock: number;

/** `guest` has the squad, `host` an Atlas behind a ridge or in the open. */
async function open(ridge: boolean): Promise<void> {
  resetCanonicalUnitService();
  global.fetch = publicCatalogFetch();
  battle = await CrewBattle.open({
    versus: true,
    meta: (meta) => ({
      ...meta,
      unitBootstrap: meta.unitBootstrap?.map((unit) =>
        unit.unitId === 'unit-guest' ? { ...unit, unitRef: SQUAD } : unit,
      ),
    }),
    terrain: ({ hexes }) => {
      for (const [key, hex] of Array.from(hexes))
        if (ridge && hex.coord.r === 0)
          hexes.set(key, { ...hex, elevation: 9 });
    },
  });
  // Each phase comes a while after the last, inside the server's rate limit.
  clock = Date.now();
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
}

afterEach(async () => {
  await battle.dispose();
  global.fetch = realFetch;
  resetCanonicalUnitService();
  jest.restoreAllMocks();
});

/** The battle as the frames sent to this player's screen tell it. */
function screen(playerId: string) {
  const events = battle.sockets.get(playerId)!.frames.flatMap((frame) => {
    if (frame.kind === 'Event')
      return [
        { ...(frame.event as IGameEvent), sequence: frame.deliverySequence },
      ];
    return frame.kind === 'ReplayChunk'
      ? frame.events.map((event, index) => ({
          ...(event as IGameEvent),
          sequence: frame.deliverySequences?.[index],
        }))
      : [];
  });
  return buildMirrorSession(events)!;
}

const told = (playerId: string) => {
  const { events, currentState } = screen(playerId);
  return {
    orders: events
      .filter(({ type }) => type === GameEventType.UnitOrderGiven)
      .map(({ payload }) => (payload as { order: UnitOrder }).order),
    mines: Object.keys(currentState.minefields ?? {}),
  };
};

/** On to the movement phase, until the squad is the one to act in it. */
async function squadMoves(): Promise<void> {
  for (let step = 0; step < 8; step += 1) {
    if (battle.state.phase === GamePhase.Movement) break;
    clock += 10_000;
    const winner = pendingInitiativeWinner(battle.host.getSessionForTests());
    if (winner)
      await battle.order(winner === GameSide.Player ? 'host' : 'guest', {
        kind: 'AdvancePhase',
        firstMover: GameSide.Player,
      });
    else await battle.nextPhase('host');
  }
  expect(battle.state.phase).toBe(GamePhase.Movement);
  await battle.passUntil(() => battle.activeUnitId === 'unit-guest');
}

it.each([
  ['out of their sight', true],
  ['before their eyes', false],
])('tells the other player of mines laid %s: not %s', async (_, ridge) => {
  await open(ridge);
  await squadMoves();
  const here = coordToKey(battle.state.units['unit-guest'].position);
  expect(
    refusals(
      await battle.order('guest', {
        kind: 'UnitOrder',
        unitId: 'unit-guest',
        order: 'lay-mines',
      }),
    ),
  ).toEqual([]);
  expect(told('guest')).toEqual({ orders: ['lay-mines'], mines: [here] });
  const seen = { orders: [], mines: ridge ? [] : [here] };
  expect(told('host')).toEqual(seen);
  // Nothing of it in any frame, and the same for a screen that comes back.
  const sent = () => JSON.stringify(battle.sockets.get('host')!.frames);
  expect(sent()).not.toContain('lay-mines');
  await battle.drop('host');
  await battle.join('host');
  expect(told('host')).toEqual(seen);
  expect(sent()).not.toContain('lay-mines');
});
