/**
 * A vehicle that turns at speed rolls where it turns. A failure slides it and
 * whatever it meets is dealt with (MegaMek 48fcb2f64 MovePathHandler.java:
 * 3621-3790, TWGameManager.java:4730-5520).
 */
import { describe, expect, it } from '@jest/globals';

import type { IHex, IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import { executeAuthoritativeAIMovement } from '@/engine/aiMovementResolution';
import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import {
  AXIAL_DIRECTION_DELTAS,
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  RangeBracket,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createPhysicalAttackResolvedEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  lockMovementUnlessMovingOn,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { appendInteractiveMovementTerrainEffects } from '@/utils/gameplay/gameSessionMovementTerrain';
import { deriveState } from '@/utils/gameplay/gameState';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { mayMoveOnAfterFall } from '@/utils/gameplay/movement/movingOnAfterFall';
import { physicalAttackCircumstances } from '@/utils/gameplay/physicalAttacks/circumstances';
import { calculateToHit } from '@/utils/gameplay/toHit/calculate';
import { buildWeaponAttackTargetToHitState } from '@/utils/gameplay/toHit/stateHydration';

function vehicle(
  id: string,
  side: GameSide,
  motionType: GroundMotionType,
  altitude?: number,
  unitType: string = UnitType.VEHICLE,
): IGameUnit {
  const points = (value: number) => ({
    [VehicleLocation.FRONT]: value,
    [VehicleLocation.LEFT]: value,
    [VehicleLocation.RIGHT]: value,
    [VehicleLocation.REAR]: value,
    [VehicleLocation.BODY]: value,
    ...(motionType === GroundMotionType.VTOL
      ? { [VTOLLocation.ROTOR]: value }
      : {}),
  });
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
    unitType,
    tonnage: unitType === UnitType.VEHICLE ? 40 : 350,
    vehicleInit: {
      motionType,
      originalCruiseMP: 8,
      armor: points(30),
      structure: points(10),
      ...(altitude === undefined ? {} : { altitude }),
    },
  } as IGameUnit;
}

const MODES: Partial<Record<GroundMotionType, 'hover' | 'vtol'>> = {
  [GroundMotionType.HOVER]: 'hover',
  [GroundMotionType.VTOL]: 'vtol',
};

const add = (hex: IHexCoordinate, facing: number): IHexCoordinate => {
  const delta = AXIAL_DIRECTION_DELTAS[(facing % 6) as Facing];
  return { q: hex.q + delta.q, r: hex.r + delta.r };
};

interface IScene {
  readonly motionType?: GroundMotionType;
  /** Dice in the order drawn; fours after them. */
  readonly dice: readonly number[];
  /** Elevation of the second hex straight on past the turn. */
  readonly rise?: number;
  /** Fill the first hex straight on past the turn with water. */
  readonly water?: boolean;
  /** Height of a flyer above its hex. */
  readonly altitude?: number;
  /** Put another vehicle in the first hex straight on past the turn. */
  readonly other?: boolean;
  /** That vehicle has not moved: another slide pushed it there this turn. */
  readonly pushedThere?: boolean;
  /** The others are large support tanks, which share a hex with no vehicle. */
  readonly large?: boolean;
  /** Put a third vehicle in the second hex straight on past the turn. */
  readonly third?: boolean;
  /** The board ends at the turn hex, going straight on. */
  readonly boardEdge?: boolean;
}

/** Run four hexes down a paved road, turn one hexside, run one more. */
function drive({
  motionType = GroundMotionType.TRACKED,
  dice,
  rise = 0,
  water = false,
  altitude,
  other = false,
  pushedThere = false,
  large = false,
  third = false,
  boardEdge = false,
}: IScene) {
  let session = createGameSession(
    {
      mapRadius: 10,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      vehicle('v1', GameSide.Player, motionType, altitude),
      ...['v2', 'v3'].map((id) =>
        vehicle(
          id,
          GameSide.Opponent,
          GroundMotionType.TRACKED,
          undefined,
          large ? UnitType.SUPPORT_VEHICLE : UnitType.VEHICLE,
        ),
      ),
    ],
  );
  session = advancePhase(startGame(session, GameSide.Player));
  const { position, facing } = session.currentState.units.v1;
  const straight = [position];
  for (let i = 1; i <= 6; i++) {
    straight.push(add(straight[i - 1]!, facing));
  }
  const turned = ((facing + 1) % 6) as Facing;
  const turnHex = straight[4]!;
  const past = straight[5]!;
  const far = straight[6]!;
  const destination = add(turnHex, turned);
  const hexes = new Map<string, IHex>();
  for (let q = -14; q <= 14; q++) {
    for (let r = -14; r <= 14; r++) {
      const key = `${q},${r}`;
      hexes.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain:
          water && key === coordToKey(past)
            ? JSON.stringify([{ type: TerrainType.Water, level: 1 }])
            : TerrainType.Pavement,
        elevation: key === coordToKey(far) ? rise : 0,
      });
    }
  }
  if (boardEdge) {
    hexes.delete(coordToKey(past));
    hexes.delete(coordToKey(far));
  }
  const grid: IHexGrid = { config: { radius: 14 }, hexes };
  if (other) {
    // The other vehicle has moved already, so it cannot get out of the way.
    const from = session.currentState.units.v2!.position;
    session = declareMovement(
      session,
      'v2',
      from,
      past,
      Facing.North,
      MovementType.Walk,
      1,
      0,
      [from, past],
      { hexesMoved: 1 },
    );
  }
  if (pushedThere) {
    session = appendEvent(
      session,
      createPhysicalAttackResolvedEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        attackerId: 'v3',
        targetId: 'v2',
        attackType: 'charge',
        roll: 0,
        toHitNumber: 0,
        hit: false,
        displacements: [
          {
            unitId: 'v2',
            from: session.currentState.units.v2!.position,
            to: past,
            reason: 'charge',
          },
        ],
      }),
    );
  }
  if (third) {
    const from = session.currentState.units.v3!.position;
    session = declareMovement(
      session,
      'v3',
      from,
      far,
      Facing.North,
      MovementType.Walk,
      1,
      0,
      [from, far],
      { hexesMoved: 1 },
    );
  }
  const path = [...straight.slice(0, 5), destination];
  session = declareMovement(
    session,
    'v1',
    position,
    destination,
    turned,
    MovementType.Run,
    6,
    0,
    path,
    { hexesMoved: 5 },
  );
  const queue = [...dice];
  return {
    session: appendInteractiveMovementTerrainEffects(session, {
      grid,
      unitId: 'v1',
      fromFacing: facing,
      capability: {
        walkMP: 8,
        runMP: 12,
        jumpMP: 0,
        movementMode: MODES[motionType] ?? 'tracked',
      },
      d6Roller: () => queue.shift() ?? 4,
    }),
    grid,
    turnHex,
    past,
    far,
    destination,
    turned,
  };
}

const of = (session: IGameSession, type: GameEventType) =>
  session.events.filter((event) => event.type === type);

const armor = (session: IGameSession, id: string): number => {
  const state = session.currentState.units[id]!.combatState;
  if (state?.kind !== 'vehicle') throw new Error(`${id} is no vehicle`);
  return Object.values(state.state.armor).reduce(
    (sum, points) => sum + (points ?? 0),
    0,
  );
};

/** The live units are what replaying the events gives. */
function expectReplay(session: IGameSession, ids: readonly string[]) {
  const replayed = deriveState(session.id, session.events).units;
  for (const id of ids) {
    expect(replayed[id]!.position).toEqual(
      session.currentState.units[id]!.position,
    );
    expect(replayed[id]!.combatState).toEqual(
      session.currentState.units[id]!.combatState,
    );
    expect(replayed[id]!.skiddedThisTurn).toBe(
      session.currentState.units[id]!.skiddedThisTurn,
    );
  }
}

describe('a vehicle that fails its skid or sideslip roll', () => {
  it('slips a hovercraft one hex on, without motive damage or a skid', () => {
    // Target 5, rolled 4: slips by the margin of 1.
    const { session, past } = drive({
      motionType: GroundMotionType.HOVER,
      dice: [2, 2],
    });
    const unit = session.currentState.units.v1!;

    expect(unit.position).toEqual(past);
    expect(unit.hexesMovedThisTurn).toBe(5);
    expect(of(session, GameEventType.MovementInterrupted)[0]?.payload).toEqual(
      expect.objectContaining({ cause: 'sideslip', at: past }),
    );
    expect(of(session, GameEventType.MotiveDamaged)).toHaveLength(0);
    expect(unit.skiddedThisTurn).toBeFalsy();
    expectReplay(session, ['v1']);
  });

  it('takes a vehicle that skids off the board out of the battle', () => {
    const { session, turnHex } = drive({ dice: [1, 1], boardEdge: true });
    const unit = session.currentState.units.v1!;

    expect(unit.position).toEqual(turnHex);
    expect(unit.hasRetreated).toBe(true);
    expect(unit.destroyed).toBe(false);
    expect(of(session, GameEventType.UnitRetreated)).toHaveLength(1);
    expect(deriveState(session.id, session.events).units.v1!.hasRetreated).toBe(
      true,
    );
  });

  it('skids a tracked vehicle into higher ground and damages it', () => {
    const { session, past } = drive({ dice: [1, 1], rise: 1 });
    const unit = session.currentState.units.v1!;

    expect(of(session, GameEventType.MotiveDamaged)).toHaveLength(1);
    expect(unit.position).toEqual(past);
    expect(unit.skiddedThisTurn).toBe(true);
    // 40 tons into a rise: (40 + 19) / 20 = 2 points.
    expect(armor(session, 'v1')).toBe(148);
    expect(unit.pendingPSRs ?? []).toEqual([]);
    expectReplay(session, ['v1']);
  });

  // TWGameManager.java:4674: only a unit that breaks the limits is pushed on.
  it('stays in the hex of a vehicle its charge hits', () => {
    const { session, past } = drive({
      dice: [1, 1, 1, 1, 6, 6],
      other: true,
    });

    expect(session.currentState.units.v1!.position).toEqual(past);
    expect(session.currentState.units.v2!.position).toEqual(past);
    // 40 tons charging after 4 hexes: 12 to the target, 4 back.
    expect(armor(session, 'v2')).toBe(138);
    expect(armor(session, 'v1')).toBe(146);
    expectReplay(session, ['v1', 'v2']);
  });

  it('charges a unit in the way and pushes it on when it hits', () => {
    // Skid roll 2, motive roll 2, charge roll 12.
    const { session, past, far } = drive({
      dice: [1, 1, 1, 1, 6, 6],
      other: true,
      large: true,
    });

    expect(session.currentState.units.v1!.position).toEqual(past);
    expect(session.currentState.units.v2!.position).toEqual(far);
    expect(
      of(session, GameEventType.PhysicalAttackResolved)[0]?.payload,
    ).toEqual(expect.objectContaining({ targetId: 'v2', hit: true }));
    expect(armor(session, 'v2')).toBe(138);
    expectReplay(session, ['v1', 'v2']);
  });

  it('slides past a unit its charge misses', () => {
    const { session, past, far } = drive({
      dice: [1, 1, 1, 1, 1, 1],
      other: true,
    });

    expect(session.currentState.units.v1!.position).toEqual(far);
    expect(session.currentState.units.v2!.position).toEqual(past);
    expect(armor(session, 'v2')).toBe(150);
    expectReplay(session, ['v1', 'v2']);
  });

  it('pushes on a unit that another slide pushed there this turn', () => {
    // Skid roll 2, motive roll 2; the other avoids it with 12, then a rise.
    const { session, past } = drive({
      dice: [1, 1, 1, 1, 6, 6],
      pushedThere: true,
      large: true,
      rise: 1,
    });

    expect(session.currentState.units.v1!.position).toEqual(past);
    expect(session.currentState.units.v2!.position).not.toEqual(past);
    expectReplay(session, ['v1', 'v2']);
  });

  it('stops before an occupied hex when the last unit cannot give way', () => {
    // It misses the unit past the turn; the next one stands in a pit 3 deep,
    // which nothing can be pushed out of.
    const { session, turnHex, past, far } = drive({
      dice: [1, 1, 1, 1, 1, 1],
      other: true,
      third: true,
      large: true,
      rise: -3,
    });

    expect(session.currentState.units.v1!.position).toEqual(turnHex);
    expect(session.currentState.units.v2!.position).toEqual(past);
    expect(session.currentState.units.v3!.position).toEqual(far);
    expectReplay(session, ['v1', 'v2', 'v3']);
  });

  it('sinks a tracked vehicle that skids into water', () => {
    const { session, past } = drive({ dice: [1, 1], water: true });

    expect(session.currentState.units.v1!.position).toEqual(past);
    expect(session.currentState.units.v1!.destroyed).toBe(true);
    expectReplay(session, ['v1']);
  });

  it('crashes a VTOL that sideslips into a rise', () => {
    const { session, past } = drive({
      motionType: GroundMotionType.VTOL,
      altitude: 1,
      dice: [1, 1],
      rise: 3,
    });
    const unit = session.currentState.units.v1!;

    expect(unit.position).toEqual(past);
    // 6 hexes, the slid and the crash hex counted, times 40 tons over 10.
    expect(of(session, GameEventType.VTOLCrashCheck)[0]?.payload).toEqual(
      expect.objectContaining({ result: 'crashed', fallDamage: 24 }),
    );
    expect(unit.combatState).toMatchObject({ state: { altitude: 0 } });
    expectReplay(session, ['v1']);
  });

  it('makes attacks on the skidded unit 2 harder', () => {
    const { session } = drive({ dice: [1, 1] });
    const unit = session.currentState.units.v1!;
    const attacker = session.currentState.units.v2!;
    const number = (target: typeof unit) =>
      physicalAttackCircumstances(attacker, target).targetMovementModifier!;

    expect(number(unit) - number({ ...unit, skiddedThisTurn: false })).toBe(2);
  });
});

describe('a sideslip that leaves MP', () => {
  const hover = () =>
    drive({ motionType: GroundMotionType.HOVER, dice: [2, 2] });

  it('leaves the vehicle free to move on, and a skid does not', () => {
    const { session } = hover();
    const unit = session.currentState.units.v1!;
    const capability = { walkMP: 8, runMP: 12, jumpMP: 0 };

    expect(unit.movingOnAfterFall).toEqual({
      mpSpent: expect.any(Number),
      hexesMoved: 5,
    });
    expect(unit.prone).toBeFalsy();
    expect(mayMoveOnAfterFall(unit, capability)).toBe(true);
    expect(lockMovementUnlessMovingOn(session, 'v1', capability)).toBe(session);
    expect(deriveState(session.id, session.events).units.v1).toEqual(unit);

    const skidded = drive({ dice: [1, 1], rise: 1 }).session;
    expect(skidded.currentState.units.v1!.movingOnAfterFall).toBeUndefined();
  });

  it('has the computer end the move where the sideslip left it', () => {
    const { session, grid } = hover();
    const capability = { walkMP: 8, runMP: 12, jumpMP: 0 };

    const after = executeAuthoritativeAIMovement({
      session,
      grid,
      movementByUnit: new Map([['v1', capability]]),
      unitId: 'v1',
      unit: session.currentState.units.v1!,
      capability,
      botPlayer: { playMovementPhase: () => null } as never,
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
    });

    expect(
      after.events.slice(session.events.length).map((e) => e.type),
    ).toEqual([GameEventType.MovementLocked]);
  });

  it('ends the move of a wreck, a grounded flyer or a spent unit', () => {
    const unit = hover().session.currentState.units.v1!;
    const spent = unit.movingOnAfterFall!.mpSpent;
    const capability = { walkMP: 8, runMP: 12, jumpMP: 0 };
    const crashed = drive({
      motionType: GroundMotionType.VTOL,
      altitude: 1,
      dice: [1, 1],
      rise: 3,
    }).session.currentState.units.v1!;

    expect(mayMoveOnAfterFall({ ...unit, destroyed: true }, capability)).toBe(
      false,
    );
    expect(crashed.destroyed).toBeFalsy();
    expect(mayMoveOnAfterFall(crashed, capability)).toBe(false);
    expect(
      mayMoveOnAfterFall(unit, { walkMP: 1, runMP: spent, jumpMP: 0 }),
    ).toBe(false);
  });
});

describe('weapon fire at a unit that skidded', () => {
  it('adds +2', () => {
    const { session } = drive({ dice: [1, 1] });
    const unit = session.currentState.units.v1!;
    const number = (target: typeof unit) =>
      calculateToHit({
        attacker: {
          gunnery: 4,
          movementType: MovementType.Stationary,
          heat: 0,
          damageModifiers: [],
        },
        target: buildWeaponAttackTargetToHitState(target, false),
        rangeBracket: RangeBracket.Short,
        range: 2,
      }).finalToHit;

    expect(number(unit) - number({ ...unit, skiddedThisTurn: false })).toBe(2);
  });
});

describe('a vehicle that passes its roll', () => {
  it('goes where it was ordered', () => {
    const { session, destination } = drive({ dice: [6, 6] });

    expect(of(session, GameEventType.PSRResolved)).toHaveLength(1);
    expect(of(session, GameEventType.MovementInterrupted)).toHaveLength(0);
    expect(session.currentState.units.v1!.position).toEqual(destination);
    expect(session.currentState.units.v1!.pendingPSRs ?? []).toEqual([]);
  });
});
