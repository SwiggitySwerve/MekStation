/**
 * A 'Mech shoved off a ledge onto another unit. MegaMek 48fcb2f64
 * TWGameManager.java:9445-9545 and 9593-9690: from two levels up it may hit
 * the unit below, which then takes damage and is pushed out of the hex; on a
 * miss it lands in the next free hex instead.
 */
import type {
  IDamageAppliedPayload,
  IGameEvent,
  IGameSession,
  IGameUnit,
  IPhysicalAttackResolvedPayload,
  IPSRTriggeredPayload,
  IUnitFellPayload,
} from '@/types/gameplay';

import { applyPhysicalAttackResolution } from '@/simulation/runner/phases/physicalAttackResolution';
import { EngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType as Event,
  GameSide,
  type IHexGrid,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';

import { createMovementDeclaredEvent } from '../gameEvents';
import {
  createGameSession,
  hydrateGameSessionFromEvents,
  startGame,
} from '../gameSessionCore';
import { appendEvent } from '../gameSessionEvents';
import { resolvePhysicalAttackDeclaration } from '../gameSessionPhysicalResolution';
import { createHexGrid } from '../hexGrid';
import { createDiceRoll } from '../hitLocation';
import { gridForForcedMovement } from '../movement/occupancy';
import { resolvePhysicalAttack } from '../physicalAttacks';

type VehicleArmor = NonNullable<IGameUnit['vehicleInit']>['armor'];

const PUSHER = 'p';
const SHOVED = 'o';
const BELOW = 'o2';

/** The pusher faces north; the shoved 'Mech stands on the edge above BELOW. */
const HEXES = {
  [PUSHER]: { q: 0, r: 0 },
  [SHOVED]: { q: 0, r: -1 },
  [BELOW]: { q: 0, r: -2 },
};

function board(drop: number): IHexGrid {
  const grid = createHexGrid({ radius: 5 });
  for (const [key, hex] of grid.hexes) {
    if (hex.coord.r >= -1) grid.hexes.set(key, { ...hex, elevation: drop });
  }
  return grid;
}

function battle(below: Partial<IGameUnit> = {}): IGameSession {
  const units = [
    turnUnit(PUSHER),
    turnUnit(SHOVED, { tonnage: 60 }),
    turnUnit(BELOW, below),
  ];
  const session = startGame(
    createGameSession(
      {
        mapRadius: 5,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      units,
      { id: 'ledge', sequencedTurns: true },
    ),
    GameSide.Player,
  );
  return Object.entries(HEXES).reduce(
    (current, [id, to]) =>
      appendEvent(
        current,
        createMovementDeclaredEvent(
          current.id,
          current.events.length,
          current.currentState.turn,
          id,
          current.currentState.units[id].position,
          to,
          Facing.North,
          MovementType.Stationary,
          0,
          0,
        ),
      ),
    session,
  );
}

/** Dice for the push itself, then the script; sixes when it runs out. */
function dice(script: readonly number[]) {
  const values = [6, 6, ...script];
  let drawn = 0;
  return () => values[drawn++] ?? 6;
}

function push(
  session: IGameSession,
  drop: number,
  script: readonly number[],
  grid = board(drop),
) {
  const roll = dice(script);
  const context = { attackerTonnage: 50, pilotingSkill: 5 };
  const after = resolvePhysicalAttackDeclaration({
    session,
    declaration: {
      id: 'declared',
      gameId: session.id,
      sequence: session.events.length,
      timestamp: '',
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      type: Event.PhysicalAttackDeclared,
      payload: {
        attackerId: PUSHER,
        targetId: SHOVED,
        attackType: 'push',
        toHitNumber: 4,
      },
    },
    contextByAttacker: new Map([
      [PUSHER, context],
      [SHOVED, context],
      [BELOW, context],
    ]),
    diceRoller: () => createDiceRoll(roll(), 6),
    grid,
    turn: session.currentState.turn,
  });
  return { after, added: after.events.slice(session.events.length) };
}

const payloads = <T>(events: readonly IGameEvent[], type: Event) =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as T);
const resolved = (events: readonly IGameEvent[]) =>
  payloads<IPhysicalAttackResolvedPayload>(
    events,
    Event.PhysicalAttackResolved,
  )[0];
const hitsOn = (events: readonly IGameEvent[], id: string) =>
  payloads<IDamageAppliedPayload>(events, Event.DamageApplied)
    .filter(({ unitId }) => unitId === id)
    .map(({ damage }) => damage);

/** Collision roll 4+3 against 7, then three groups on the punch table. */
const HIT = [4, 3, 3, 3, 3];
const MISS = [3, 3];

describe("a 'Mech shoved onto a unit two levels below", () => {
  it('hurts the unit below and pushes it out of the hex', () => {
    const { added, after } = push(battle(), 2, HIT);
    // Two levels times six for 60 tons, in 5-point groups.
    expect(hitsOn(added, BELOW)).toEqual([5, 5, 2]);
    expect(resolved(added)).toMatchObject({
      fallsOnUnits: [
        {
          unitId: SHOVED,
          targetId: BELOW,
          toHitNumber: 7,
          roll: 7,
          hit: true,
          damage: 12,
        },
      ],
      displacements: [
        { unitId: SHOVED, to: HEXES[BELOW], reason: 'push' },
        { unitId: BELOW, from: HEXES[BELOW], reason: 'fallen_on' },
        { unitId: PUSHER, to: HEXES[SHOVED] },
      ],
    });
    const { units } = after.currentState;
    expect(units[SHOVED].position).toEqual(HEXES[BELOW]);
    expect(units[BELOW].position).toEqual({ q: 0, r: -3 });
    expect(units[BELOW].pendingPSRs).toMatchObject([
      { reasonCode: PSRTrigger.FallenOn, additionalModifier: 2 },
    ]);
  });

  it('lands the falling unit on its back', () => {
    const { added, after } = push(battle(), 2, HIT);
    const [fell] = payloads<IUnitFellPayload>(added, Event.UnitFell);
    // Three times six; the roll for a side is skipped.
    expect(fell).toMatchObject({
      unitId: SHOVED,
      fallDamage: 18,
      newFacing: Facing.South,
    });
    expect(after.currentState.units[SHOVED].prone).toBe(true);
  });

  it('misses: the unit below is untouched and the other lands beside it', () => {
    const { added, after } = push(battle(), 2, MISS);
    expect(hitsOn(added, BELOW)).toEqual([]);
    expect(resolved(added).fallsOnUnits).toMatchObject([
      { hit: false, roll: 6, toHitNumber: 7 },
    ]);
    const { units } = after.currentState;
    expect(units[BELOW].position).toEqual(HEXES[BELOW]);
    expect(units[BELOW].pendingPSRs ?? []).toEqual([]);
    expect(units[SHOVED].position).toEqual({ q: 0, r: -3 });
    expect(units[SHOVED].prone).toBe(true);
    expect(units[PUSHER].position).toEqual(HEXES[SHOVED]);
  });

  it('hits a vehicle without a roll', () => {
    const { added } = push(
      battle({
        unitType: UnitType.VEHICLE,
        vehicleInit: {
          motionType: GroundMotionType.TRACKED,
          engineType: EngineType.STANDARD,
          originalCruiseMP: 4,
          armor: { [VehicleLocation.FRONT]: 30 } as VehicleArmor,
          structure: { [VehicleLocation.FRONT]: 5 } as VehicleArmor,
        },
      }),
      2,
      // The front, for each of three groups.
      [3, 3, 3, 3, 3, 3],
    );
    expect(resolved(added).fallsOnUnits).toEqual([
      { unitId: SHOVED, targetId: BELOW, hit: true, damage: 12 },
    ]);
    expect(hitsOn(added, BELOW)).toEqual([5, 5, 2]);
  });

  it('still pushes the unit on from one level up', () => {
    const { added, after } = push(battle(), 1, []);
    expect(resolved(added).fallsOnUnits).toBeUndefined();
    expect(resolved(added).displacements?.map(({ reason }) => reason)).toEqual([
      'push',
      'domino',
      'push',
    ]);
    expect(after.currentState.units[BELOW].position).toEqual({ q: 0, r: -3 });
  });

  it('keeps its record through storage', () => {
    const session = battle();
    const { added } = push(session, 2, HIT);
    expect(() =>
      hydrateGameSessionFromEvents(
        session.id,
        JSON.parse(JSON.stringify([...session.events, ...added])),
      ),
    ).not.toThrow();
  });

  it.each([
    ['hits', HIT],
    ['misses', MISS],
  ])('%s in the simulator with the same dice', (_name, script) => {
    const session = battle();
    const played = push(session, 2, script);
    const roll = dice(script);
    const events: IGameEvent[] = [...session.events];
    const { units } = session.currentState;
    const attackInput = {
      attackerTonnage: 50,
      pilotingSkill: 5,
      componentDamage: units[PUSHER].componentDamage,
      attackType: 'push' as const,
    } as Parameters<typeof resolvePhysicalAttack>[0];
    const { state } = applyPhysicalAttackResolution({
      state: session.currentState,
      events,
      gameId: session.id,
      unitId: PUSHER,
      unit: units[PUSHER],
      target: units[SHOVED],
      attackType: 'push',
      attackInput,
      result: resolvePhysicalAttack(attackInput, roll),
      d6Roller: roll,
      grid: gridForForcedMovement(board(2), units),
      declaredTwoHandedZweihander: false,
      targetHasINarcPods: false,
    });
    const added = events.slice(session.events.length);
    expect(resolved(added).fallsOnUnits).toEqual(
      resolved(played.added).fallsOnUnits,
    );
    expect(resolved(added).displacements).toEqual(
      resolved(played.added).displacements,
    );
    expect(hitsOn(added, BELOW)).toEqual(hitsOn(played.added, BELOW));
    for (const id of [PUSHER, SHOVED, BELOW]) {
      const other = played.after.currentState.units[id];
      expect(state.units[id]).toMatchObject({
        position: other.position,
        prone: other.prone,
        armor: other.armor,
      });
    }
  });
});

describe("'Mechs shoved into water", () => {
  /** Flat ground, with water north of the pusher. */
  function lake(): IHexGrid {
    const grid = board(0);
    for (const [key, hex] of grid.hexes) {
      if (hex.coord.r <= -1) grid.hexes.set(key, { ...hex, terrain: 'water' });
    }
    return grid;
  }
  const waterRolls = (events: readonly IGameEvent[]) =>
    payloads<IPSRTriggeredPayload>(events, Event.PSRTriggered)
      .filter(({ reasonCode }) => reasonCode === PSRTrigger.EnteringWater)
      .map(({ unitId }) => unitId);

  it('rolls for every unit the push puts in a water hex', () => {
    const { added } = push(battle(), 0, [], lake());
    expect(waterRolls(added)).toEqual([SHOVED, BELOW, PUSHER]);
  });

  it('rolls the same in the simulator', () => {
    const session = battle();
    const { units } = session.currentState;
    const events = [...session.events];
    const roll = dice([]);
    const attackInput = {
      attackerTonnage: 50,
      pilotingSkill: 5,
      componentDamage: units[PUSHER].componentDamage,
      attackType: 'push' as const,
    } as Parameters<typeof resolvePhysicalAttack>[0];
    applyPhysicalAttackResolution({
      state: session.currentState,
      events,
      gameId: session.id,
      unitId: PUSHER,
      unit: units[PUSHER],
      target: units[SHOVED],
      attackType: 'push',
      attackInput,
      result: resolvePhysicalAttack(attackInput, roll),
      d6Roller: roll,
      grid: gridForForcedMovement(lake(), units),
      declaredTwoHandedZweihander: false,
      targetHasINarcPods: false,
    });
    expect(waterRolls(events.slice(session.events.length))).toEqual([
      SHOVED,
      BELOW,
      PUSHER,
    ]);
  });
});
