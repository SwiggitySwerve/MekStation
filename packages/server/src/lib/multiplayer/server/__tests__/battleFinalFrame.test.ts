/**
 * The last thing a player is shown gets lost on one connection that stays up:
 * no later order, reconnect or other tab brings it. The real host on the
 * durable store, the real socket binder and the real `connect()` client; only
 * the wire between them is a queue in memory, and the clock is simulated.
 *
 * Where it is lost matters, because somebody else knows of it each time:
 *   lost on the way  the server's `send` returned, the page never got it
 *   failed send      the server's `send` threw
 *   held back        the connection's queue was full, so the host kept it back
 *   failed apply     the page got it, and applying it threw
 * With a lost receipt the page has everything, and only the host is wrong.
 */
import { setImmediate as turnOfTheLoop } from 'node:timers/promises';

import type { IClientWebSocket } from '@/lib/multiplayer/client';
import type { IGameEvent } from '@/types/gameplay';

import { connect } from '@/lib/multiplayer/client';
import { MAX_VIEWER_UNACKED } from '@/lib/multiplayer/server/projection/ViewerDeliveryCursors';
import {
  GameEventType,
  GamePhase,
  MovementType,
  type IHexGrid,
} from '@/types/gameplay';
import {
  HEARTBEAT_INTERVAL_MS,
  RECONNECT_MAX_MS,
} from '@/types/multiplayer/Protocol';

import {
  bindMultiplayerSocketConnection,
  type IWireMatchSocket,
} from '../bindMultiplayerSocketConnection';
import { MAX_BUFFERED_BYTES } from '../ServerMatchBroadcaster';
import {
  CREW_MATCH,
  CrewBattle,
  refusals,
} from './coopUnitControl.test-helpers';

type Frame = Readonly<Record<string, unknown>> & { readonly kind: string };
type Fault = 'lost on the way' | 'failed send' | 'held back' | 'failed apply';

const VIEWER = 'guest';
const PLAYERS = ['host', 'ally', VIEWER, 'rival'] as const;
/** More silence than either side forgives, so the connection is truly live. */
const HEARTBEATS = 6;

let battle: CrewBattle;
let tabs: Tab[] = [];
/** Whatever the binder reports as an error. */
let problems: string[] = [];

/** Every wire queue and everything the host has under way is finished. */
async function settle(): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    await battle.host.whenIdle();
    for (let turn = 0; turn < 5; turn += 1) await turnOfTheLoop();
  }
}

/** One page: a real client whose every connection goes to the real binder. */
class Tab {
  /** What the page shows: each event it applied, in order. */
  readonly shown: IGameEvent[] = [];
  readonly toPage: Frame[] = [];
  readonly toServer: Frame[] = [];
  readonly errors: unknown[] = [];
  /** How often a replay took the place of all it had shown. */
  replaced = 0;
  connections = 0;
  bufferedAmount = 0;
  /** Frames of these kinds never arrive, although `send` returned. */
  lost: readonly string[] = [];
  failSends = false;
  failApply = false;
  loseReceipts = false;
  private hangUp: () => void = () => undefined;
  readonly client;

  constructor(readonly playerId: string) {
    this.client = connect(
      'ws://memory/battle',
      CREW_MATCH,
      { playerId, token: playerId },
      { socketFactory: () => this.link() },
    );
    this.client.on('event', (raw) => {
      if (!raw || typeof raw !== 'object' || 'kind' in raw) return;
      if (this.failApply) {
        this.failApply = false;
        throw new Error('the page could not apply it');
      }
      this.shown.push(raw as IGameEvent);
    });
    this.client.on('streamReplaced', () => {
      this.replaced += 1;
      this.shown.length = 0;
    });
    this.client.on('error', (error) => void this.errors.push(error));
    tabs.push(this);
  }

  /** An ordered wire: a frame arrives after everything sent before it. */
  private link(): IClientWebSocket {
    this.connections += 1;
    const listeners = new Map<string, ((data?: unknown) => void)[]>();
    const tell = (event: string, data?: unknown) =>
      listeners.get(event)?.forEach((listener) => listener(data));
    let open = true;
    const page: IClientWebSocket = {
      readyState: 0,
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      send: (data) => {
        const frame = JSON.parse(data) as Frame;
        this.toServer.push(frame);
        if (this.loseReceipts && frame.kind === 'DeliveryAck') return;
        queueMicrotask(() => open && tell('message', data));
      },
      close: () => hangUp(),
    };
    const hangUp = (): void => {
      if (!open) return;
      open = false;
      page.readyState = 3;
      queueMicrotask(() => {
        tell('close');
        page.onclose?.({});
      });
    };
    this.hangUp = hangUp;
    const bufferedAmount = () => this.bufferedAmount;
    const server = {
      get readyState() {
        return open ? 1 : 3;
      },
      get bufferedAmount() {
        return bufferedAmount();
      },
      send: (data: string) => {
        const frame = JSON.parse(data) as Frame;
        if (this.failSends && frame.kind === 'Event')
          throw new Error('the socket refused it');
        if (this.lost.includes(frame.kind)) return;
        queueMicrotask(() => {
          if (!open) return;
          this.toPage.push(frame);
          page.onmessage?.({ data });
        });
      },
      close: hangUp,
      on(event: string, listener: (data?: unknown) => void) {
        listeners.set(event, [...(listeners.get(event) ?? []), listener]);
        return server;
      },
    } as unknown as IWireMatchSocket;
    void bindMultiplayerSocketConnection({
      socket: server,
      matchId: CREW_MATCH,
      verifiedPlayerId: this.playerId,
      registry: { getOrCreate: async () => battle.host },
      logger: { log: () => undefined, warn: note, error: note },
    });
    queueMicrotask(() => {
      page.readyState = 1;
      page.onopen?.({});
    });
    return page;
  }

  dropConnection = (): void => this.hangUp();

  get ids(): readonly string[] {
    return this.shown.map(({ id }) => id);
  }

  /** The highest delivery number that reached the page live or in a replay. */
  get newestNumber(): number {
    return Math.max(
      ...this.toPage.flatMap((frame) =>
        frame.kind === 'Event'
          ? [frame.deliverySequence as number]
          : frame.kind === 'ReplayChunk'
            ? ((frame.deliverySequences as number[] | undefined) ?? [])
            : [],
      ),
    );
  }

  count = (kind: string, way: 'toPage' | 'toServer'): number =>
    this[way].filter((frame) => frame.kind === kind).length;
}

const note = (...args: unknown[]): void =>
  void problems.push(args.map(String).join(' '));

/** The first join of a run loads modules, so it takes more turns. */
async function untilReady(tab: Tab): Promise<void> {
  for (let round = 0; round < 200 && !tab.client.isReady(); round += 1)
    await settle();
  expect({ problems, ready: tab.client.isReady() }).toEqual({
    problems: [],
    ready: true,
  });
  await settle();
}

async function openTab(playerId: string): Promise<Tab> {
  const tab = new Tab(playerId);
  await untilReady(tab);
  return tab;
}

/** Several heartbeats pass, each answered by every page before the next. */
async function heartbeats(count = HEARTBEATS): Promise<void> {
  for (let beat = 0; beat < count; beat += 1) {
    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
    await settle();
  }
}

/** One order by whoever is to act, or the end of the phase. */
async function order(): Promise<void> {
  if (battle.activeUnitId === null) await battle.nextPhase('host');
  else
    await battle.pass(
      battle.commander(battle.activeUnitId),
      battle.activeUnitId,
    );
  await settle();
}

/** What the host believes about this player and nobody else is told. */
const unconfirmed = (): number =>
  Reflect.get(battle.host, 'deliveryCursors').unacked(VIEWER);

/** The viewer's turn, and an order whose refusal only their own side is told. */
async function hiddenRefusal(): Promise<() => Promise<void>> {
  while (
    battle.activeUnitId === null ||
    battle.commander(battle.activeUnitId) !== VIEWER
  )
    await order();
  const unitId = battle.activeUnitId;
  const { position, facing } = battle.state.units[unitId];
  return async () => {
    await battle.order(VIEWER, {
      kind: 'Move',
      unitId,
      // Too far.
      to: { q: position.q - 7, r: position.r },
      facing,
      movementType: MovementType.Walk,
    });
    await settle();
  };
}

/** Hides what stands behind it from the other side of the map. */
function ridge({ hexes }: IHexGrid): void {
  for (const [key, hex] of Array.from(hexes))
    if (hex.coord.q === 0) hexes.set(key, { ...hex, elevation: 9 });
}

async function openBattle(authority: boolean, fogOfWar = false): Promise<void> {
  jest.useFakeTimers({
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
    ],
  });
  battle = await CrewBattle.open({
    authority,
    teams: true,
    neverJoined: PLAYERS,
    ...(fogOfWar ? { terrain: ridge } : {}),
    meta: (meta) => ({ ...meta, config: { ...meta.config, fogOfWar } }),
  });
  for (const playerId of PLAYERS) await openTab(playerId);
}

const tabOf = (playerId: string): Tab =>
  tabs.find((tab) => tab.playerId === playerId)!;

/** These pages received nothing else since `marks`, whatever happened. */
const expectOnlyHeartbeats = (pages: Tab[], marks: number[]): void =>
  pages.forEach((page, index) =>
    expect(page.toPage.slice(marks[index]).map(({ kind }) => kind)).toEqual(
      Array(HEARTBEATS).fill('Heartbeat'),
    ),
  );

/** The next events meet `fault` on the way to this tab; then all is well. */
async function during(tab: Tab, fault: Fault, act: () => Promise<void>) {
  tab.lost = fault === 'lost on the way' ? ['Event'] : [];
  tab.failSends = fault === 'failed send';
  tab.failApply = fault === 'failed apply';
  if (fault === 'held back') tab.bufferedAmount = MAX_BUFFERED_BYTES + 1;
  await act();
  tab.lost = [];
  tab.failSends = false;
  tab.bufferedAmount = 0;
}

afterEach(async () => {
  for (const tab of tabs) tab.client.close();
  await settle();
  tabs = [];
  const reported = problems;
  problems = [];
  await battle.dispose();
  jest.useRealTimers();
  jest.restoreAllMocks();
  expect(reported).toEqual([]);
});

describe.each([
  ['with', true],
  ['without', false],
])('%s the journal', (_, authority) => {
  /**
   * One connection misses the last order of the moment. The other one is a
   * second tab of the player, or an ally's page, which confirms nothing for
   * them.
   */
  async function lastOrderMeets(fault: Fault, by: 'tab' | 'ally' = 'tab') {
    await openBattle(authority);
    await battle.untilPhase(GamePhase.Movement);
    const first = tabOf(VIEWER);
    const second = by === 'tab' ? await openTab(VIEWER) : tabOf('rival');
    await settle();
    expect(first.ids).toEqual(second.ids);
    const before = second.shown.length;
    await during(first, fault, order);
    expect(second.shown.length).toBeGreaterThan(before);
    // The other tab confirmed it for the player, who may not have seen it.
    if (by === 'tab') expect(unconfirmed()).toBe(0);
    return { first, second, before };
  }

  /** The connection never closed, and both sides kept talking on it. */
  function expectLive(tab: Tab, asked: number, answered: number): void {
    expect(tab.connections).toBe(1);
    expect(tab.count('Heartbeat', 'toPage') - asked).toBe(HEARTBEATS);
    expect(
      tab.count('Heartbeat', 'toServer') - answered,
    ).toBeGreaterThanOrEqual(HEARTBEATS);
  }

  it.each([
    ['lost on the way', 'tab'],
    ['lost on the way', 'ally'],
    ['failed send', 'tab'],
    ['failed send', 'ally'],
    ['held back', 'tab'],
    ['failed apply', 'tab'],
  ] as const)(
    'shows the last order of the moment within some heartbeats: %s, beside another %s',
    async (fault, by) => {
      const { first, second } = await lastOrderMeets(fault, by);
      // Noticed at once: by the page itself, or with the other tab's receipt.
      const atOnce =
        fault === 'failed apply' || (fault === 'failed send' && by === 'tab');
      if (!atOnce) expect(first.ids).not.toEqual(second.ids);
      const asked = first.count('Heartbeat', 'toPage');
      const answered = first.count('Heartbeat', 'toServer');
      await heartbeats();
      expectLive(first, asked, answered);
      expect(first.ids).toEqual(second.ids);
      expect(unconfirmed()).toBe(0);
      // Asked for once, and only what the server cannot know: a heartbeat
      // names what this connection was handed, not what its player is owed.
      const serverKnows = fault === 'failed send' || fault === 'held back';
      expect(first.count('SessionJoin', 'toServer')).toBe(serverKnows ? 1 : 2);
      expect(first.replaced).toBe(0);
    },
  );

  it.each<Fault>(['lost on the way', 'failed send'])(
    'gives the missing order once with the next one: %s',
    async (fault) => {
      const { first, second } = await lastOrderMeets(fault, 'ally');
      await order();
      await heartbeats();
      expect([...first.ids].sort()).toEqual([...second.ids].sort());
      expect(new Set(first.ids).size).toBe(first.ids.length);
      expect(first.connections).toBe(1);
      expect(unconfirmed()).toBe(0);
    },
  );

  it.each<Fault>(['lost on the way', 'failed send'])(
    'gives the missing order once after a reconnect: %s',
    async (fault) => {
      const { first, second, before } = await lastOrderMeets(fault, 'ally');
      const replays = first.toPage.length;
      first.dropConnection();
      await settle();
      jest.advanceTimersByTime(RECONNECT_MAX_MS);
      await untilReady(first);
      expect(first.connections).toBe(2);
      expect(first.ids).toEqual(second.ids);
      // Only what was missing, on the same stream and under the same numbers.
      const again = first.toPage.slice(replays);
      const [start] = again.filter(({ kind }) => kind === 'ReplayStart');
      expect(start.replacesStream).not.toBe(true);
      expect(
        again.flatMap((frame) =>
          frame.kind === 'ReplayChunk' ? (frame.events as unknown[]) : [],
        ),
      ).toHaveLength(second.shown.length - before);
      expect(first.newestNumber).toBe(second.newestNumber);
    },
  );

  it.each<Fault>(['lost on the way', 'failed send'])(
    'shows the end of the battle within some heartbeats: %s',
    async (fault) => {
      await openBattle(authority);
      await battle.untilPhase(GamePhase.Movement);
      const only = tabOf(VIEWER);
      await during(only, fault, async () => {
        for (const playerId of ['host', 'ally'])
          await battle.order(playerId, { kind: 'Concede', side: 'player' });
        await settle();
      });
      const over = (tab: Tab) =>
        tab.shown.some(({ type }) => type === GameEventType.GameEnded);
      expect(over(tabOf('rival'))).toBe(true);
      expect(over(only)).toBe(false);
      await heartbeats();
      expect(only.connections).toBe(1);
      expect(over(only)).toBe(true);
      expect(only.ids).toEqual(tabOf('rival').ids);
    },
  );

  it('asks for nothing and repeats nothing while nothing is missing', async () => {
    await openBattle(authority);
    await battle.untilPhase(GamePhase.Movement);
    await openTab(VIEWER);
    const marks = tabs.map((tab) => tab.toPage.length);
    await heartbeats();
    tabs.forEach((tab, index) => {
      expect(tab.count('SessionJoin', 'toServer')).toBe(1);
      expect(
        tab.toPage
          .slice(marks[index])
          .filter(({ kind }) => kind !== 'Heartbeat'),
      ).toEqual([]);
    });
  });

  it('confirms again what the page has when only the receipt is lost', async () => {
    await openBattle(authority);
    await battle.untilPhase(GamePhase.Movement);
    const only = tabOf(VIEWER);
    const watcher = tabOf('rival');
    only.loseReceipts = true;
    await order();
    only.loseReceipts = false;
    expect(only.ids).toEqual(watcher.ids);
    expect(unconfirmed()).toBeGreaterThan(0);
    await heartbeats();
    expect(only.connections).toBe(1);
    expect(only.ids).toEqual(watcher.ids);
    // No order came after it, so the page has said it again.
    expect(unconfirmed()).toBe(0);
    expect(only.count('SessionJoin', 'toServer')).toBe(1);
  });

  it('lets the receipt of another tab stand for a lost one', async () => {
    await openBattle(authority);
    await battle.untilPhase(GamePhase.Movement);
    const first = tabOf(VIEWER);
    const second = await openTab(VIEWER);
    first.loseReceipts = true;
    await order();
    expect(unconfirmed()).toBe(0);
    await heartbeats();
    expect(first.connections).toBe(1);
    expect(first.ids).toEqual(second.ids);
  });

  it('shows the last order although every receipt until then was lost', async () => {
    await openBattle(authority);
    const only = tabOf(VIEWER);
    const watcher = tabOf('rival');
    only.loseReceipts = true;
    for (let step = 0; unconfirmed() < MAX_VIEWER_UNACKED; step += 1) {
      if (step > 200) throw new Error('the bound was never reached');
      // The server limits orders by the clock.
      jest.advanceTimersByTime(1_000);
      await order();
    }
    await order();
    only.loseReceipts = false;
    await heartbeats();
    expect(only.connections).toBe(1);
    expect(only.ids).toEqual(watcher.ids);
  });

  it.each<Fault | 'none'>([
    'none',
    'lost on the way',
    'failed send',
    'held back',
    'failed apply',
  ])(
    'tells the enemy nothing when an ally misses a hidden event: %s',
    async (fault) => {
      await openBattle(authority, true);
      await battle.untilPhase(GamePhase.Movement);
      const refused = await hiddenRefusal();
      // The one page of the player, who has no other to stay present with.
      const ally = tabOf('rival');
      const enemies = ['host', 'ally'].map(tabOf);
      const marks = enemies.map((tab) => tab.toPage.length);
      const before = ally.shown.length;
      if (fault === 'none') await refused();
      else await during(ally, fault, refused);
      await heartbeats();
      expect(ally.connections).toBe(1);
      const recorded = await battle.store.getEvents(CREW_MATCH);
      expect(recorded.at(-1)?.type).toBe(GameEventType.MovementInvalid);
      expect(ally.shown).toHaveLength(before + 1);
      expectOnlyHeartbeats(enemies, marks);
    },
  );

  it.each<Fault | 'none'>([
    'none',
    'lost on the way',
    'failed send',
    'held back',
  ])(
    'leaves an open question about a player when their page is repaired: %s',
    async (fault) => {
      await openBattle(authority, true);
      await battle.untilPhase(GamePhase.Movement);
      // With their team mate gone, both opponents decide about this player.
      tabOf('rival').client.close();
      await settle();
      await heartbeats(1);
      const take = { kind: 'TakeOver', slotId: 'bravo-2' } as const;
      expect(refusals(await battle.order(VIEWER, take))).toEqual([]);
      const refused = await hiddenRefusal();
      const page = tabOf(VIEWER);
      const before = page.shown.length;
      if (fault === 'none') await refused();
      else await during(page, fault, refused);
      const ask = { kind: 'MarkAway', slotId: 'bravo-1' } as const;
      expect(refusals(await battle.order('host', ask))).toEqual([]);
      await settle();
      const votes = async () =>
        (await battle.store.getMatchMeta(CREW_MATCH)).away?.votes;
      const asked = await votes();
      expect(asked).toHaveLength(1);
      const enemies = ['host', 'ally'].map(tabOf);
      const marks = enemies.map((tab) => tab.toPage.length);
      await heartbeats();
      expect(page.connections).toBe(1);
      expect(page.shown).toHaveLength(before + 1);
      expect(await votes()).toEqual(asked);
      expectOnlyHeartbeats(enemies, marks);
    },
  );

  it('does not start a stopped computer again when a page is repaired', async () => {
    await openBattle(authority, true);
    await battle.untilPhase(GamePhase.Movement);
    await during(tabOf('rival'), 'lost on the way', await hiddenRefusal());
    Reflect.set(battle.host, 'opponentFaulted', true);
    const enemies = ['host', 'ally'].map(tabOf);
    const marks = enemies.map((tab) => tab.toPage.length);
    await heartbeats();
    expect(tabOf('rival').ids).toEqual(tabOf(VIEWER).ids);
    expectOnlyHeartbeats(enemies, marks);
  });

  it('counts nothing hidden in a heartbeat, and repairs with what was told', async () => {
    await openBattle(authority, true);
    await battle.untilPhase(GamePhase.Movement);
    const first = tabOf(VIEWER);
    const second = await openTab(VIEWER);
    const marks = tabs.map((tab) => tab.toPage.length);
    let hidden = 0;
    /** The other side moves behind the ridge; this side stays put. */
    const sneak = async (): Promise<void> => {
      const unitId = battle.activeUnitId!;
      const by = battle.commander(unitId);
      const { position, facing } = battle.state.units[unitId];
      if (by === VIEWER || by === 'rival') return order();
      const answer = await battle.order(by, {
        kind: 'Move',
        unitId,
        to: { q: position.q, r: position.r - 1 },
        facing,
        movementType: MovementType.Walk,
      });
      expect(refusals(answer)).toEqual([]);
      await settle();
    };
    await during(first, 'lost on the way', async () => {
      for (let step = 0; step < 4; step += 1) {
        const recorded = (await battle.store.getEvents(CREW_MATCH)).length;
        const number = second.newestNumber;
        const frames = second.count('Event', 'toPage');
        await sneak();
        const more =
          (await battle.store.getEvents(CREW_MATCH)).length - recorded;
        const told = second.count('Event', 'toPage') - frames;
        // A number is used only for what this player is told.
        expect(second.newestNumber - number).toBe(told);
        hidden += more - told;
      }
    });
    expect(hidden).toBeGreaterThan(0);
    await heartbeats();
    tabs.forEach((tab, index) => {
      const beats = tab.toPage
        .slice(marks[index])
        .filter(({ kind }) => kind === 'Heartbeat');
      expect(beats).toHaveLength(HEARTBEATS);
      const names = beats.map(({ streamGeneration }) => streamGeneration);
      expect(new Set(names).size).toBe(1);
      // Whatever a heartbeat may count, this player has been told as much.
      const told = Math.max(
        ...tabs
          .filter(({ playerId }) => playerId === tab.playerId)
          .map(({ newestNumber }) => newestNumber),
      );
      for (const beat of beats)
        for (const value of Object.values(beat))
          if (typeof value === 'number')
            expect(value).toBeLessThanOrEqual(told);
    });
    // What repairs the tab is what the player's other tab was told, no more.
    expect(first.connections).toBe(1);
    expect(first.shown).toEqual(second.shown);
  });
});

// Only a match with a journal can go back.
describe.each([
  ['some heartbeats', false],
  ['the next order', true],
])('a rewound battle whose replay was lost, before %s', (_, orderFirst) => {
  it.each([
    ['all of it', ['ReplayStart', 'ReplayChunk', 'ReplayEnd']],
    ['its start', ['ReplayStart']],
    ['its events', ['ReplayChunk']],
    ['its end', ['ReplayEnd']],
  ])('goes back without %s', async (_part, lost) => {
    await openBattle(true);
    await battle.untilPhase(GamePhase.Movement);
    const { length } = await battle.store.getEvents(CREW_MATCH);
    for (let step = 0; step < 3; step += 1) await order();
    const only = tabOf(VIEWER);
    const number = only.newestNumber;
    only.lost = lost;
    await battle.rewindTo(length - 1);
    await settle();
    only.lost = [];
    const ally = tabOf('rival');
    // The next order takes a number that the page holds from the old stream.
    expect(
      Math.max(...ally.shown.map(({ sequence }) => sequence)),
    ).toBeLessThan(number);
    if (orderFirst) await order();
    await heartbeats();
    expect(only.connections).toBe(1);
    expect(only.client.isReady()).toBe(true);
    // An order that overtook lost events is shown before them.
    expect([...only.ids].sort()).toEqual([...ally.ids].sort());
    await order();
    expect([...only.ids].sort()).toEqual([...ally.ids].sort());
    expect(unconfirmed()).toBe(0);
  });
});

it('goes back although the new stream has reached the number it held', async () => {
  await openBattle(true);
  await battle.untilPhase(GamePhase.Movement);
  const { length } = await battle.store.getEvents(CREW_MATCH);
  for (let step = 0; step < 3; step += 1) await order();
  const only = tabOf(VIEWER);
  const ally = tabOf('rival');
  const number = only.newestNumber;
  const reached = () => Math.max(...ally.shown.map(({ sequence }) => sequence));
  expect(reached()).toBe(number);
  only.lost = ['ReplayStart', 'ReplayChunk', 'ReplayEnd', 'Event'];
  await battle.rewindTo(length - 1);
  await settle();
  while (reached() < number) await order();
  // Only the name of the stream tells the two apart now.
  expect(reached()).toBe(number);
  only.lost = [];
  expect(only.ids).not.toEqual(ally.ids);
  await heartbeats();
  expect(only.connections).toBe(1);
  expect(only.ids).toEqual(ally.ids);
});
