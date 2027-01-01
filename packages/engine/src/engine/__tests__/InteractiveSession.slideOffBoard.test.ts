/**
 * A unit that skids off the board is out of the battle, as one that withdrew
 * is (MegaMek 48fcb2f64 TWGameManager.java:4749-4783, Game.java:2286-2296).
 */
import { describe, expect, it } from '@jest/globals';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GameSide,
  LockState,
  MovementType,
  type IAttackInvalidPayload,
  type IGameEndedPayload,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { mayMoveOnAfterFall } from '@/utils/gameplay/movement/movingOnAfterFall';

import type { IAdaptedUnit } from '../types';

import { InteractiveSession } from '../InteractiveSession';

const RADIUS = 6;
/** Each player unit starts four hexes short of the north edge. */
const COLUMN: Readonly<Record<string, number>> = { m1: 0, v1: 3 };

const points = (value: number) => ({
  [VehicleLocation.FRONT]: value,
  [VehicleLocation.LEFT]: value,
  [VehicleLocation.RIGHT]: value,
  [VehicleLocation.REAR]: value,
  [VehicleLocation.BODY]: value,
});

function adapted(
  id: string,
  side: GameSide,
  position: IHexCoordinate,
): IAdaptedUnit {
  return {
    id,
    side,
    position,
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { center_torso: 31 },
    structure: { center_torso: 21 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [
      {
        id: `${id}-laser`,
        name: 'Medium Laser',
        shortRange: 3,
        mediumRange: 6,
        longRange: 9,
        damage: 5,
        heat: 3,
        minRange: 0,
        ammoPerTon: -1,
        destroyed: false,
      },
    ],
    walkMP: 8,
    runMP: 12,
    jumpMP: 0,
  };
}

function gameUnit(id: string, side: GameSide): IGameUnit {
  const base = {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    // No skid roll can be passed.
    piloting: 13,
    tonnage: 40,
  };
  return (
    id.startsWith('v')
      ? {
          ...base,
          unitType: UnitType.VEHICLE,
          vehicleInit: {
            motionType: GroundMotionType.TRACKED,
            originalCruiseMP: 8,
            armor: points(30),
            structure: points(10),
          },
        }
      : { ...base, unitType: UnitType.BATTLEMECH }
  ) as IGameUnit;
}

/**
 * Put each unit on its hex with recorded movement events, so the log still
 * replays. The session deploys units itself and ignores adapted positions.
 */
function place(
  interactive: InteractiveSession,
  hexes: Readonly<Record<string, IHexCoordinate>>,
) {
  let session = interactive.getSession();
  for (const [unitId, to] of Object.entries(hexes)) {
    const { turn, units } = session.currentState;
    session = appendEvent(
      session,
      createMovementDeclaredEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn,
        unitId,
        from: units[unitId]!.position,
        to,
        facing: Facing.North,
        movementType: MovementType.Stationary,
        mpUsed: 0,
        heatGenerated: 0,
      }),
    );
    session = appendEvent(
      session,
      createMovementLockedEvent(
        session.id,
        session.events.length,
        turn,
        unitId,
      ),
    );
  }
  Reflect.set(interactive, 'session', session);
}

/** A paved board, the two player units and one enemy, in the Movement phase. */
function battle(
  players: Readonly<Record<string, IHexCoordinate>>,
  size: IHexGrid['config'] = { radius: RADIUS },
) {
  const bare = createHexGrid(size);
  const grid: IHexGrid = {
    config: bare.config,
    hexes: new Map(
      Array.from(bare.hexes, ([key, hex]) => [
        key,
        { ...hex, terrain: TerrainType.Pavement },
      ]),
    ),
  };
  const session = new InteractiveSession(
    size.radius,
    30,
    new SeededRandom(7),
    grid,
    Object.entries(players).map(([id, at]) => adapted(id, GameSide.Player, at)),
    [adapted('e1', GameSide.Opponent, { q: 0, r: 3 })],
    [
      ...Object.keys(players).map((id) => gameUnit(id, GameSide.Player)),
      gameUnit('e1', GameSide.Opponent),
    ],
    {},
    () => 4,
  );
  place(session, { ...players, e1: { q: 0, r: 3 } });
  session.advancePhase();
  /** Run to the north edge, turn there and run on: the skid goes off it. */
  const skidOff = (id: string) => {
    const { q, r: from } = players[id]!;
    const path = [0, 1, 2, 3, 4].map((step) => ({ q, r: from - step }));
    const to = { q: q + 1, r: from - 4 };
    session.applyMovement(id, to, Facing.Southeast, MovementType.Run, [
      ...path,
      to,
    ]);
  };
  return { session, skidOff };
}

const START = { m1: { q: 0, r: -2 }, v1: { q: 3, r: -2 } };

const ofType = (session: InteractiveSession, type: GameEventType) =>
  session.getSession().events.filter((event) => event.type === type);

const ending = (session: InteractiveSession) => {
  const { winner, reason } = ofType(session, GameEventType.GameEnded)[0]!
    .payload as IGameEndedPayload;
  return { winner, reason };
};

function expectReplay(session: InteractiveSession) {
  const { id, events, currentState } = session.getSession();
  expect(deriveState(id, events).units).toEqual(currentState.units);
}

describe.each(['m1', 'v1'])('%s skids off the board', (id) => {
  it('is out of the battle and takes and draws no later orders', () => {
    const { session, skidOff } = battle(START);
    skidOff(id);
    const gone = session.getState().units[id]!;

    expect(gone).toMatchObject({ hasRetreated: true, destroyed: false });
    expect(gone.position).toEqual({ q: COLUMN[id], r: -6 });
    expect(ofType(session, GameEventType.UnitRetreated)).toHaveLength(1);
    expect(mayMoveOnAfterFall(gone, session.getMovementCapability(id)!)).toBe(
      false,
    );
    expect(gone.movingOnAfterFall).toBeUndefined();

    session.applyMovement(id, gone.position, Facing.South, MovementType.Walk);
    expect(session.getState().units[id]!.facing).toBe(gone.facing);
    expect(session.getState().units[id]!.position).toEqual(gone.position);
    // One event placed the unit and one is its run.
    expect(
      ofType(session, GameEventType.MovementDeclared).filter(
        (event) => (event.payload as { unitId: string }).unitId === id,
      ),
    ).toHaveLength(2);
    expect(session.isGameOver()).toBe(false);

    session.advancePhase();
    session.applyAttack('e1', id, ['e1-laser']);
    session.applyAttack(id, 'e1', [`${id}-laser`]);
    expect(ofType(session, GameEventType.AttackDeclared)).toEqual([]);
    expect(
      ofType(session, GameEventType.AttackInvalid).map(
        (event) => (event.payload as IAttackInvalidPayload).reason,
      ),
    ).toEqual(['InvalidTarget', 'InvalidTarget']);
    expectReplay(session);
  });
});

it('slides off the end of a wide rectangle, not its side', () => {
  // A hexagon of this radius ends before column 12.
  const { session, skidOff } = battle(
    { m1: { q: 12, r: -6 }, v1: { q: 0, r: -6 } },
    { radius: 10, halfWidth: 20 },
  );
  skidOff('m1');

  expect(session.getState().units.m1!.position).toEqual({ q: 12, r: -10 });
  expect(
    ofType(session, GameEventType.UnitRetreated).map(({ payload }) => payload),
  ).toEqual([expect.objectContaining({ unitId: 'm1', retreatEdge: 'north' })]);
});

describe('the last units of a side', () => {
  it('end the battle by sliding off as they do by withdrawing', () => {
    const slid = battle(START);
    slid.skidOff('m1');
    slid.skidOff('v1');
    expect(slid.session.isGameOver()).toBe(true);
    expectReplay(slid.session);

    const left = battle({ m1: { q: 0, r: -6 }, v1: { q: 3, r: -6 } });
    left.session.declareWithdrawal('m1', 'north');
    left.session.declareWithdrawal('v1', 'north');
    left.session.advancePhase();

    expect(left.session.isGameOver()).toBe(true);
    expect(ending(slid.session)).toEqual(ending(left.session));
    expect(slid.session.getResult()?.winner).toBe(GameSide.Opponent);
  });
});
