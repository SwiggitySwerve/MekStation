/** A replacement device changes neither the seat nor command of its units. */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { GameEventType, isGameEvent } from '@/types/gameplay';

import { CommittedMatchMirrorError } from '../matchCommandBatch';
import {
  CREW_MATCH,
  type CrewBattle,
  type CrewSocket,
} from './coopUnitControl.test-helpers';
import { delivered, frameOf } from './fogStreams.test-helpers';
import { openSeated } from './seatedMatch.test-helpers';

let battle: CrewBattle;
beforeEach(async () => {
  battle = await openSeated('2v2', ['host', 'host', 'guest', 'guest'], {
    unitsPerPlayer: 2,
    fogOfWar: true,
  });
});

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

function notes(socket: CrewSocket) {
  return delivered({
    ...socket,
    sent: socket.frames.map((frame) => JSON.stringify(frame)),
  })
    .flatMap((item) => frameOf(item).events)
    .filter(isGameEvent)
    .filter((event) => event.type === GameEventType.PlayerDeviceChanged);
}

it('publishes one name for both seats, including to the returning player after restart', async () => {
  const { seats } = await battle.store.getMatchMeta(CREW_MATCH);
  await battle.store.updateMatchMeta(CREW_MATCH, {
    seats: addSpectatorSeat(
      seats!.map((seat) =>
        seat.occupant?.playerId === 'guest'
          ? { ...seat, occupant: { ...seat.occupant, displayName: 'Bea' } }
          : seat,
      ),
      { playerId: 'spectator', displayName: 'Robin' },
    ),
  });
  const spectator = await battle.join('spectator');
  await battle.drop('guest');
  const host = battle.sockets.get('host')!;
  const meta = await battle.store.getMatchMeta(CREW_MATCH);
  const header = battle.store.matchRecordHeader(CREW_MATCH);
  expect(header).not.toBeNull();
  const before = await battle.store.getEvents(CREW_MATCH);
  const state = battle.host.getSessionForTests().currentState;
  await battle.host.recordDeviceChange('guest');
  const events = await battle.store.getEvents(CREW_MATCH);
  expect(events.slice(0, -1)).toStrictEqual(before);
  expect(events.at(-1)).toMatchObject({
    type: GameEventType.PlayerDeviceChanged,
    visibility: 'public',
  });
  expect(events.at(-1)!.payload).toStrictEqual({ displayName: 'Bea' });
  expect(events.at(-1)).not.toHaveProperty('actorId');
  expect(battle.host.getSessionForTests().currentState).toEqual(state);
  for (const viewer of [host, spectator]) {
    const shown = notes(viewer);
    expect(shown).toHaveLength(1);
    expect(shown[0].payload).toStrictEqual({ displayName: 'Bea' });
    expect(JSON.stringify(shown)).not.toMatch(
      /guest|unit-3|unit-4|intentId|digest/,
    );
  }
  expect((await battle.store.getMatchMeta(CREW_MATCH)).seats).toStrictEqual(
    meta.seats,
  );
  await battle.restartByBootSweep();
  expect(await battle.store.getEvents(CREW_MATCH)).toStrictEqual(events);
  const current = await battle.store.getMatchMeta(CREW_MATCH);
  // A restart drops spectators, but every playing seat stays where it was.
  expect(current.seats).toStrictEqual(
    meta.seats!.filter((seat) => seat.kind !== 'spectator'),
  );
  expect(battle.store.checkMatchRecord(CREW_MATCH)).toEqual({
    kind: 'intact',
    header,
    stateDiffersAt: null,
  });
  const guest = await battle.join('guest');
  expect(notes(guest)).toHaveLength(1);
  expect(notes(guest)[0].payload).toStrictEqual({ displayName: 'Bea' });
});

it('does not publish the fallback player id', async () => {
  await battle.drop('guest');
  await battle.host.recordDeviceChange('guest');
  expect(
    (await battle.store.getEvents(CREW_MATCH)).at(-1)!.payload,
  ).toStrictEqual({
    displayName: 'Player',
  });
});

it('refuses a host or a stranger without changing the log', async () => {
  const before = await battle.store.getEvents(CREW_MATCH);
  for (const player of ['host', 'unknown']) {
    await expect(battle.host.recordDeviceChange(player)).rejects.toThrow();
  }
  expect(await battle.store.getEvents(CREW_MATCH)).toStrictEqual(before);
});

it('propagates a failed append and leaves the old history in place', async () => {
  await battle.drop('guest');
  const before = await battle.store.getEvents(CREW_MATCH);
  jest
    .spyOn(battle.store, 'appendCommandBatch')
    .mockRejectedValueOnce(new Error('store busy'));
  await expect(battle.host.recordDeviceChange('guest')).rejects.toThrow();
  expect(await battle.store.getEvents(CREW_MATCH)).toStrictEqual(before);
  expect(notes(battle.sockets.get('host')!)).toHaveLength(0);
});

it('resumes a lost receipt at the same head without repeating the note', async () => {
  await battle.drop('guest');
  const append = battle.store.appendCommandBatch;
  const writes = jest
    .spyOn(battle.store, 'appendCommandBatch')
    .mockImplementationOnce(async (...args) => {
      await append(...args);
      throw new CommittedMatchMirrorError('interrupted', true);
    });
  await expect(battle.host.recordDeviceChange('guest')).rejects.toThrow();
  const committed = await battle.store.getEvents(CREW_MATCH);
  expect(committed.at(-1)?.type).toBe(GameEventType.PlayerDeviceChanged);
  await battle.host.recordDeviceChange('guest');
  expect(writes).toHaveBeenCalledTimes(1);
  expect(await battle.store.getEvents(CREW_MATCH)).toStrictEqual(committed);
  expect(notes(battle.sockets.get('host')!)).toHaveLength(1);
});
