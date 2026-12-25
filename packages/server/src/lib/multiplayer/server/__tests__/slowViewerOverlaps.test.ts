/**
 * A connection that falls behind while something else decides what is sent:
 * the retry of a saved order, a rewind, a restart, a reload late in a battle.
 * Whoever is connected ends with every event exactly once.
 */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import type { IGameEvent } from '@/types/gameplay';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { MembershipSourceUnavailableError } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { GamePhase } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { HEARTBEAT_INTERVAL_MS } from '@/types/multiplayer/Protocol';

import { MAX_BUFFERED_BYTES } from '../ServerMatchBroadcaster';
import {
  CREW_MATCH,
  CrewBattle,
  crewSocket,
  refusals,
  type CrewSocket,
} from './coopUnitControl.test-helpers';
import { headOf } from './viewerHead.test-helpers';

const VIEWER = 'guest';
let battle: CrewBattle;

afterEach(async () => {
  jest.restoreAllMocks();
  await battle.dispose();
});

type SlowSocket = CrewSocket & { bufferedAmount?: number };

const block = (socket: SlowSocket) =>
  void (socket.bufferedAmount = MAX_BUFFERED_BYTES + 1);
const drain = (socket: SlowSocket) => void (socket.bufferedAmount = 0);

interface IHeld {
  readonly id: string;
  readonly number: number;
}

/** What a client holds after these frames; a replaced stream starts anew. */
function held(frames: readonly IServerMessage[]): readonly IHeld[] {
  let items: IHeld[] = [];
  for (const frame of frames) {
    if (frame.kind === 'ReplayStart' && frame.replacesStream) items = [];
    if (frame.kind === 'Event')
      items.push({
        id: (frame.event as IGameEvent).id,
        number: frame.deliverySequence!,
      });
    if (frame.kind === 'ReplayChunk')
      frame.events.forEach((event, index) =>
        items.push({
          id: (event as IGameEvent).id,
          number: frame.deliverySequences![index],
        }),
      );
  }
  return items;
}

/** The receipt a client sends: the last number with nothing missing before. */
async function acknowledge(socket: CrewSocket): Promise<void> {
  const numbers = new Set(held(socket.frames).map(({ number }) => number));
  let last = -1;
  while (numbers.has(last + 1)) last += 1;
  if (last >= 0)
    await battle.host.handleDeliveryAck(
      VIEWER,
      last,
      battle.host.isJournalAuthorityEnabled()
        ? headOf(socket.frames).streamGeneration
        : undefined,
    );
}

async function openTab(from?: CrewSocket): Promise<SlowSocket> {
  const socket = crewSocket();
  const numbers = from ? held(from.frames).map(({ number }) => number) : [];
  await battle.host.handleSessionJoin(
    socket,
    VIEWER,
    undefined,
    CREW_MATCH,
    from ? Math.max(...numbers) : undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
    from && battle.host.isJournalAuthorityEnabled()
      ? headOf(from.frames).streamGeneration
      : undefined,
  );
  return socket;
}

/** One order of whoever is to act now. */
async function order(): Promise<void> {
  if (battle.activeUnitId === null) return battle.nextPhase('host');
  const unitId = battle.activeUnitId;
  await battle.pass(battle.commander(unitId), unitId);
}

/** Every recorded event once, under the numbers 0, 1, 2 and so on. */
async function expectWhole(frames: readonly IServerMessage[]): Promise<void> {
  const items = held(frames);
  expect(items.map(({ number }) => number).sort((a, b) => a - b)).toEqual(
    items.map((_, index) => index),
  );
  const recorded = (await battle.store.getEvents(CREW_MATCH)).map(
    ({ id }) => id,
  );
  expect(items.map(({ id }) => id).sort()).toEqual([...recorded].sort());
}

/** The first pause before the server tries again is a quarter of a second. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 600));

/** The next order is saved, but a read that is needed to send it fails. */
function failOnceAfterSaving(): void {
  const { store, host } = battle;
  const save = store.appendCommandBatch.bind(store);
  jest
    .spyOn(store, 'appendCommandBatch')
    .mockImplementationOnce(async (...batch) => {
      const saved = await save(...batch);
      jest
        .spyOn(Reflect.get(host, 'viewerResolver'), 'resolve')
        .mockRejectedValueOnce(new MembershipSourceUnavailableError('busy'));
      return saved;
    });
}

describe.each([
  ['with', true],
  ['without', false],
])('%s the journal', (_, authority) => {
  const open = async () => {
    battle = await CrewBattle.open({ authority, teams: true });
    await battle.untilPhase(GamePhase.Movement);
  };

  it('gives each tab a saved order once when a catch-up comes before its retry', async () => {
    await open();
    const slow: SlowSocket = battle.sockets.get(VIEWER)!;
    const other = await openTab();
    block(slow);
    await order();
    failOnceAfterSaving();
    await order().catch(() => undefined);
    drain(slow);
    await acknowledge(slow);
    await settled();
    await acknowledge(slow);
    await acknowledge(other);
    await expectWhole(slow.frames);
    await expectWhole(other.frames);
    await order();
    await expectWhole(slow.frames);
    await expectWhole(other.frames);
    await expectWhole(battle.sockets.get('host')!.frames);
  });

  it('gives the first tab a saved order too when a second one opens before its retry', async () => {
    await open();
    const first = battle.sockets.get(VIEWER)!;
    failOnceAfterSaving();
    await order().catch(() => undefined);
    const second = await openTab();
    await settled();
    await acknowledge(second);
    await expectWhole(second.frames);
    await expectWhole(first.frames);
  });

  it('catches up on an order whose retry came while the queue was full', async () => {
    await open();
    const slow: SlowSocket = battle.sockets.get(VIEWER)!;
    block(slow);
    failOnceAfterSaving();
    await order().catch(() => undefined);
    await settled();
    const before = held(slow.frames).length;
    drain(slow);
    await acknowledge(slow);
    expect(held(slow.frames).length).toBeGreaterThan(before);
    await order();
    await expectWhole(slow.frames);
  });

  it('goes on from the numbers of a catch-up after a restart', async () => {
    await open();
    const slow: SlowSocket = battle.sockets.get(VIEWER)!;
    block(slow);
    for (let step = 0; step < 6; step += 1) await order();
    drain(slow);
    await acknowledge(slow);
    await expectWhole(slow.frames);
    await battle.restart();
    for (const playerId of ['host', 'ally', 'rival'])
      await battle.join(playerId);
    const again = await openTab(slow);
    await order();
    await expectWhole([...slow.frames, ...again.frames]);
    expect(
      again.frames.some((f) => f.kind === 'ReplayStart' && f.replacesStream),
    ).toBe(false);
  });

  it('catches up after a reload whose replay fills the queue', async () => {
    await open();
    for (let step = 0; step < 8; step += 1) await order();
    battle.host.detachSocket(battle.sockets.get(VIEWER)!);
    const late: SlowSocket = crewSocket();
    const send = late.send;
    late.send = (data) => {
      send(data);
      block(late);
    };
    await battle.host.handleSessionJoin(
      late,
      VIEWER,
      undefined,
      CREW_MATCH,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    await order();
    await order();
    const joined = held(late.frames).length;
    late.send = send;
    drain(late);
    await acknowledge(late);
    expect(held(late.frames).length).toBeGreaterThan(joined);
    await order();
    await expectWhole(late.frames);
  });
});

it.each(['before the receipt', 'with the catch-up claimed'])(
  'gives a slow viewer the new battle whole and once after a rewind %s',
  async (moment) => {
    battle = await CrewBattle.open({ teams: true });
    await battle.untilPhase(GamePhase.Movement);
    const target = battle.host.highestSeq();
    const slow: SlowSocket = battle.sockets.get(VIEWER)!;
    const oldGeneration = headOf(slow.frames).streamGeneration;
    block(slow);
    await order();
    await order();
    const oldNumber = Math.max(...held(slow.frames).map((i) => i.number));
    if (moment === 'before the receipt') {
      await battle.rewindTo(target);
      drain(slow);
      await battle.host.handleDeliveryAck(VIEWER, oldNumber, oldGeneration);
    } else {
      drain(slow);
      await Promise.all([
        battle.rewindTo(target),
        battle.host.handleDeliveryAck(VIEWER, oldNumber, oldGeneration),
      ]);
    }
    await order();
    await acknowledge(slow);
    await order();
    expect(headOf(slow.frames).streamGeneration).not.toBe(oldGeneration);
    // The rewind sent the new battle; the catch-up only adds to it.
    expect(
      slow.frames.filter(
        (frame) =>
          frame.kind === 'ReplayStart' &&
          (frame.fromDeliverySequence ?? 0) === 0,
      ),
    ).toHaveLength(2);
    const fresh = await openTab();
    expect(new Set(held(slow.frames).map((i) => i.id))).toEqual(
      new Set(held(fresh.frames).map((i) => i.id)),
    );
    const numbers = held(slow.frames).map((i) => i.number);
    expect(numbers).toEqual(numbers.map((_, index) => index));
  },
);

it('gives a tab the new battle whole when its own replay of a rewind failed', async () => {
  battle = await CrewBattle.open({ teams: true });
  await battle.untilPhase(GamePhase.Movement);
  const target = battle.host.highestSeq();
  await order();
  await order();
  const missed = battle.sockets.get(VIEWER)!;
  const other = await openTab();
  const resolver = Reflect.get(battle.host, 'viewerResolver');
  const resolve = resolver.resolve.bind(resolver);
  let failures = 0;
  jest
    .spyOn(resolver, 'resolve')
    .mockImplementation(async (principal: unknown, matchId: unknown) => {
      const viewer = await resolve(principal, matchId);
      if (failures === 0 && JSON.stringify(principal).includes(VIEWER)) {
        failures += 1;
        jest
          .spyOn(battle.store, 'getEvents')
          .mockRejectedValueOnce(new Error('disk busy'));
      }
      return viewer;
    });
  const before = missed.frames.length;
  await battle.rewindTo(target);
  expect(failures).toBe(1);
  expect(
    missed.frames.slice(before).some((f) => f.kind === 'ReplayStart'),
  ).toBe(false);
  const third = await openTab();
  await acknowledge(third);
  await order();
  const whole = held(third.frames);
  expect(headOf(other.frames).streamGeneration).toBe(
    headOf(third.frames).streamGeneration,
  );
  expect(held(missed.frames.slice(before))).toEqual(whole);
});

describe('a slow connection whose receipts start no catch-up', () => {
  let slow: SlowSocket;

  /** Falls behind for three orders, then has room again. */
  async function fallBehind(confirm: () => Promise<void>): Promise<void> {
    jest.useFakeTimers({
      doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'],
    });
    battle = await CrewBattle.open({ teams: true });
    await battle.untilPhase(GamePhase.Movement);
    slow = battle.sockets.get(VIEWER)!;
    block(slow);
    for (let step = 0; step < 3; step += 1) await order();
    await confirm();
    drain(slow);
  }
  /** Nobody is silent for a heartbeat; the server sends its own. */
  function heartbeat(): void {
    for (const socket of battle.sockets.values())
      battle.host.noteInbound(socket);
    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
  }
  const received = () =>
    slow.frames.filter((frame) => frame.kind === 'Heartbeat');
  /** The page has come to the server's last heartbeat and sends it back. */
  async function answer(): Promise<void> {
    battle.host.noteHeartbeat(slow, received().at(-1)!.ts);
    await battle.idle();
  }
  const attached = () => battle.host.socketCount() === 4;

  afterEach(() => void jest.useRealTimers());

  it('catches up when its last receipt came while the queue looked full', async () => {
    await fallBehind(() => acknowledge(slow));
    // A receipt for less than all shows that the first one started nothing.
    expect(slow.frames.at(-1)?.kind).not.toBe('ReplayEnd');
    heartbeat();
    await answer();
    await expectWhole(slow.frames);
    expect(attached()).toBe(true);
  });

  it('is closed at the second answer when its receipts are lost', async () => {
    await fallBehind(async () => undefined);
    heartbeat();
    await answer();
    // Its own heartbeat, or the same answer again, is no second answer.
    battle.host.noteHeartbeat(slow, new Date(0).toISOString());
    await answer();
    expect(attached()).toBe(true);
    heartbeat();
    await answer();
    expect(attached()).toBe(false);

    const again = await openTab(slow);
    await expectWhole([...slow.frames, ...again.frames]);
  });

  it('stays open while its page is busy, although the browser answers pings', async () => {
    await fallBehind(async () => undefined);
    const before = received().length;
    for (let beat = 0; beat < 2; beat += 1) {
      heartbeat();
      for (const data of ['', '1', '2'])
        battle.host.notePong(slow, Buffer.from(data));
      await battle.idle();
      expect(attached()).toBe(true);
    }
    // Then it handles what waited in the order it came.
    await acknowledge(slow);
    for (const { ts } of received().slice(before))
      battle.host.noteHeartbeat(slow, ts);
    await battle.idle();
    expect(attached()).toBe(true);
    await expectWhole(slow.frames);
  });

  it('stays open while its receipts still arrive', async () => {
    await fallBehind(async () => undefined);
    const { streamGeneration } = headOf(slow.frames);
    // Its queue looks full, so no receipt starts the catch-up yet.
    block(slow);
    for (const number of [0, 1, 2]) {
      heartbeat();
      await answer();
      await battle.host.handleDeliveryAck(VIEWER, number, streamGeneration);
      expect(attached()).toBe(true);
    }
  });
});

const byNumber = (frames: readonly IServerMessage[]) =>
  [...held(frames)].sort((a, b) => a.number - b.number);

it('gives two tabs every event once after a restart although a number was not saved', async () => {
  battle = await CrewBattle.open({ teams: true });
  const first = battle.sockets.get(VIEWER)!;
  const second = await openTab();
  const save = battle.store.appendViewerDeliveryRecord;
  let failed = 0;
  jest
    .spyOn(battle.store, 'appendViewerDeliveryRecord')
    .mockImplementation(async (record) => {
      if (record.playerId !== VIEWER || failed > 0) return save(record);
      failed += 1;
      throw new Error('disk busy');
    });
  // An order that is sealed until later gets a higher number than its place.
  for (let step = 0; step < 14; step += 1) {
    const unitId = battle.activeUnitId;
    if (battle.state.phase !== GamePhase.WeaponAttack || unitId === null)
      await order();
    else
      expect(
        refusals(
          await battle.order(battle.commander(unitId), {
            kind: 'Attack',
            attackerId: unitId,
            targetId: ['unit-host', 'unit-ally'].includes(unitId)
              ? 'unit-guest'
              : 'unit-host',
            weaponIds: ['all-weapons'],
          }),
        ),
      ).toEqual([]);
    if (step === 8) battle.host.detachSocket(second);
    await acknowledge(first);
  }
  expect(failed).toBe(1);
  await battle.restart();
  for (const playerId of ['host', 'ally', 'rival']) await battle.join(playerId);
  for (const tab of [first, second]) {
    const again = await openTab(tab);
    // An order that is still sealed is in the record, but not theirs to see.
    expect(byNumber([...tab.frames, ...again.frames])).toEqual(
      byNumber((await openTab()).frames),
    );
  }
});
