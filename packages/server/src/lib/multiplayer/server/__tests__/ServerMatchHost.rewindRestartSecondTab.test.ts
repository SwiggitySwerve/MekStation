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

import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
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
  WARM_RECONNECT_GM as GM,
  WARM_RECONNECT_GUEST as GUEST,
  WARM_RECONNECT_MATCH_ID as MATCH_ID,
} from './warmReconnectMatch.test-helpers';
import { type IWarmReconnectWire } from './warmReconnectWire.test-helpers';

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
  // Nobody could listen yet while the first join was applied.
  const held = replaysIn(wire.latest().reads).flatMap((replay) =>
    idsOf(replay.events),
  );
  wire.client.on('streamReplaced', () => {
    held.length = 0;
  });
  // Notices such as a pause come through here too and have no id.
  wire.client.on('event', (event) => {
    held.push(...idsOf([event]));
  });
  return { wire, held };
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
  readonly numbers?: 'one lost' | 'all lost' | 'unreadable';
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
        .filter((weapon) => /laser/i.test(weapon.name))
        .slice(0, 2)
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
  const restart = async () => {
    await untilHostIdle(host);
    sent = await storedNumbers();
    const store = files.reopen();
    if (given.numbers === 'unreadable')
      jest
        .spyOn(store, 'listViewerDeliveryRecords')
        .mockRejectedValueOnce(new Error('disk failure'));
    else if (given.numbers)
      store
        .getDatabase()
        .prepare(
          `DELETE FROM mp_viewer_delivery WHERE player_id = ?
           AND delivery_sequence >= ? AND delivery_sequence <= ?`,
        )
        .run(GUEST, ...(given.numbers === 'one lost' ? [3, 3] : [0, 999]));
    const { hosts } = await recoverActiveMatches(store);
    const recovered = hosts.get(MATCH_ID);
    if (!recovered) throw new Error('Recovery built no host');
    kept = given.numbers ? sent : await storedNumbers();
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
    await other.wire.join();
    expectSecret(other);
    await finishPhase();
  } else {
    await finishPhase();
    if (given.away === 'after the phase') away.wire.drop();
    other.wire.drop();
    if (given.restart === 'after the phase') await restart();
    jest.advanceTimersByTime(RECONNECT_MAX_MS);
    if (given.returnsFirst === 'other tab') await other.wire.join();
    if (given.returnsFirst === 'new tab')
      await joinObserver(switchable.current(), MATCH_ID, GUEST, 'new-tab');
  }
  await away.wire.join();
  if (given.returnsFirst !== 'other tab') await other.wire.join();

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
      'all stored numbers were lost',
      { ...REPORTED, rewind: false, numbers: 'all lost' },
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
  ])('holds every event once when %s', async (_name, given) => {
    await withDuel((duel) => play(duel, given));
  });
});
