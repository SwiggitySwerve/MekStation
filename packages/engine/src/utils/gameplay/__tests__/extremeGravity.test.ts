/**
 * Extreme gravity: a 'Mech that moves faster than it could at 1 G rolls, and a
 * failure damages its legs without dropping it (MegaMek 48fcb2f64
 * TWGameManager.java:29907-29945, 18288-18337).
 */

import { describe, expect, it } from '@jest/globals';

import { walkRunnerMovementChecks } from '@/simulation/runner/phases/movementMidMove';
import { EngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  GameEventType,
  GameSide,
  MovementType,
  type IGameSession,
  type IGameUnit,
  type IHex,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { DEFAULT_ENVIRONMENTAL_CONDITIONS } from '@/utils/gameplay/environmentalModifiers';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import {
  appendInteractiveMovementTerrainEffects,
  forecastMovementChecks,
} from '@/utils/gameplay/gameSessionMovementTerrain';

import { createMovementDeclaredEvent } from '../gameEvents';
import { appendEvent } from '../gameSessionCore';

const ROAD = JSON.stringify([{ type: TerrainType.Road, level: 1 }]);
const CAPABILITY: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

function grid(): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -8; q <= 8; q++) {
    for (let r = -8; r <= 8; r++) {
      hexes.set(`${q},${r}`, {
        coord: { q, r },
        occupantId: null,
        terrain: TerrainType.Clear,
        elevation: 0,
      });
    }
  }
  return { config: { radius: 8 }, hexes };
}

function unit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
    armorByLocation: { left_leg: 10, right_leg: 10 },
    structureByLocation: { left_leg: 8, right_leg: 8, center_torso: 10 },
  };
}

/** A battle at `gravity` where `m1` has just run `mpUsed` MP. */
function ran(
  gravity: number,
  mpUsed: number,
  m1: Partial<IGameUnit> = {},
): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
      environmentalConditions: {
        ...DEFAULT_ENVIRONMENTAL_CONDITIONS,
        gravity,
      },
    },
    [{ ...unit('m1', GameSide.Player), ...m1 }, unit('opp', GameSide.Opponent)],
  );
  session = advancePhase(startGame(session, GameSide.Player));
  const mover = session.currentState.units.m1;
  return appendEvent(
    session,
    createMovementDeclaredEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      'm1',
      mover.position,
      { q: mover.position.q, r: mover.position.r - 3 },
      mover.facing,
      MovementType.Run,
      mpUsed,
      2,
    ),
  );
}

function resolve(
  session: IGameSession,
  map: IHexGrid = grid(),
  d6Roller = () => 1,
) {
  return appendInteractiveMovementTerrainEffects(session, {
    grid: map,
    unitId: 'm1',
    fromFacing: session.currentState.units.m1.facing,
    capability: CAPABILITY,
    d6Roller,
  });
}

function vehicleOf(motionType: GroundMotionType): Partial<IGameUnit> {
  return {
    unitType: UnitType.VEHICLE,
    vehicleInit: {
      motionType,
      engineType: EngineType.STANDARD,
      originalCruiseMP: 4,
      armor: { [VehicleLocation.FRONT]: 30 },
      structure: { [VehicleLocation.FRONT]: 5 },
    },
  } as unknown as Partial<IGameUnit>;
}

/** The clear map with `terrain` in the hex the session's move ends in. */
function endingIn(session: IGameSession, terrain: string): IHexGrid {
  const { to } = session.events[session.events.length - 1].payload as {
    to: { q: number; r: number };
  };
  const map = grid();
  const hexes = map.hexes as Map<string, IHex>;
  const key = `${to.q},${to.r}`;
  hexes.set(key, { ...hexes.get(key)!, terrain });
  return map;
}

describe('extreme gravity', () => {
  it('damages each leg by the MP spent beyond the 1 G run', () => {
    const before = ran(0.5, 9);
    const after = resolve(before);

    const added = after.events.slice(before.events.length);
    expect(
      added
        .filter((event) => event.type === GameEventType.DamageApplied)
        .map((event) => event.payload),
    ).toMatchObject([
      { location: 'left_leg', damage: 3, armorRemaining: 10 },
      { location: 'right_leg', damage: 3, armorRemaining: 10 },
    ]);
    const landed = after.currentState.units.m1;
    expect(landed.structure.left_leg).toBe(5);
    expect(landed.prone ?? false).toBe(false);
    expect(landed.pendingPSRs ?? []).toEqual([]);
  });

  it('rolls once for critical hits on each leg', () => {
    // TWGameManager.java:29957-29970: two dice for the check, two for each leg.
    let dice = 0;
    resolve(ran(0.5, 9), grid(), () => {
      dice++;
      return 1;
    });
    expect(dice).toBe(6);
  });

  it('damages the front of a vehicle and rolls for its motive system', () => {
    const before = ran(0.5, 8, vehicleOf(GroundMotionType.TRACKED));
    const added = resolve(before).events.slice(before.events.length);

    expect(
      added
        .filter((event) => event.type === GameEventType.DamageApplied)
        .map((event) => event.payload),
    ).toMatchObject([
      { location: VehicleLocation.FRONT, damage: 2, armorRemaining: 30 },
    ]);
  });

  // The road bonus spares it (TWGameManager.java:18303-18312).
  it.each([
    ['on the road all the way', 0, 4, 0],
    ['from open ground onto the road', 1, 4, 1],
    // Its first step earned the bonus, which it keeps.
    ['off the road after its first hex', 0, 2, 0],
    ['off the road at once', 0, 1, 1],
  ])('damages a vehicle that drove %s or not', (_way, roadFrom, to, checks) => {
    const session = ran(0.5, 7, vehicleOf(GroundMotionType.TRACKED));
    const { position, facing } = session.currentState.units.m1;
    const path = [0, 1, 2, 3].map((step) => ({
      q: position.q,
      r: position.r - step,
    }));
    const map = grid();
    for (const hex of path.slice(roadFrom, to)) {
      const key = `${hex.q},${hex.r}`;
      map.hexes.set(key, { ...map.hexes.get(key)!, terrain: ROAD });
    }
    const declared = {
      ...session.events[session.events.length - 1].payload,
      path,
    } as Parameters<typeof forecastMovementChecks>[1]['declared'];

    expect(
      forecastMovementChecks(session, {
        grid: map,
        declared,
        fromFacing: facing,
        mover: session.currentState.units.m1,
        capability: { ...CAPABILITY, movementMode: 'tracked' },
      })?.filter(({ reasonCode }) => reasonCode === 'extreme_gravity') ?? [],
    ).toHaveLength(checks);
  });

  // Terrain.java:342-387 by motion type; Tank.java:1494-1499 for thin snow.
  it.each([
    [GroundMotionType.TRACKED, TerrainType.Clear, 5],
    [GroundMotionType.TRACKED, TerrainType.Sand, 6],
    [GroundMotionType.TRACKED, TerrainType.Swamp, 7],
    [GroundMotionType.TRACKED, TerrainType.Ice, 9],
    [GroundMotionType.HOVER, TerrainType.Ice, 5],
    [GroundMotionType.HOVER, TerrainType.Mud, 5],
    [GroundMotionType.WHEELED, TerrainType.Snow, 6],
  ])("adds the ground to a %s vehicle's roll on %s", (motion, ground, at) => {
    const before = ran(0.5, 8, vehicleOf(motion));
    const after = resolve(before, endingIn(before, ground));

    expect(
      after.events.find((event) => event.type === GameEventType.PSRResolved)
        ?.payload,
    ).toMatchObject({ targetNumber: at });
  });

  it('is rolled by the simulator too, whose log has no roster', () => {
    const session = ran(0.5, 9);
    const events = [...session.events];
    const { state } = walkRunnerMovementChecks({
      currentState: session.currentState,
      events,
      gameId: session.id,
      grid: grid(),
      declared: session.events.at(-1)!.payload as IMovementDeclaredPayload,
      fromFacing: session.currentState.units.m1.facing,
      steps: [],
      capability: CAPABILITY,
      d6Roller: () => 1,
      environmentalConditions: session.config.environmentalConditions,
    });

    expect(state.units.m1.structure.left_leg).toBe(5);
    expect(events.length).toBeGreaterThan(session.events.length);
  });

  it('rolls nothing within the 1 G run or at 1 G', () => {
    for (const before of [ran(0.5, 6), ran(1, 6)]) {
      expect(resolve(before).events).toEqual(before.events);
    }
  });

  it("adds the ground of the hex it ends in to a 'Mech's roll", () => {
    const session = ran(0.5, 9);
    const declared = session.events[session.events.length - 1]
      .payload as Parameters<typeof forecastMovementChecks>[1]['declared'];
    const sand = grid();
    const key = `${declared.to.q},${declared.to.r}`;
    sand.hexes.set(key, { ...sand.hexes.get(key)!, terrain: TerrainType.Sand });
    expect(
      forecastMovementChecks(session, {
        grid: sand,
        declared,
        fromFacing: session.currentState.units.m1.facing,
        mover: session.currentState.units.m1,
        capability: CAPABILITY,
      }),
    ).toMatchObject([{ reasonCode: 'extreme_gravity', targetNumber: 6 }]);
  });

  it('adds 1 for thin snow under the wheels of a QuadVee only', () => {
    // QuadVee.java:500-505.
    const session = ran(0.5, 9, { isQuad: true, conversionMode: 'wheeled' });
    const { payload } = session.events[session.events.length - 1];
    const needed = (conversionMode: 'mek' | 'wheeled', level: number) =>
      forecastMovementChecks(session, {
        grid: endingIn(
          session,
          JSON.stringify([{ type: TerrainType.Snow, level }]),
        ),
        declared: payload as Parameters<
          typeof forecastMovementChecks
        >[1]['declared'],
        fromFacing: session.currentState.units.m1.facing,
        mover: {
          ...session.currentState.units.m1,
          conversionMode,
          criticalSlotManifest: {
            left_leg: [
              { slotIndex: 5, componentName: 'Wheel', destroyed: false },
            ],
          } as never,
        },
        capability: CAPABILITY,
      })?.[0]?.targetNumber;

    expect([needed('wheeled', 1), needed('wheeled', 0)]).toEqual([6, 5]);
    // On its legs: the bonus of four legs, and nothing for the snow.
    expect([needed('mek', 1), needed('mek', 0)]).toEqual([3, 3]);
  });

  it('previews the roll', () => {
    const session = ran(0.5, 9);
    const declared = session.events[session.events.length - 1].payload;
    expect(
      forecastMovementChecks(session, {
        grid: grid(),
        declared: declared as Parameters<
          typeof forecastMovementChecks
        >[1]['declared'],
        fromFacing: session.currentState.units.m1.facing,
        mover: session.currentState.units.m1,
        capability: CAPABILITY,
      }),
    ).toMatchObject([{ reasonCode: 'extreme_gravity', targetNumber: 5 }]);
  });
});
