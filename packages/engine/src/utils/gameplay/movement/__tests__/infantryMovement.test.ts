/**
 * Real catalog platoons and squads moving through the range projection and the
 * commit validator that battles use.
 */
import { describe, expect, it } from '@jest/globals';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import {
  catalogUnit,
  movementOnlyUnit,
} from '@/engine/adapters/__tests__/catalogTurnUnit.test-support';
import {
  Facing,
  MovementType,
  type IHexCoordinate,
  type IHexGrid,
  type IUnitGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  calculateMovementHeat,
  calculateTMM,
  deriveReachableHexes,
} from '@/utils/gameplay/movement';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { canFall } from '@/utils/gameplay/movement/terrainPsrTriggers';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { calculateAttackerMovementModifier } from '@/utils/gameplay/toHit/movementModifiers';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer.smallUnits';

import {
  createHexGrid,
  unitAtOrigin,
} from './battlemechMovementTerrain.test-helpers';

const FOOT = 'infantry/clan-foot-infantry-ad-hoc-point.json';
const NO_MP = 'infantry/ceremonial-platoon-mg-heavy.json';
const JUMP = 'infantry/anti-mech-jump-infantry-third-ueda-infantry.json';
const MOTORIZED = 'infantry/bandit-motorized-point-rifle.json';
const TRACKED =
  'infantry/bridge-builder-engineers-take-the-time-iii-chi;-forty-eighth-division.json';
const WHEELED = 'infantry/clan-mechanized-wheeled-point-laser-advanced.json';
const HOVER = 'infantry/clan-mechanized-hover-point-er-laser-advanced.json';
const ARTILLERY = 'infantry/clan-field-artillery-point-tracked-thumper.json';
const SCUBA = 'infantry/frogmen-blue-water-marine-response-teams-frogmen.json';
const SQUAD = 'battlearmor/Djinn Battle Armor (Sqd4).json';

const EAST: IHexCoordinate = { q: 1, r: 0 };
const TWO_EAST: IHexCoordinate = { q: 2, r: 0 };

/** A catalog unit as a session holds it, with its movement capability. */
function platoon(rel: string): {
  unit: IUnitGameState;
  capability: ReturnType<typeof toMovementCapability>;
} {
  const adapted = movementOnlyUnit(catalogUnit(rel));
  return {
    unit: { ...unitAtOrigin(), id: adapted.id, unitType: adapted.unitType },
    capability: toMovementCapability(adapted),
  };
}

type Feature = readonly [TerrainType, number];

/** A clear map with the given features and elevation on some hexes. */
function board(
  hexes: readonly (readonly [IHexCoordinate, readonly Feature[], number?])[],
): IHexGrid {
  const grid = createHexGrid({ radius: 6 });
  const next = new Map(grid.hexes);
  for (const [coord, features, elevation] of hexes) {
    const hex = next.get(coordToKey(coord))!;
    next.set(coordToKey(coord), {
      ...hex,
      elevation: elevation ?? hex.elevation,
      terrain:
        features.length === 0
          ? hex.terrain
          : terrainStringFromFeatures(
              features.map(([type, level]) => ({ type, level })),
            ),
    });
  }
  return { ...grid, hexes: next };
}

/** The commit validator's answer for one declared move. */
function commit(
  rel: string,
  grid: IHexGrid,
  to: IHexCoordinate = EAST,
  movementType: MovementType = MovementType.Walk,
): ReturnType<typeof validateCommittedMovement> {
  const { unit, capability } = platoon(rel);
  return validateCommittedMovement({
    unit,
    capability,
    grid,
    to,
    facing: Facing.Southeast,
    movementType,
  });
}

/** MP the move into the east hex costs, or `'no'` when it is refused. */
function cost(
  rel: string,
  features: readonly Feature[],
  elevation = 0,
  movementType: MovementType = MovementType.Walk,
): number | 'no' {
  const result = commit(
    rel,
    board([[EAST, features, elevation]]),
    EAST,
    movementType,
  );
  return result.valid ? result.mpCost : 'no';
}

describe('a platoon with 0 MP', () => {
  it('moves one hex through any terrain it may enter', () => {
    expect(cost(NO_MP, [])).toBe(1);
    expect(cost(NO_MP, [[TerrainType.HeavyWoods, 1]])).toBe(1);
    expect(cost(NO_MP, [[TerrainType.Rough, 1]])).toBe(1);
    expect(cost(NO_MP, [], 1)).toBe(1);
  });

  it('moves no further, up no cliff-high step and into no water', () => {
    expect(commit(NO_MP, board([]), TWO_EAST).valid).toBe(false);
    expect(cost(NO_MP, [], 2)).toBe('no');
    expect(cost(NO_MP, [[TerrainType.Water, 1]])).toBe('no');
    expect(cost(NO_MP, [], 0, MovementType.Run)).toBe('no');
  });

  it('moves one hex when it comes from the editor', () => {
    const design = serializeCustomSmallUnitState(
      {
        ...createDefaultInfantryState({ name: 'Probe A' }),
        secondaryWeapon: 'Support Laser',
        secondaryWeaponId: 'inf-support-laser',
        secondaryWeaponCount: 2,
      },
      { id: 'custom-probe', chassis: 'Probe', variant: 'A', era: 'Dark Age' },
    );
    const adapted = movementOnlyUnit({ ...design } as unknown as IFullUnit);
    const move = (to: IHexCoordinate) =>
      validateCommittedMovement({
        unit: { ...unitAtOrigin(), id: adapted.id, unitType: adapted.unitType },
        capability: toMovementCapability(adapted),
        grid: board([]),
        to,
        facing: Facing.Southeast,
        movementType: MovementType.Walk,
      });
    expect(adapted.walkMP).toBe(0);
    expect(move(EAST)).toMatchObject({ valid: true, mpCost: 1 });
    expect(move(TWO_EAST).valid).toBe(false);
  });

  it('shows its one hex in the range overlay', () => {
    const { unit, capability } = platoon(NO_MP);
    const reachable = deriveReachableHexes(
      unit,
      MovementType.Walk,
      board([]),
      capability,
    ).filter((hex) => hex.reachable);
    expect(reachable.length).toBe(6);
  });
});

// MoveStep.java:2481-2494.
describe('a platoon with 1 MP', () => {
  const ROUGH: readonly Feature[] = [[TerrainType.Rough, 1]];

  it('walks its first hex whatever that costs', () => {
    expect(cost(FOOT, [])).toBe(1);
    expect(cost(FOOT, ROUGH)).toBe(1);
    expect(cost(FOOT, ROUGH, 1)).toBe(1);
    expect(cost(SQUAD, ROUGH)).toBe(1);
  });

  it('goes no further, up no cliff-high step and into no water', () => {
    expect(commit(FOOT, board([[EAST, ROUGH]]), TWO_EAST).valid).toBe(false);
    expect(cost(FOOT, [], 2)).toBe('no');
    expect(cost(FOOT, [[TerrainType.Water, 1]])).toBe('no');
  });

  it('shows that hex in the range overlay', () => {
    const { unit, capability } = platoon(FOOT);
    const reachable = deriveReachableHexes(
      unit,
      MovementType.Walk,
      board([[EAST, ROUGH, 1]]),
      capability,
    ).filter((hex) => hex.reachable);
    expect(reachable.length).toBe(6);
  });
});

it('gives a tracked artillery platoon with 1 MP the hex it faces', () => {
  const { unit, capability } = platoon(ARTILLERY);
  expect(capability.walkMP).toBe(1);
  const result = validateCommittedMovement({
    unit: { ...unit, facing: Facing.Southeast },
    capability,
    grid: board([[EAST, [[TerrainType.Rough, 1]], 1]]),
    to: EAST,
    facing: Facing.Southeast,
    movementType: MovementType.Walk,
  });
  expect([result.valid, result.mpCost]).toEqual([true, 1]);
});

it('lets 3 MP infantry walk one hex of 4 MP, but not after another hex', () => {
  const steep: readonly Feature[] = [[TerrainType.Rough, 1]];
  expect(cost(MOTORIZED, steep, 1)).toBe(3);
  expect(commit(MOTORIZED, board([[TWO_EAST, steep, 1]]), TWO_EAST).valid).toBe(
    false,
  );
});

describe('infantry terrain', () => {
  it('keeps platoons and squads that cannot swim out of water', () => {
    for (const rel of [FOOT, MOTORIZED, TRACKED, WHEELED, SQUAD]) {
      expect([rel, cost(rel, [[TerrainType.Water, 1]])]).toEqual([rel, 'no']);
    }
    expect(cost(HOVER, [[TerrainType.Water, 2]])).toBe(1);
    expect(cost(SCUBA, [[TerrainType.Water, 2]])).toBe(1);
    expect(
      cost(MOTORIZED, [
        [TerrainType.Water, 1],
        [TerrainType.Ice, 1],
      ]),
    ).not.toBe('no');
  });

  it('refuses a jump into water', () => {
    expect(cost(JUMP, [[TerrainType.Water, 1]], 0, MovementType.Jump)).toBe(
      'no',
    );
    expect(cost(JUMP, [], 0, MovementType.Jump)).toBe(1);
  });

  it('keeps mechanized infantry out of the terrain their motive cannot cross', () => {
    const woods: readonly Feature[] = [[TerrainType.LightWoods, 1]];
    const heavy: readonly Feature[] = [[TerrainType.HeavyWoods, 1]];
    const rough: readonly Feature[] = [[TerrainType.Rough, 1]];
    const ultra: readonly Feature[] = [[TerrainType.Rough, 2]];
    expect([cost(WHEELED, woods), cost(WHEELED, rough)]).toEqual(['no', 'no']);
    expect([cost(HOVER, woods), cost(HOVER, ultra)]).toEqual(['no', 'no']);
    expect([cost(HOVER, rough), cost(TRACKED, rough)]).toEqual([2, 2]);
    expect([cost(TRACKED, woods), cost(TRACKED, heavy)]).toEqual([2, 'no']);
    // A road lifts the restriction.
    expect(cost(WHEELED, [...woods, [TerrainType.Road, 1]])).not.toBe('no');
  });

  it('lets motorized infantry into woods and rough, one MP cheaper in woods', () => {
    expect(cost(MOTORIZED, [[TerrainType.LightWoods, 1]])).toBe(1);
    expect(cost(MOTORIZED, [[TerrainType.HeavyWoods, 1]])).toBe(2);
    expect(cost(MOTORIZED, [[TerrainType.Rough, 1]])).toBe(2);
  });

  it('charges foot-bound infantry their own swamp, sand and snow costs', () => {
    expect(cost(MOTORIZED, [[TerrainType.Swamp, 1]])).toBe(3);
    expect(cost(MOTORIZED, [[TerrainType.Sand, 1]])).toBe(2);
    expect(cost(MOTORIZED, [[TerrainType.Snow, 1]])).toBe(2);
    expect(cost(TRACKED, [[TerrainType.Sand, 1]])).toBe(1);
  });

  it('charges foot-bound infantry no building or industrial MP', () => {
    expect(cost(MOTORIZED, [[TerrainType.Building, 1]])).toBe(1);
    expect(cost(MOTORIZED, [[TerrainType.HeavyIndustrial, 1]])).toBe(1);
    expect(cost(TRACKED, [[TerrainType.Building, 1]])).toBe(2);
  });

  it('lets no infantry up or down a sheer cliff', () => {
    const top = board([[EAST, [[TerrainType.Clear, 1]], 1]]);
    const cliff = new Map(top.hexes);
    const east = cliff.get(coordToKey(EAST))!;
    cliff.set(coordToKey(EAST), {
      ...east,
      terrain: terrainStringFromFeatures([
        // Direction 5 faces back toward the origin.
        { type: TerrainType.Clear, level: 1, cliffTopExits: [5] },
      ]),
    });
    expect(commit(MOTORIZED, top).valid).toBe(true);
    expect(commit(MOTORIZED, { ...top, hexes: cliff }).valid).toBe(false);
  });

  it('climbs one level at 2 MP and no more', () => {
    expect(cost(MOTORIZED, [], 1)).toBe(3);
    expect(cost(MOTORIZED, [], 2)).toBe('no');
  });
});

describe('infantry facing, heat, falls and to-hit', () => {
  it('turns free, makes no heat and never falls', () => {
    const { unit, capability } = platoon(FOOT);
    expect(capability.turnsAreFree).toBe(true);
    expect(
      calculateMovementHeat(MovementType.Jump, 3, {
        movementHeatProfile: capability.movementHeatProfile,
      }),
    ).toBe(0);
    expect(canFall(unit)).toBe(false);
    expect(canFall(platoon(SQUAD).unit)).toBe(false);
  });

  it('pays no attacker modifier; the target of a jump counts it', () => {
    const attacker = { unitType: 'Infantry' };
    expect(
      calculateAttackerMovementModifier(MovementType.Jump, attacker).value,
    ).toBe(0);
    expect(calculateAttackerMovementModifier(MovementType.Jump).value).toBe(3);
    expect(calculateTMM(MovementType.Jump, 3)).toBe(2);
  });
});

// MoveStep.java:2404-2408: the UMU MP counts from water to water only.
describe('a squad with 3 UMU MP and 1 ground MP', () => {
  const UNDINE = 'battlearmor/Undine Battle Armor (Sqd4).json';
  const lake = (...rs: readonly number[]) =>
    board(rs.map((q) => [{ q, r: 0 }, [[TerrainType.Water, 1]]] as const));
  const swims = (grid: IHexGrid, q: number) =>
    commit(UNDINE, grid, { q, r: 0 }).valid;

  it('swims 3 hexes and walks 1', () => {
    const water = lake(0, 1, 2, 3, 4);
    expect([1, 2, 3, 4].map((q) => swims(water, q))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect([1, 2].map((q) => swims(board([]), q))).toEqual([true, false]);
  });

  it('leaves the water on its first step only', () => {
    expect(swims(lake(0), 1)).toBe(true);
    expect(swims(lake(0, 1), 2)).toBe(false);
    expect(swims(lake(1, 2, 3), 3)).toBe(true);
  });

  it('shows the same hexes in the range overlay', () => {
    const { unit, capability } = platoon(UNDINE);
    const east = deriveReachableHexes(
      unit,
      MovementType.Walk,
      lake(0, 1, 2),
      capability,
    )
      .filter((hex) => hex.reachable && hex.hex.r === 0 && hex.hex.q > 0)
      .map((hex) => hex.hex.q)
      .sort();
    expect(east).toEqual([1, 2]);
  });
});
