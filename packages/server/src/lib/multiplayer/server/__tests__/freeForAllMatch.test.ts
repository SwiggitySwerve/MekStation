/**
 * A hosted free-for-all: every seat is a side of its own, and a side that is
 * gives up leaves the battle to the others while two or more still stand.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { CreateMultiplayerMatchBodySchema } from '@/lib/api/securitySchemas';
import { buildMatchRoster } from '@/lib/multiplayer/matchRoster';
import { GamePhase, GameSide } from '@/types/gameplay';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { sidesStanding } from '@/utils/gameplay/battleSides';
import { hexDistance, hexNeighbor } from '@/utils/gameplay/hexMath';
import { DEFAULT_SENSOR_RANGE } from '@/utils/gameplay/visibility';

import {
  CrewBattle,
  fakeTimeouts,
  refusals,
} from './coopUnitControl.test-helpers';

const PLAYERS = ['host', 'guest', 'ally'] as const;
const SIDES = [GameSide.Player, GameSide.Opponent, GameSide.Third] as const;

let battle: CrewBattle;

/** Three players, each with the fixture unit on their own side. */
function threeSides(meta: IMatchMeta): IMatchMeta {
  const { unitRef } = meta.unitBootstrap![0];
  const starts = buildMatchRoster('ffa-3', {}, meta.config.mapRadius);
  return {
    ...meta,
    layout: 'ffa-3',
    playerIds: [...PLAYERS],
    sideAssignments: PLAYERS.map((playerId, index) => ({
      playerId,
      side: SIDES[index],
    })),
    seats: defaultSeats('ffa-3').map((seat, index) => ({
      ...seat,
      occupant: { playerId: PLAYERS[index], displayName: PLAYERS[index] },
      ready: true,
    })),
    unitBootstrap: starts.map(({ side, startHex }, index) => ({
      unitId: `unit-${PLAYERS[index]}`,
      unitRef,
      side,
      startHex,
    })),
  };
}

beforeEach(async () => {
  battle = await CrewBattle.open({
    versus: true,
    authority: false,
    neverJoined: ['host', 'guest'],
    meta: threeSides,
  });
  fakeTimeouts();
  for (const playerId of PLAYERS) await battle.join(playerId);
});

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

const standing = () => sidesStanding(battle.state);

it('gives every seat its own side and lets each act in turn', async () => {
  expect(standing()).toEqual(SIDES);
  await battle.untilPhase(GamePhase.Movement);
  const acted: string[] = [];
  while (battle.activeUnitId) {
    const unitId = battle.activeUnitId;
    const owner = unitId.replace('unit-', '');
    acted.push(owner);
    // Nobody else may give this unit its order.
    const other = PLAYERS.find((playerId) => playerId !== owner)!;
    expect(refusals(await battle.pass(other, unitId))).toHaveLength(1);
    expect(refusals(await battle.pass(owner, unitId))).toEqual([]);
  }
  expect(acted.sort()).toEqual([...PLAYERS].sort());
});

it('lets the third side walk after the host restarts', async () => {
  // A journaled host decides each order on a session built from its own units.
  await battle.dispose();
  battle = await CrewBattle.open({
    versus: true,
    neverJoined: ['host', 'guest'],
    meta: threeSides,
  });
  await battle.restart();
  for (const playerId of PLAYERS) await battle.join(playerId);
  await battle.untilPhase(GamePhase.Movement);
  await battle.untilActive('unit-ally');
  const { position, facing } = battle.state.units['unit-ally'];
  const walk = {
    kind: 'Move',
    unitId: 'unit-ally',
    to: hexNeighbor(position, facing),
    facing,
    movementType: 'walk',
  } as const;
  expect(refusals(await battle.order('ally', walk))).toEqual([]);
  expect(battle.state.units['unit-ally'].position).toEqual(walk.to);
});

it('fights on when a player concedes, and ends with the next one', async () => {
  const concede = (playerId: string, side: GameSide) =>
    battle.order(playerId, { kind: 'Concede', side });
  expect(refusals(await concede('guest', GameSide.Third))).toHaveLength(1);
  expect(refusals(await concede('guest', GameSide.Opponent))).toEqual([]);
  expect(await battle.ended()).toBe(false);
  expect(standing()).toEqual([GameSide.Player, GameSide.Third]);

  expect(refusals(await concede('host', GameSide.Player))).toEqual([]);
  expect(await battle.ended()).toBe(true);
  expect(battle.state.result).toMatchObject({ winner: GameSide.Third });
});

it('waits for every missing player, until the others agree on the computer', async () => {
  await battle.drop('ally');
  await battle.lose('guest');
  expect(standing()).toEqual(SIDES);
  await battle.join('guest');
  expect(battle.host.isPausedForReconnect()).toBe(true);
  for (const by of ['host', 'guest']) {
    expect(battle.commander('unit-ally')).toBe('ally');
    const answer = { kind: 'MarkSeatAi', slotId: 'charlie-1' } as const;
    expect(refusals(await battle.order(by, answer))).toEqual([]);
  }
  expect(battle.commander('unit-ally')).toBe('computer');
  expect(battle.host.isPausedForReconnect()).toBe(false);
});

it('refuses a new match whose unit names a side without a seat', () => {
  const body = (layout: '1v1' | 'ffa-3') => ({
    layout,
    config: { mapRadius: 8, turnLimit: 8 },
    unitBootstrap: [{ unitId: 'one', unitRef: 'atlas-as7-d', side: 'side-3' }],
  });
  expect(
    CreateMultiplayerMatchBodySchema.safeParse(body('ffa-3')).success,
  ).toBe(true);
  expect(CreateMultiplayerMatchBodySchema.safeParse(body('1v1')).success).toBe(
    false,
  );
});

it.each([
  ['a mission', { mission: { kind: 'base', attacker: 'player' } }],
  ['a custom objective', { customObjective: 'Hold the bridge' }],
])('takes %s only for two sides', (_, objective) => {
  const accepted = (layout: '1v1' | 'ffa-3') =>
    CreateMultiplayerMatchBodySchema.safeParse({
      layout,
      config: { mapRadius: 8, turnLimit: 8, ...objective },
    }).success;
  expect([accepted('1v1'), accepted('ffa-3')]).toEqual([true, false]);
});

it("starts sides that hide out of each other's sensor range", async () => {
  await battle.dispose();
  battle = await CrewBattle.open({
    versus: true,
    authority: false,
    neverJoined: ['host', 'guest'],
    meta: (meta) => {
      const three = threeSides(meta);
      return {
        ...three,
        config: { ...three.config, mapRadius: 12, fogOfWar: true },
      };
    },
  });
  const units = Object.values(battle.state.units);
  expect(units).toHaveLength(3);
  for (const [index, unit] of units.entries())
    for (const other of units.slice(index + 1))
      expect(hexDistance(unit.position, other.position)).toBeGreaterThan(
        DEFAULT_SENSOR_RANGE,
      );
});
