/**
 * A hosted match without fog in which a reinforcement of each side is on its
 * way: its player chooses the hex, and the other side learns of the choice
 * neither from the order nor from the arrival.
 */
import type { IGameEvent } from '@/types/gameplay';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { GameEventType } from '@/types/gameplay';

import {
  CrewBattle,
  refusals,
  type CrewSocket,
} from './coopUnitControl.test-helpers';

const HEX = { q: 1, r: 7 };
let battle: CrewBattle;

beforeEach(async () => {
  battle = await CrewBattle.open({
    teams: true,
    arrivals: { 'unit-ally': 2, 'unit-rival': 2 },
  });
  // Only the reconnect timer is simulated; the store and queue are real.
  jest.useFakeTimers({
    doNotFake: [
      'Date',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
    ],
  });
});

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
});

const send = async (by: string, unitId = 'unit-ally', hex = HEX) =>
  refusals(await battle.order(by, { kind: 'ChooseArrivalHex', unitId, hex }));

const seen = (socket: CrewSocket, type: GameEventType) =>
  socket.frames
    .flatMap((frame) =>
      frame.kind === 'Event'
        ? [frame.event as IGameEvent]
        : frame.kind === 'ReplayChunk'
          ? (frame.events as readonly IGameEvent[])
          : [],
    )
    .filter((event) => event.type === type)
    .map(({ payload }) => payload);

/** What each player's screen holds of the orders, now or after `again`. */
async function choices(again?: () => Promise<void>) {
  await again?.();
  const shown: Record<string, readonly unknown[]> = {};
  for (const id of ['host', 'ally', 'guest', 'rival']) {
    const socket = again ? await battle.join(id) : battle.sockets.get(id)!;
    shown[id] = seen(socket, GameEventType.ArrivalHexChosen);
  }
  return shown;
}

it('tells the order to the own side only, also after a reconnect or restart', async () => {
  expect(await send('ally')).toEqual([]);
  const order = { unitId: 'unit-ally', hex: HEX };
  const told = { host: [order], ally: [order], guest: [], rival: [] };
  expect(await choices()).toMatchObject(told);
  expect(
    await choices(async () => {
      for (const id of ['host', 'ally', 'guest', 'rival'])
        await battle.drop(id);
    }),
  ).toMatchObject(told);
  expect(await choices(() => battle.restart())).toMatchObject(told);

  for (let step = 0; step < 20 && battle.state.turn < 2; step += 1)
    await battle.nextPhase('host');
  while (battle.state.reinforcements) await battle.nextPhase('host');
  expect(battle.state.units['unit-ally']!.position).toEqual(HEX);
  const guest = battle.sockets.get('guest')!;
  expect(seen(guest, GameEventType.ArrivalHexChosen)).toEqual([]);
  expect(
    seen(guest, GameEventType.UnitArrived).map((payload) =>
      Object.keys(payload).toSorted(),
    ),
  ).toEqual(Array(2).fill(['facing', 'position', 'turn', 'unitId']));
});

it('takes the order from the player of the unit, or who stands in', async () => {
  for (const other of ['host', 'guest', 'rival'])
    expect(await send(other)).toEqual([
      expect.stringContaining('INVALID_INTENT'),
    ]);
  // A unit still on its way takes no other order.
  expect(refusals(await battle.pass('ally', 'unit-ally'))).toHaveLength(1);
  expect(battle.state.reinforcements?.['unit-ally']).not.toHaveProperty('hex');

  await battle.away('ally');
  const takeOver = { kind: 'TakeOver', slotId: 'alpha-2' } as const;
  expect(refusals(await battle.order('host', takeOver))).toEqual([]);
  expect(await send('host')).toEqual([]);
  expect(battle.state.reinforcements?.['unit-ally']?.hex).toEqual(HEX);
});
