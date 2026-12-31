/**
 * Two tabs of one player across a GM rewind, a secret enemy attack and a
 * server restart.
 *
 * The clients, the host, the rewind commit, boot recovery and both SQLite
 * files are real; only the sockets are in-process. The enemy's attack locks at
 * once and stays secret until the phase ends, so the player is sent the lock
 * first and the declaration later. A replay after the phase has them the other
 * way round. A restart must keep the numbers the player was sent, or a tab
 * that was away goes on from a number that now names another event.
 *
 * Each case compares what both tabs hold with a third tab that joins with
 * nothing: every event once, none missing.
 */

import type { InteractiveSession } from '@/engine/InteractiveSession';

import {
  MAX_VIEWER_UNACKED,
  type ViewerDeliveryCursors,
} from '@/lib/multiplayer/server/projection/ViewerDeliveryCursors';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { RECONNECT_MAX_MS } from '@/types/multiplayer/Protocol';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';

import type { ServerMatchHost } from '../ServerMatchHost';

import { recoverActiveMatches } from '../MatchRecovery';
import {
  createSwitchableHost,
  joinObserver,
  replaysIn,
} from './generationRecovery.test-helpers';
import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';
import { withDuel, type IDuelContext } from './recoveryDuel.test-helpers';
import {
  installWarmReconnectEnvironment,
  untilHostIdle,
} from './warmReconnectEnvironment.test-helpers';
import {
  commitRewind,
  seatHost,
  warmReconnectMeta,
  WARM_RECONNECT_GM as GM,
  WARM_RECONNECT_GUEST as GUEST,
  WARM_RECONNECT_MATCH_ID as MATCH_ID,
} from './warmReconnectMatch.test-helpers';
import { type IWarmReconnectWire } from './warmReconnectWire.test-helpers';

/** With hidden information, whether the guest is sent the full record. */
let mockGuestReadsAll = false;
jest.mock('../fogFrames', () => {
  const actual =
    jest.requireActual<typeof import('../fogFrames')>('../fogFrames');
  return {
    ...actual,
    fogAccess: (...[meta, viewer]: Parameters<typeof actual.fogAccess>) =>
      mockGuestReadsAll && viewer.principalId === 'guest'
        ? 'all'
        : actual.fogAccess(meta, viewer),
  };
});

/** Whether a replay numbers what was missed in the order of the record. */
let mockOlderApp = false;
let mockLiveOrders = 0;
jest.mock('../liveOrder', () => {
  const actual =
    jest.requireActual<typeof import('../liveOrder')>('../liveOrder');
  return {
    ...actual,
    inLiveOrder: (...given: Parameters<typeof actual.inLiveOrder>) => {
      mockLiveOrders += 1;
      return mockOlderApp ? [] : actual.inLiveOrder(...given);
    },
  };
});

/** Run a duel with hidden information. */
async function withHiddenDuel(
  guestReadsAll: boolean,
  run: (duel: IDuelContext) => Promise<void>,
): Promise<void> {
  // The duel is made with this same object.
  const config = warmReconnectMeta.config as { fogOfWar?: boolean };
  config.fogOfWar = true;
  mockGuestReadsAll = guestReadsAll;
  try {
    await withDuel(run);
  } finally {
    mockGuestReadsAll = false;
    delete config.fogOfWar;
  }
}

installWarmReconnectEnvironment();
jest.setTimeout(60000);

const idsOf = (events: readonly unknown[]): string[] =>
  events.flatMap((event) => {
    const { id } = event as { id?: unknown };
    return typeof id === 'string' ? [id] : [];
  });

/** A tab of the guest, and the ids of the events it holds. */
interface ITab {
  readonly wire: IWarmReconnectWire;
  readonly held: string[];
  /** The page fails once after it applied this many more events. */
  failsAfter?: number;
}

/** Open a tab whose connections do not share names with another tab's. */
async function openTab(
  name: string,
  host: ServerMatchHost,
  openGuest: IDuelContext['openGuest'],
): Promise<ITab> {
  const own = new Proxy(host, {
    get: (target, key) =>
      key === 'admitSocket'
        ? (
            ...[socket, player, connection, deferred]: Parameters<
              ServerMatchHost['admitSocket']
            >
          ) =>
            target.admitSocket(
              socket,
              player,
              `${name}-${connection}`,
              deferred,
            )
        : Reflect.get(target, key),
  });
  const wire = await openGuest(own);
  const tab: ITab = { wire, held: [] };
  // Nobody could listen yet while the first join was applied.
  const { held } = tab;
  held.push(
    ...replaysIn(wire.latest().reads).flatMap((replay) => idsOf(replay.events)),
  );
  wire.client.on('streamReplaced', () => {
    held.length = 0;
  });
  // Notices such as a pause come through here too and have no id.
  wire.client.on('event', (event) => {
    const ids = idsOf([event]);
    if (ids.length > 0 && tab.failsAfter !== undefined) {
      tab.failsAfter -= 1;
      if (tab.failsAfter < 0) {
        tab.failsAfter = undefined;
        throw new Error('The page failed');
      }
    }
    held.push(...ids);
  });
  return tab;
}

const everSent = ({ wire }: ITab): string =>
  JSON.stringify(wire.sockets.flatMap((socket) => socket.reads));

interface ICase {
  readonly rewind: boolean;
  readonly restart: 'after the phase' | 'while secret' | 'never';
  readonly away: 'after the lock' | 'after the phase';
  /** A new tab holds no number that could show a loss. */
  readonly returnsFirst: 'other tab' | 'tab that was away' | 'new tab';
  /** What the restart finds of the guest's stored numbers, if not all. */
  readonly numbers?:
    | 'one lost'
    | 'last lost'
    | 'last lost, unconfirmed'
    | 'all lost'
    | 'unreadable';
  /** The server restarts once more before the tab that was away returns. */
  readonly restartsAgain?: boolean;
  /**
   * An app from before the live order started the battle, and numbered the end
   * of the phase for a tab that was behind. The restart then brings this app.
   */
  readonly upgrades?: boolean;
  /**
   * The tab that was away returns before the restart, applies this many of the
   * events it missed, fails and is away again.
   */
  readonly failsAfter?: number;
}

async function play(
  { files, host, targetRevision, openGuest }: IDuelContext,
  given: ICase,
): Promise<void> {
  const switchable = createSwitchableHost(host);
  const turns = createHostedTurnDriver(MATCH_ID);
  // The silent seat of the duel is dropped by a rewind, and the battle would
  // then wait for the game master.
  await joinObserver(host, MATCH_ID, GM, 'gm-page');
  const other = await openTab('other', switchable.host, openGuest);
  const away = await openTab('away', switchable.host, openGuest);
  if (given.rewind) await commitRewind(files.store(), host, targetRevision);
  await turns.playToWeaponAttack(host, 'again');

  const attackerId = getActivePhaseUnitId(host.getSessionForTests())!;
  const { units } = host.getSessionForTests().currentState;
  expect(units[attackerId].side).toBe(GameSide.Player);
  const { session } = host as unknown as { session: InteractiveSession };
  await turns.submit(host, {
    intentId: 'enemy-attack',
    playerId: GM,
    intent: {
      kind: 'Attack',
      attackerId,
      targetId: Object.keys(units).find(
        (id) => units[id].side === GameSide.Opponent,
      )!,
      weaponIds: session
        .getUnitWeapons(attackerId)
        // With hidden information the units start out of range of the lasers.
        .filter((weapon) => /lrm/i.test(weapon.name))
        .map((weapon) => weapon.id),
    },
  });
  const attack = await files.store().getEvents(MATCH_ID);
  const declared = attack.find((e) => e.type === GameEventType.AttackDeclared)!;
  const locked = attack.find((e) => e.type === GameEventType.AttackLocked)!;
  expect(locked.sequence).toBeGreaterThan(declared.sequence);
  const expectSecret = (tab: ITab) => {
    expect(tab.held).toContain(locked.id);
    expect(everSent(tab)).not.toContain(declared.id);
  };
  expectSecret(other);
  expectSecret(away);

  /** Event numbers in the order the guest was sent them, as stored. */
  const storedNumbers = async () =>
    (await files.store().listViewerDeliveryRecords(MATCH_ID))
      .filter((row) => row.playerId === GUEST)
      .map((row) => row.authoritySequence);
  let sent: number[] = [];
  let kept: number[] = [];
  let switched = false;
  const restart = async () => {
    await untilHostIdle(host);
    sent = await storedNumbers();
    const isLate =
      sent.indexOf(declared.sequence) > sent.indexOf(locked.sequence);
    // An older app gave the attack the first number that was free.
    if (given.upgrades)
      expect(sent.indexOf(declared.sequence)).toBe(
        sent.indexOf(locked.sequence) + 1,
      );
    else if (given.restart === 'after the phase') expect(isLate).toBe(true);
    mockOlderApp = false;
    const store = files.reopen();
    if (given.upgrades)
      store
        .getDatabase()
        .prepare(
          `UPDATE mp_matches
           SET meta_json = json_remove(meta_json, '$.numbersInLiveOrder')`,
        )
        .run();
    await reopen(store);
    kept = given.numbers ? sent : await storedNumbers();
  };
  const loseNumbers = async (store: ReturnType<typeof files.reopen>) => {
    if (given.numbers === 'unreadable')
      jest
        .spyOn(store, 'listViewerDeliveryRecords')
        .mockRejectedValueOnce(new Error('disk failure'));
    else if (given.numbers) {
      const [from, to] = {
        'one lost': [3, 3],
        'last lost': [sent.indexOf(locked.sequence), 999],
        'last lost, unconfirmed': [sent.indexOf(locked.sequence), 999],
        'all lost': [0, 999],
      }[given.numbers];
      // Tabs confirm what they were sent; here that has to be said for them.
      if (given.numbers === 'last lost')
        await store.acknowledgeViewerDelivery({
          matchId: MATCH_ID,
          playerId: GUEST,
          deliverySequence: from,
        });
      store
        .getDatabase()
        .prepare(
          `DELETE FROM mp_viewer_delivery WHERE player_id = ?
           AND delivery_sequence >= ? AND delivery_sequence <= ?`,
        )
        .run(GUEST, from, to);
    }
  };
  const reopen = async (store: ReturnType<typeof files.reopen>) => {
    if (!switched) await loseNumbers(store);
    switched = true;
    const { hosts } = await recoverActiveMatches(store);
    const recovered = hosts.get(MATCH_ID);
    if (!recovered) throw new Error('Recovery built no host');
    seatHost(recovered);
    await joinObserver(recovered, MATCH_ID, GM, 'gm-page-again');
    switchable.use(recovered);
  };
  const finishPhase = async () => {
    await turns.finishPhase(switchable.current(), 'end');
    const { phase } = switchable.current().getSessionForTests().currentState;
    expect(phase).not.toBe(GamePhase.WeaponAttack);
  };

  if (given.away === 'after the lock') away.wire.drop();
  if (given.restart === 'while secret') {
    other.wire.drop();
    await restart();
    jest.advanceTimersByTime(RECONNECT_MAX_MS);
    mockLiveOrders = 0;
    await other.wire.join();
    expectSecret(other);
    // The history is not gone through for an attack that is still secret.
    expect(mockLiveOrders).toBe(0);
    await finishPhase();
  } else {
    if (given.upgrades) {
      mockOlderApp = true;
      // Nothing new is sent to a player who has confirmed too little.
      const { deliveryCursors } = host as unknown as {
        deliveryCursors: ViewerDeliveryCursors;
      };
      const behind = jest
        .spyOn(deliveryCursors, 'unacked')
        .mockReturnValue(MAX_VIEWER_UNACKED);
      await finishPhase();
      behind.mockRestore();
      other.wire.drop();
      await other.wire.resume();
    } else await finishPhase();
    if (given.failsAfter !== undefined) {
      const before = away.held.length;
      jest.advanceTimersByTime(RECONNECT_MAX_MS);
      away.failsAfter = given.failsAfter;
      await expect(away.wire.join()).rejects.toThrow();
      expect(away.held).toHaveLength(before + given.failsAfter);
      away.wire.drop();
    }
    if (given.away === 'after the phase') away.wire.drop();
    other.wire.drop();
    if (given.restart === 'after the phase') await restart();
    jest.advanceTimersByTime(RECONNECT_MAX_MS);
    if (given.returnsFirst === 'other tab') await other.wire.join();
    if (given.returnsFirst === 'new tab')
      await joinObserver(switchable.current(), MATCH_ID, GUEST, 'new-tab');
    if (given.restartsAgain) {
      await untilHostIdle(switchable.current());
      other.wire.drop();
      await reopen(files.reopen());
      jest.advanceTimersByTime(RECONNECT_MAX_MS);
    }
  }
  await away.wire.join();
  if (given.returnsFirst !== 'other tab' || given.restartsAgain)
    await other.wire.join();

  const fresh = await joinObserver(
    switchable.current(),
    MATCH_ID,
    GUEST,
    'fresh-tab',
  );
  const names = new Map(
    (await files.store().getEvents(MATCH_ID)).map((event) => [
      event.id,
      `${event.sequence} ${event.type}`,
    ]),
  );
  const holds = (ids: readonly string[]) =>
    ids.map((id) => names.get(id) ?? id).sort();
  const whole = holds(idsOf(fresh.latestReplay().events));
  expect(whole).toContain(names.get(declared.id));
  expect({
    other: holds(other.held),
    away: holds(away.held),
    kept,
  }).toEqual({ other: whole, away: whole, kept: sent });
}

const REPORTED: ICase = {
  rewind: true,
  restart: 'after the phase',
  away: 'after the lock',
  returnsFirst: 'other tab',
};

describe('a second tab after a rewind and a restart', () => {
  it.each<[string, ICase]>([
    ['it comes back second', REPORTED],
    ['it comes back first', { ...REPORTED, returnsFirst: 'tab that was away' }],
    [
      'it had seen the attack revealed',
      { ...REPORTED, away: 'after the phase' },
    ],
    [
      'the attack is still secret at the restart',
      { ...REPORTED, restart: 'while secret' },
    ],
    ['the server did not restart', { ...REPORTED, restart: 'never' }],
    ['nothing was rewound', { ...REPORTED, rewind: false }],
    [
      'one stored number was lost',
      {
        ...REPORTED,
        rewind: false,
        numbers: 'one lost',
        returnsFirst: 'new tab',
      },
    ],
    [
      'the last stored numbers were lost',
      {
        ...REPORTED,
        rewind: false,
        numbers: 'last lost',
        returnsFirst: 'new tab',
      },
    ],
    [
      'all stored numbers were lost',
      { ...REPORTED, rewind: false, numbers: 'all lost' },
    ],
    [
      'all stored numbers were lost and a new tab comes first',
      {
        ...REPORTED,
        rewind: false,
        numbers: 'all lost',
        returnsFirst: 'new tab',
      },
    ],
    [
      'the last stored numbers were lost, nothing shows it and a new tab comes first',
      {
        ...REPORTED,
        rewind: false,
        numbers: 'last lost, unconfirmed',
        returnsFirst: 'new tab',
      },
    ],
    [
      'stored numbers were lost and the server restarts twice',
      {
        ...REPORTED,
        rewind: false,
        numbers: 'one lost',
        restartsAgain: true,
      },
    ],
    [
      'the same after a rewind',
      { ...REPORTED, numbers: 'one lost', restartsAgain: true },
    ],
    [
      'the stored numbers cannot be read',
      {
        ...REPORTED,
        rewind: false,
        numbers: 'unreadable',
        returnsFirst: 'new tab',
      },
    ],
    [
      'an older app gave the numbers',
      { ...REPORTED, rewind: false, upgrades: true },
    ],
    [
      'an older app gave the numbers, all were lost and a new tab comes first',
      {
        ...REPORTED,
        rewind: false,
        upgrades: true,
        numbers: 'all lost',
        returnsFirst: 'new tab',
      },
    ],
    ...[1, 2, 3, 4, 5, 6, 7].flatMap((failsAfter): [string, ICase][] => [
      [
        `it failed after ${failsAfter} of the missed events`,
        { ...REPORTED, rewind: false, failsAfter },
      ],
      [
        `it failed after ${failsAfter} of the missed events, all numbers were lost and a new tab comes first`,
        {
          ...REPORTED,
          rewind: false,
          failsAfter,
          numbers: 'all lost',
          returnsFirst: 'new tab',
        },
      ],
      [
        `an older app gave the numbers, it failed after ${failsAfter} of the missed events, all were lost and a new tab comes first`,
        {
          ...REPORTED,
          rewind: false,
          upgrades: true,
          failsAfter,
          numbers: 'all lost',
          returnsFirst: 'new tab',
        },
      ],
      [
        `an older app gave the numbers, it failed after ${failsAfter} of the missed events, one was lost and the server restarts twice`,
        {
          ...REPORTED,
          rewind: false,
          upgrades: true,
          failsAfter,
          numbers: 'one lost',
          restartsAgain: true,
        },
      ],
    ]),
  ])('holds every event once when %s', async (_name, given) => {
    await withDuel((duel) => play(duel, given));
  });

  it.each<[string, Partial<ICase>]>([
    ['another old tab comes first', {}],
    ['a new tab comes first', { returnsFirst: 'new tab' }],
    // What a launch from the lobby leaves: it ends the storing of numbers.
    [
      'a new tab comes first and no numbers were stored',
      { returnsFirst: 'new tab', numbers: 'all lost' },
    ],
  ])(
    'holds every event once when it reads all of a battle with hidden information and %s',
    async (_name, given) => {
      await withHiddenDuel(true, (duel) =>
        play(duel, { ...REPORTED, rewind: false, ...given }),
      );
    },
  );

  it('starts every tab again if nobody can tell how the battle was numbered', async () => {
    await withDuel(async ({ files, host }) => {
      const store = files.store();
      expect((await store.getMatchMeta(MATCH_ID)).numbersInLiveOrder).toBe(
        true,
      );
      expect(await host.startOldBattleAgain()).toBe(false);
      jest
        .spyOn(store, 'getMatchMeta')
        .mockRejectedValueOnce(new Error('disk failure'));
      expect(await host.startOldBattleAgain()).toBe(true);
    });
  });

  it('gets only what it missed of a side with hidden information', async () => {
    await withHiddenDuel(false, async ({ files, host, openGuest }) => {
      const switchable = createSwitchableHost(host);
      const turns = createHostedTurnDriver(MATCH_ID);
      const other = await openTab('other', switchable.host, openGuest);
      const away = await openTab('away', switchable.host, openGuest);
      away.wire.drop();
      const before = away.held.length;
      await turns.playToWeaponAttack(host, 'again');
      await untilHostIdle(host);
      other.wire.drop();
      const { hosts } = await recoverActiveMatches(files.reopen());
      const recovered = hosts.get(MATCH_ID)!;
      seatHost(recovered);
      switchable.use(recovered);

      const received = async ({ wire }: ITab): Promise<number> => {
        jest.advanceTimersByTime(RECONNECT_MAX_MS);
        await wire.join();
        const { events } = replaysIn(wire.latest().reads).at(-1)!;
        wire.drop();
        return events.length;
      };
      // Nobody knows after a restart which stream the player was sent.
      const whole = await received(other);
      expect(whole).toBeGreaterThan(before);
      expect(await received(away)).toBe(whole - before);
      expect(await received(other)).toBe(0);
      expect(await received(away)).toBe(0);
      const fresh = await joinObserver(recovered, MATCH_ID, GUEST, 'fresh-tab');
      const all = idsOf(fresh.latestReplay().events);
      expect(all).toHaveLength(whole);
      expect([other.held, away.held]).toEqual([all, all]);

      await recovered.handleSessionJoin(
        fresh.socket,
        GUEST,
        undefined,
        MATCH_ID,
        whole,
        REPLAY_FIDELITY_READER_MAX_VERSION,
        fresh.latestReplay().streamGeneration,
      );
      const { events, replacesStream } = fresh.latestReplay();
      expect([events.length, replacesStream]).toEqual([whole, true]);
    });
  });
});
