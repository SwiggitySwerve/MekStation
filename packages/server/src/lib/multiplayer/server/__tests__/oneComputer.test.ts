/**
 * Friends at the host's computer: one player holds several sides of a hosted
 * match, orders each of them, and gives up or loses only what is theirs.
 */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { buildMatchRoster } from '@/lib/multiplayer/matchRoster';
import { sideAssignmentsOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { GamePhase, GameSide } from '@/types/gameplay';
import {
  defaultSeats,
  type IMatchSeat,
  type TeamLayout,
} from '@/types/multiplayer/Lobby';
import { sidesStanding } from '@/utils/gameplay/battleSides';

import { describeMatchRecord } from '../matchRecord';
import {
  CREW_MATCH,
  CrewBattle,
  crewSocket,
  refusals,
} from './coopUnitControl.test-helpers';

const { Player, Opponent, Third } = GameSide;
let battle: CrewBattle;

/** A battle whose seats, in order, are played by these; null is the computer. */
async function open(layout: TeamLayout, players: readonly (string | null)[]) {
  const seated = (meta: IMatchMeta): IMatchMeta => {
    const { unitRef } = meta.unitBootstrap![0];
    const seats: IMatchSeat[] = defaultSeats(layout).map((seat, index) => {
      const playerId = players[index];
      return {
        ...seat,
        kind: playerId ? 'human' : 'ai',
        occupant: playerId ? { playerId, displayName: playerId } : null,
        ready: true,
      };
    });
    const sideAssignments = sideAssignmentsOfSeats(seats);
    return {
      ...meta,
      layout,
      seats,
      sideAssignments,
      playerIds: Array.from(new Set(players.flatMap((id) => id ?? []))),
      unitBootstrap: buildMatchRoster(layout, {}, meta.config.mapRadius).map(
        ({ side, startHex }, index) => ({
          unitId: `unit-${index + 1}`,
          unitRef,
          side,
          startHex,
        }),
      ),
    };
  };
  battle = await CrewBattle.open({
    versus: true,
    authority: false,
    neverJoined: ['host', 'guest'],
    meta: seated,
  });
  // Only the reconnect timer is simulated; the store and queue are real.
  jest.useFakeTimers({
    doNotFake: [
      'Date',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setInterval',
      'clearInterval',
    ],
  });
  for (const id of new Set(players)) if (id) await battle.join(id);
}

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

const standing = () => sidesStanding(battle.state);
const concede = (by: string, side: GameSide) =>
  battle.order(by, { kind: 'Concede', side });
const winner = () => battle.state.result?.winner;

it('takes orders for every side of the player and for no other', async () => {
  await open('ffa-3', ['host', 'guest', 'host']);
  await battle.untilPhase(GamePhase.Movement);
  const moved: string[] = [];
  while (battle.activeUnitId) {
    const unitId = battle.activeUnitId;
    const [by, other] =
      unitId === 'unit-2' ? ['guest', 'host'] : ['host', 'guest'];
    expect(refusals(await battle.pass(other, unitId))).toHaveLength(1);
    expect(refusals(await battle.pass(by, unitId))).toEqual([]);
    moved.push(unitId);
  }
  expect(moved.sort()).toEqual(['unit-1', 'unit-2', 'unit-3']);
});

it('concedes one side at a time', async () => {
  await open('ffa-3', ['host', 'guest', 'host']);
  expect(refusals(await concede('host', Opponent))).toHaveLength(1);
  expect(refusals(await concede('host', Third))).toEqual([]);
  expect(standing()).toEqual([Player, Opponent]);
  expect(refusals(await concede('host', Player))).toEqual([]);
  expect(await battle.ended()).toBe(true);
  expect(winner()).toBe(Opponent);
});

it('goes on without both sides of a missing player', async () => {
  await open('ffa-4', ['host', 'host', 'guest', 'ally']);
  await battle.lose('host');
  expect(standing()).toEqual([GameSide.Third, GameSide.Fourth]);
  expect(await battle.ended()).toBe(false);
  expect(battle.host.isPausedForReconnect()).toBe(false);
});

it('gives the battle to the last side when both others are gone', async () => {
  await open('ffa-3', ['host', 'guest', 'host']);
  await battle.lose('host');
  expect(await battle.ended()).toBe(true);
  expect(winner()).toBe(Opponent);
});

it('loses only the side on which nobody is left', async () => {
  await open('2v2', ['host', 'guest', 'host', 'host']);
  await battle.lose('host');
  expect(await battle.ended()).toBe(true);
  expect(winner()).toBe(Player);
});

it('gives each side of a missing player to the teammate there', async () => {
  await open('2v2', ['host', 'guest', 'host', 'ally']);
  await battle.lose('host');
  expect(await battle.ended()).toBe(false);
  expect(battle.commander('unit-1')).toBe('guest');
  expect(battle.commander('unit-3')).toBe('ally');
  expect(battle.host.isPausedForReconnect()).toBe(false);
});

describe('while the player of two sides is missing', () => {
  const awaited = () =>
    battle.sockets
      .get('guest')!
      .frames.flatMap((frame) =>
        frame.kind === 'MatchPaused' ? [frame.pendingSlots] : [],
      )
      .at(-1);
  const seated = async () =>
    (await battle.store.getMatchMeta(CREW_MATCH)).seats!.map(
      ({ kind, occupant }) => (kind === 'ai' ? null : occupant?.playerId),
    );
  const letComputerPlay = (slotId: string) =>
    battle.order('guest', {
      kind: 'MarkSeatAi',
      slotId,
      aiProfile: 'basic',
    });

  it('waits for both seats, and a forfeit ends it for both', async () => {
    await open('ffa-3', ['host', 'guest', 'host']);
    await battle.drop('host');
    expect(awaited()).toEqual(['alpha-1', 'charlie-1']);
    expect(
      refusals(await battle.order('guest', { kind: 'ForfeitMatch' })),
    ).toEqual([]);
    expect(await battle.ended()).toBe(true);
    expect(winner()).toBe(Opponent);
  });

  it('gives both seats to the computer, which plays on', async () => {
    await open('ffa-3', ['host', 'guest', 'host']);
    await battle.untilPhase(GamePhase.Movement);
    await battle.drop('host');
    expect(refusals(await letComputerPlay('alpha-1'))).toEqual([]);
    expect(await seated()).toEqual([null, 'guest', null]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    await battle.idle();
    if (battle.activeUnitId === 'unit-2')
      expect(refusals(await battle.pass('guest', 'unit-2'))).toEqual([]);
    await battle.idle();
    expect(battle.activeUnitId).toBeNull();
  });

  /** On one side a teammate stands in; on the other nobody is there. */
  async function oneSideCovered() {
    await open('2v2', ['host', 'guest', 'host', 'ally']);
    await battle.drop('ally');
    await battle.drop('host');
    expect(
      refusals(
        await battle.order('guest', { kind: 'TakeOver', slotId: 'alpha-1' }),
      ),
    ).toEqual([]);
    expect(awaited()).toEqual(['bravo-2', 'bravo-1']);
  }

  it('gives only the seat nobody stands in for to the computer', async () => {
    await oneSideCovered();
    expect(refusals(await letComputerPlay('bravo-1'))).toEqual([]);
    expect(await seated()).toEqual(['host', 'guest', null, 'ally']);
    expect(battle.commander('unit-1')).toBe('guest');
    expect(awaited()).toEqual(['bravo-2']);
  });

  it('forfeits only the side nobody stands in for', async () => {
    await oneSideCovered();
    expect(
      refusals(await battle.order('guest', { kind: 'ForfeitMatch' })),
    ).toEqual([]);
    expect(await battle.ended()).toBe(true);
    expect(winner()).toBe(Player);
  });
});

it('lets the host take over on either of their sides', async () => {
  await open('2v2', ['host', 'guest', 'host', 'ally']);
  await battle.drop('ally');
  const answer = await battle.order('host', {
    kind: 'TakeOver',
    slotId: 'bravo-2',
  });
  expect(refusals(answer)).toEqual([]);
  expect(battle.commander('unit-4')).toBe('host');
});

it.each([
  ['with the computer', ['host', null, 'host']],
  ['with nobody else', ['host', 'host', 'host']],
])('waits for the only player, %s', async (_case, players) => {
  await open('ffa-3', players);
  await battle.lose('host');
  expect(await battle.ended()).toBe(false);
  expect(standing()).toEqual([Player, Opponent, Third]);
  expect(battle.host.isPausedForReconnect()).toBe(true);

  await battle.join('host');
  expect(battle.host.isPausedForReconnect()).toBe(false);
});

it('is still theirs after a restart, on every side', async () => {
  await open('ffa-3', ['host', 'host', 'host']);
  await battle.untilPhase(GamePhase.Movement);
  await battle.restart();
  await battle.join('host');
  const waiting = battle.activeUnitId!;
  expect(refusals(await battle.pass('host', waiting))).toEqual([]);
  expect(battle.activeUnitId).not.toBe(waiting);
  const replay = crewSocket();
  await battle.host.sendReplay(replay, 0, 'host');
  expect(replay.kinds()).toContain('ReplayEnd');
});

/** Notes the guest as somebody who joined through the home door. */
const guestIsFromHome = () =>
  battle.store.homeGuests.keep(CREW_MATCH, {
    playerId: 'guest',
    displayName: 'guest',
    publicKey: 'public',
    privateKey: 'private',
    sessionDigest: 'digest',
  });

describe('after a restart, until the host opens the home door again', () => {
  /** The guest joined through the home door; then the server restarts. */
  async function restartWithGuest(
    layout: TeamLayout,
    players: readonly string[],
    fromHome = true,
  ) {
    await open(layout, players);
    if (fromHome) guestIsFromHome();
    await battle.restart();
    return battle.join('host');
  }
  const pauses = (socket: { readonly frames: readonly IServerMessage[] }) =>
    socket.frames.filter((frame) => frame.kind === 'MatchPaused');

  it('waits for a friend from the home network without a time', async () => {
    const host = await restartWithGuest('1v1', ['host', 'guest']);
    expect(pauses(host).at(-1)).toMatchObject({ pendingSlots: ['bravo-1'] });
    expect(pauses(host).at(-1)).not.toHaveProperty('pendingExpiresAtMs');
    await battle.graceExpires();
    expect(await battle.ended()).toBe(false);
    expect(battle.host.isPausedForReconnect()).toBe(true);

    await battle.join('guest');
    expect(battle.host.isPausedForReconnect()).toBe(false);
    // From now on a lost connection has its usual time.
    await battle.lose('guest');
    expect(await battle.ended()).toBe(true);
    expect(winner()).toBe(Player);
  });

  it('gives anybody else the usual time', async () => {
    const host = await restartWithGuest('1v1', ['host', 'guest'], false);
    expect(pauses(host).at(-1)).toHaveProperty('pendingExpiresAtMs');
    await battle.graceExpires();
    expect(await battle.ended()).toBe(true);
  });

  it('lets the host give the seat to the computer instead', async () => {
    await restartWithGuest('1v1', ['host', 'guest']);
    const answer = await battle.order('host', {
      kind: 'MarkSeatAi',
      slotId: 'bravo-1',
      aiProfile: 'basic',
    });
    expect(refusals(answer)).toEqual([]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
  });

  it('plays on while a teammate stands in for the friend', async () => {
    await restartWithGuest('2v2', ['host', 'guest', 'ally', 'rival']);
    await battle.join('ally');
    await battle.join('rival');
    await battle.idle();
    expect(battle.commander('unit-2')).toBe('host');
    expect(battle.host.isPausedForReconnect()).toBe(false);
    await battle.join('guest');
    await battle.graceExpires();
    expect(await battle.ended()).toBe(false);
  });
});

it('names the player once for each side in the record', async () => {
  await open('ffa-3', ['host', 'guest', 'host']);
  const meta = await battle.store.getMatchMeta(CREW_MATCH);
  const { players } = describeMatchRecord(meta, meta.createdAt);
  expect(
    players.map(({ playerId, side, unitIds }) => [playerId, side, unitIds]),
  ).toEqual([
    ['host', Player, ['unit-1']],
    ['host', Third, ['unit-3']],
    ['guest', Opponent, ['unit-2']],
  ]);
});
