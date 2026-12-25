/**
 * A hosted match of two against two: each player orders only the unit of
 * their own seat, and a teammate commands it only while they are away.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { EngineIntent } from '@/lib/multiplayer/server/matchIntentKinds';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import {
  GameEventType,
  GamePhase,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  CREW_MATCH,
  CrewBattle,
  refusals,
  type ICrewOptions,
} from './coopUnitControl.test-helpers';

// The browser match log does not exist on the server.
jest.mock('@/lib/p2p/matchLogStorage', () => {
  const actual = jest.requireActual<typeof import('@/lib/p2p/matchLogStorage')>(
    '@/lib/p2p/matchLogStorage',
  );
  return {
    ...actual,
    matchLogStorage: {
      ...actual.matchLogStorage,
      appendEvent: jest.fn(async () => undefined),
    },
  };
});

let battle: CrewBattle;

async function open(options: ICrewOptions = {}): Promise<CrewBattle> {
  battle = await CrewBattle.open({ teams: true, ...options });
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
  return battle;
}

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

const accepted = (messages: readonly IServerMessage[]) =>
  refusals(messages).length === 0;

const log = () => battle.store.getEvents(CREW_MATCH);

const change = (
  unitId: string,
  ownerPlayerId: string,
  controllerPlayerId: string,
  reason: string,
) => ({ unitId, ownerPlayerId, controllerPlayerId, reason });

const changes = async () =>
  (await battle.controlChanges()).map((payload) => {
    const { intentId: _intentId, ...rest } = payload as { intentId?: string };
    return rest;
  });

const takeOver = (by: string, slotId: string) =>
  battle.order(by, { kind: 'TakeOver', slotId });

/** Every order that names a unit it acts with. A new kind must be added. */
const UNIT_ORDERS: {
  readonly [K in Exclude<
    EngineIntent['kind'],
    'AdvancePhase' | 'Concede' | 'GmCorrection' | 'DeclareResult'
  >]: (unitId: string) => Extract<EngineIntent, { kind: K }>;
} = {
  Move: (unitId) => ({
    kind: 'Move',
    unitId,
    to: battle.state.units[unitId].position,
    facing: battle.state.units[unitId].facing,
    movementType: 'stationary',
  }),
  Stand: (unitId) => ({ kind: 'Stand', unitId }),
  GoProne: (unitId) => ({ kind: 'GoProne', unitId }),
  ChangeAltitude: (unitId) => ({
    kind: 'ChangeAltitude',
    unitId,
    direction: 'up',
  }),
  ActivateMovementEnhancement: (unitId) => ({
    kind: 'ActivateMovementEnhancement',
    unitId,
    enhancement: 'MASC',
  }),
  TorsoTwist: (unitId) => ({ kind: 'TorsoTwist', unitId, secondaryFacing: 1 }),
  ClearTurretJam: (unitId) => ({ kind: 'ClearTurretJam', unitId }),
  ClearWeaponJam: (unitId) => ({
    kind: 'ClearWeaponJam',
    unitId,
    weaponId: 'weapon',
  }),
  SwitchStealthArmor: (unitId) => ({
    kind: 'SwitchStealthArmor',
    unitId,
    on: true,
  }),
  SwitchEquipment: (unitId) => ({ kind: 'SwitchEquipment', unitId, on: true }),
  ChooseC3Network: (unitId) => ({
    kind: 'ChooseC3Network',
    unitId,
    peerId: null,
  }),
  ChooseArrivalHex: (unitId) => ({
    kind: 'ChooseArrivalHex',
    unitId,
    hex: null,
  }),
  UnitOrder: (unitId) => ({
    kind: 'UnitOrder',
    unitId,
    order: 'dodge',
  }),
  Fly: (unitId) => ({
    kind: 'Fly',
    unitId,
    orders: { velocity: 1, altitude: 5, turns: [] },
  }),
  Attack: (attackerId) => ({
    kind: 'Attack',
    attackerId,
    targetId: 'unit-guest',
    weaponIds: ['all-weapons'],
  }),
  HexAttack: (attackerId) => ({
    kind: 'HexAttack',
    attackerId,
    hex: { q: 0, r: 0 },
    targetKind: 'woods',
    weaponIds: ['weapon'],
  }),
  Strafe: (attackerId) => ({
    kind: 'Strafe',
    attackerId,
    hexes: [{ q: 0, r: 0 }],
    weaponIds: ['weapon'],
  }),
  Bomb: (attackerId) => ({
    kind: 'Bomb',
    attackerId,
    bombing: 'dive-bomb',
    drops: [{ hex: { q: 0, r: 0 }, he: 1, cluster: 0 }],
  }),
  Physical: (attackerId) => ({
    kind: 'Physical',
    attackerId,
    targetId: 'unit-guest',
    attackType: 'punch',
  }),
  RequestSpot: (unitId) => ({
    kind: 'RequestSpot',
    unitId,
    targetId: 'unit-guest',
  }),
  Pass: (unitId) => ({ kind: 'Pass', unitId }),
  Eject: (unitId) => ({ kind: 'Eject', unitId }),
  Withdraw: (unitId) => ({ kind: 'Withdraw', unitId, edge: 'north' }),
  RevealUnit: (unitId) => ({ kind: 'RevealUnit', unitId, detail: 'exact' }),
};

describe('whose unit an order may move', () => {
  it('refuses every kind of order for a teammate unit and changes nothing', async () => {
    await open();
    await battle.untilActive('unit-host');
    const before = await log();
    // A second between the orders, so that none meets the flood limit.
    let now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    for (const make of Object.values(UNIT_ORDERS)) {
      now += 1000;
      const intent = make('unit-host');
      expect([
        intent.kind,
        refusals(await battle.order('ally', intent)),
      ]).toEqual([intent.kind, [expect.stringContaining('INVALID_INTENT')]]);
    }
    clock.mockRestore();
    expect(await log()).toEqual(before);
    expect(accepted(await battle.pass('host', 'unit-host'))).toBe(true);
  });

  it('lets each teammate order the unit of their own seat', async () => {
    await open();
    for (const [unitId, playerId, teammate] of [
      ['unit-host', 'host', 'ally'],
      ['unit-ally', 'ally', 'host'],
      ['unit-guest', 'guest', 'rival'],
      ['unit-rival', 'rival', 'guest'],
    ]) {
      await battle.untilActive(unitId);
      expect(accepted(await battle.pass(teammate, unitId))).toBe(false);
      expect(accepted(await battle.pass(playerId, unitId))).toBe(true);
    }
  });

  it('refuses a forged message, however it names the owner', async () => {
    await open();
    await battle.untilActive('unit-host');
    const before = await log();
    const forged = {
      kind: 'Pass',
      unitId: 'unit-host',
      playerId: 'host',
      ownerPlayerId: 'ally',
      controllerPlayerId: 'ally',
      slotId: 'alpha-1',
    } as const;
    expect(accepted(await battle.order('ally', forged))).toBe(false);
    expect(
      refusals(
        await battle.order('ally', forged, { claimedPlayerId: 'host' }),
      )[0],
    ).toContain('AUTH_REJECTED');
    expect(await log()).toEqual(before);
  });

  it('gives nobody the unit of a computer seat', async () => {
    await open({
      meta: (meta) => ({
        ...meta,
        playerIds: ['host', 'guest', 'rival'],
        sideAssignments: meta.sideAssignments.filter(
          ({ playerId }) => playerId !== 'ally',
        ),
        seats: meta.seats?.map((seat) =>
          seat.slotId === 'alpha-2'
            ? { ...seat, kind: 'ai', occupant: null, aiProfile: 'basic' }
            : seat,
        ),
      }),
      neverJoined: ['ally'],
    });
    const before = await log();
    expect(
      accepted(
        await battle.order('host', { kind: 'Eject', unitId: 'unit-ally' }),
      ),
    ).toBe(false);
    expect(await log()).toEqual(before);
  });
});

const ALLY_TO_HOST = change('unit-ally', 'ally', 'host', 'owner-disconnected');
const ALLY_BACK = change('unit-ally', 'ally', 'ally', 'owner-returned');

describe.each([true, false])('taking over, journal=%s', (authority) => {
  it('the host takes over a dropped teammate at once and hands back later', async () => {
    await open({ authority });
    await battle.untilActive('unit-ally');
    await battle.drop('ally');
    expect(battle.host.isPausedForReconnect()).toBe(true);
    const watcher = battle.sockets.get('guest')!;
    const from = watcher.frames.length;

    expect(accepted(await takeOver('host', 'alpha-2'))).toBe(true);

    expect(await changes()).toEqual([ALLY_TO_HOST]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(watcher.kinds(from)).toEqual(['Event', 'MatchResumed']);
    expect(accepted(await battle.pass('guest', 'unit-ally'))).toBe(false);
    // The rest of the reconnect time no longer matters.
    await battle.graceExpires();
    expect(await changes()).toEqual([ALLY_TO_HOST]);
    expect(await battle.ended()).toBe(false);

    await battle.join('ally');
    expect(accepted(await battle.pass('ally', 'unit-ally'))).toBe(false);
    expect(accepted(await battle.pass('host', 'unit-ally'))).toBe(true);
    await battle.nextPhase('host');
    expect(await changes()).toEqual([ALLY_TO_HOST, ALLY_BACK]);
    await battle.untilActive('unit-ally');
    expect(accepted(await battle.pass('host', 'unit-ally'))).toBe(false);
    expect(accepted(await battle.pass('ally', 'unit-ally'))).toBe(true);
  });

  it('a teammate stands in after the reconnect time on either side', async () => {
    await open({ authority });
    await battle.untilActive('unit-rival');
    await battle.lose('rival');
    expect(await changes()).toEqual([
      change('unit-rival', 'rival', 'guest', 'owner-disconnected'),
    ]);
    expect(await battle.ended()).toBe(false);
    expect(accepted(await battle.pass('host', 'unit-rival'))).toBe(false);
    expect(accepted(await battle.pass('guest', 'unit-rival'))).toBe(true);
  });

  it('the host drops: the battle goes on and the unit comes back', async () => {
    await open({ authority });
    await battle.untilActive('unit-host');
    await battle.lose('host');
    expect((await battle.store.getMatchMeta(CREW_MATCH)).hostPlayerId).toBe(
      'ally',
    );
    expect(await changes()).toEqual([
      change('unit-host', 'host', 'ally', 'owner-disconnected'),
    ]);
    expect(accepted(await battle.pass('ally', 'unit-host'))).toBe(true);
    await battle.join('host');
    await battle.nextPhase('ally');
    await battle.untilActive('unit-host');
    expect(accepted(await battle.pass('host', 'unit-host'))).toBe(true);
  });

  it('a restart keeps the take-over, and the replay rebuilds it', async () => {
    await open({ authority });
    await battle.untilActive('unit-ally');
    await battle.drop('ally');
    await takeOver('host', 'alpha-2');
    const before = await log();
    await battle.restart();
    for (const playerId of ['host', 'guest', 'rival'])
      await battle.join(playerId);
    expect(await log()).toEqual(before);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(accepted(await battle.pass('host', 'unit-ally'))).toBe(true);
    await battle.join('ally');
    await battle.nextPhase('host');

    const events = await log();
    const seen = events.map(
      (_, index) =>
        foldMatchSession(CREW_MATCH, events.slice(0, index + 1)).currentState
          .units['unit-ally']?.controllerPlayerId,
    );
    expect(Array.from(new Set(seen))).toEqual([undefined, 'host', 'ally']);
    // Compared as stored: JSON has no place for a field without a value.
    const stored = (state: typeof battle.state): unknown =>
      JSON.parse(JSON.stringify(state.units));
    expect(stored(foldMatchSession(CREW_MATCH, events).currentState)).toEqual(
      stored(battle.state),
    );
  });
});

describe('when nobody may take over', () => {
  it.each([
    ['a connected teammate', 'host', 'alpha-2', undefined],
    ['the own seat', 'host', 'alpha-1', 'ally'],
    ['a rival who dropped', 'host', 'bravo-1', 'guest'],
    ['a teammate, asked by someone else', 'guest', 'bravo-2', 'rival'],
    ['a seat that does not exist', 'host', 'delta-9', 'ally'],
  ])('refuses %s', async (_what, by, slotId, dropped) => {
    await open();
    if (dropped) await battle.drop(dropped);
    const before = await log();
    expect(accepted(await takeOver(by, slotId))).toBe(false);
    expect(await log()).toEqual(before);
    expect(battle.host.isPausedForReconnect()).toBe(dropped !== undefined);
  });

  it('refuses a take-over in a co-op campaign session', async () => {
    await open({
      meta: (meta) => ({
        ...meta,
        coopCampaign: {
          campaignId: 'campaign',
          state: {},
        } as unknown as IMatchMeta['coopCampaign'],
      }),
    });
    await battle.drop('ally');
    expect(accepted(await takeOver('host', 'alpha-2'))).toBe(false);
    expect(battle.host.isPausedForReconnect()).toBe(true);
  });

  it('a side whose last player is gone concedes', async () => {
    await open();
    await battle.drop('guest');
    jest.advanceTimersByTime(30_000);
    await battle.drop('rival');
    jest.advanceTimersByTime(30_000);
    await battle.idle();
    // `rival` may still come back, so `guest` alone decides nothing.
    expect(await battle.ended()).toBe(false);
    expect(battle.host.isPausedForReconnect()).toBe(true);
    jest.advanceTimersByTime(30_000);
    await battle.idle();
    expect(await battle.ended()).toBe(true);
    expect(battle.state.result).toMatchObject({ winner: 'player' });
  });

  it('a teammate who returns in time stands in for the one who did not', async () => {
    await open();
    await battle.drop('guest');
    jest.advanceTimersByTime(30_000);
    await battle.drop('rival');
    jest.advanceTimersByTime(30_000);
    await battle.join('rival');
    expect(await changes()).toEqual([
      change('unit-guest', 'guest', 'rival', 'owner-disconnected'),
    ]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
  });

  it('the computer replaces a stand-in, and the unit they held is not stuck', async () => {
    await open();
    await battle.untilActive('unit-host');
    await battle.drop('ally');
    await takeOver('host', 'alpha-2');
    await battle.drop('host');
    const { hostPlayerId } = await battle.store.getMatchMeta(CREW_MATCH);
    expect(hostPlayerId).toBe('guest');

    await battle.order(hostPlayerId, { kind: 'MarkSeatAi', slotId: 'alpha-1' });
    const paused = battle.sockets
      .get('guest')!
      .frames.filter((frame) => frame.kind === 'MatchPaused');
    expect(paused.at(-1)).toMatchObject({ pendingSlots: ['alpha-2'] });
    expect(
      accepted(
        await battle.order(hostPlayerId, {
          kind: 'MarkSeatAi',
          slotId: 'alpha-2',
        }),
      ),
    ).toBe(true);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(battle.activeUnitId).not.toBe('unit-host');
    expect(await changes()).toEqual([
      ALLY_TO_HOST,
      change('unit-host', 'host', 'computer', 'given-to-computer'),
      change('unit-ally', 'ally', 'computer', 'given-to-computer'),
    ]);
  });

  it('a player without a unit on the field does not hold up the battle', async () => {
    await open();
    await battle.untilActive('unit-ally');
    await battle.order('ally', { kind: 'Eject', unitId: 'unit-ally' });
    await battle.drop('ally');
    expect(battle.host.isPausedForReconnect()).toBe(false);
  });
});

describe('steps of a whole side', () => {
  it('no player ends a phase while a unit still has to act', async () => {
    await open();
    await battle.untilActive('unit-ally');
    const before = await log();
    expect(accepted(await battle.order('host', { kind: 'AdvancePhase' }))).toBe(
      false,
    );
    expect(await log()).toEqual(before);
  });

  it('nobody concedes while a teammate still fights', async () => {
    await open();
    const concede = (by: string) =>
      battle.order(by, { kind: 'Concede', side: 'player' });
    await battle.untilActive('unit-host');
    expect(accepted(await concede('host'))).toBe(false);
    expect(await battle.ended()).toBe(false);
    await battle.order('host', { kind: 'Eject', unitId: 'unit-host' });
    expect(accepted(await concede('host'))).toBe(false);
    expect(accepted(await concede('ally'))).toBe(true);
    expect(battle.state.result).toMatchObject({ winner: 'opponent' });
  });
});

describe('matches stored before the rule', () => {
  it('without seats keep the rule of their sides', async () => {
    await open({ meta: (meta) => ({ ...meta, seats: undefined }) });
    await battle.restart();
    for (const playerId of ['host', 'ally', 'guest', 'rival'])
      await battle.join(playerId);
    await battle.untilActive('unit-ally');
    expect(accepted(await battle.pass('guest', 'unit-ally'))).toBe(false);
    expect(accepted(await battle.pass('host', 'unit-ally'))).toBe(true);
  });

  it('with seats continue, each player with the unit of their seat', async () => {
    await open();
    await battle.untilActive('unit-ally');
    await battle.restart();
    await battle.join('guest');
    await battle.join('rival');
    // The other side is awaited, as after a lost connection.
    expect(battle.host.isPausedForReconnect()).toBe(true);
    await battle.join('host');
    await battle.join('ally');
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(accepted(await battle.pass('host', 'unit-ally'))).toBe(false);
    expect(accepted(await battle.pass('ally', 'unit-ally'))).toBe(true);
  });

  it('a player who stays away after a restart is replaced', async () => {
    await open();
    await battle.untilActive('unit-ally');
    await battle.restart();
    for (const playerId of ['host', 'guest', 'rival'])
      await battle.join(playerId);
    expect(battle.host.isPausedForReconnect()).toBe(true);
    await battle.graceExpires();
    expect(await changes()).toEqual([ALLY_TO_HOST]);
  });
});

it('the record names the unit of every seat', async () => {
  await open();
  const check = battle.store.checkMatchRecord(CREW_MATCH);
  expect(check).toMatchObject({
    kind: 'intact',
    header: {
      players: [
        { playerId: 'host', unitIds: ['unit-host'] },
        { playerId: 'ally', unitIds: ['unit-ally'] },
        { playerId: 'guest', unitIds: ['unit-guest'] },
        { playerId: 'rival', unitIds: ['unit-rival'] },
      ],
    },
  });
  expect(battle.state.phase).toBe(GamePhase.Initiative);
  expect((await log()).at(0)?.type).toBe(GameEventType.GameCreated);
  expect(battle.state.units['unit-host'].side).toBe(GameSide.Player);
});
