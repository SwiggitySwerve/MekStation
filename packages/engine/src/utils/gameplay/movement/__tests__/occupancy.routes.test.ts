import type {
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

/**
 * MegaMek 48fcb2f64, Compute.java:576-727 and MoveStep.java:901-916,
 * 1314-1329,4105-4149. A narrow lane makes transit unavoidable.
 */
import {
  findAllPaths,
  findPath as findAIPath,
} from '@/simulation/ai/AITerrainPathfinder';
import { getValidMoveCandidates } from '@/simulation/ai/MoveAI.movement';

import { routeLeg } from '../intentRouting';
import { gridWithUnitOccupants } from '../occupancy';
import {
  createPathSearchSpace,
  findPath,
  floodSearchSpace,
} from '../pathfinding';
import { TurnAwareGroundSearch } from '../turnAwareGroundSearch';
import { planMovement } from '../validation';
import {
  Facing,
  GameSide,
  MovementType,
  coordToKey,
  createHexGrid,
  deriveMovementRangeHexForDestination,
  makeUnitAtOrigin,
  setOccupant,
  validateCommittedMovement,
} from './reachable.test-helpers';

const north = (n: number) => ({ q: 0, r: -n });
const origin = north(0);
const near = north(1);
const far = north(2);
const cap = { walkMP: 4, runMP: 6, jumpMP: 4 };
const actor = { ...makeUnitAtOrigin(), unitType: 'BattleMech' };
const position = {
  unitId: actor.id,
  coord: origin,
  facing: Facing.North,
  prone: false,
};
function other(patch: Partial<IUnitGameState> = {}): IUnitGameState {
  return { ...actor, id: 'unit-2', position: near, ...patch };
}

function lane(...units: IUnitGameState[]) {
  return movementLane(false, ...units);
}

function movementLane(sequencedTurns: boolean, ...units: IUnitGameState[]) {
  const grid = createHexGrid({ radius: 3 });
  for (const [key, cell] of grid.hexes)
    if (cell.coord.q !== 0 || cell.coord.r > 0) grid.hexes.delete(key);
  return gridWithUnitOccupants(
    grid,
    [actor, ...units],
    actor,
    undefined,
    sequencedTurns ? { sequencedTurns: true } : undefined,
  );
}

function check(
  grid: IHexGrid,
  to: IHexCoordinate,
  expected: boolean,
  mode = MovementType.Walk,
) {
  const path = to === far ? [origin, near, far] : [origin, to];
  const projection = deriveMovementRangeHexForDestination(
    actor,
    mode,
    grid,
    cap,
    to,
  );
  const commit = {
    grid,
    unit: actor,
    to,
    facing: actor.facing,
    movementType: mode,
    capability: cap,
  };
  const responses = {
    preview: projection?.reachable,
    plan: planMovement({
      grid,
      position,
      destination: to,
      newFacing: actor.facing,
      movementType: mode,
      capability: cap,
    }).valid,
    route: !!routeLeg({
      grid,
      unitId: actor.id,
      from: { hex: origin, facing: actor.facing },
      to,
      mode,
      capability: cap,
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
    }),
    commit: validateCommittedMovement(commit).valid,
    explicit: validateCommittedMovement({ ...commit, path }).valid,
    ai: getValidMoveCandidates(grid, position, mode, cap).some(
      (m) => coordToKey(m.destination) === coordToKey(to),
    ),
    aiPath: findAIPath({
      grid,
      origin,
      destination: to,
      movementType: mode,
      capability: cap,
    }).reachable,
    aiPaths: findAllPaths(grid, origin, mode, cap).has(coordToKey(to)),
  };
  expect(responses).toEqual(
    Object.fromEntries(Object.keys(responses).map((key) => [key, expected])),
  );
  if (mode === MovementType.Walk) {
    const space = createPathSearchSpace(grid, origin, 'walk', {});
    expect(!!findPath(grid, origin, to)).toBe(expected);
    expect(floodSearchSpace(space, 4).has(coordToKey(to))).toBe(expected);
    expect(
      !!new TurnAwareGroundSearch({
        space,
        fromFacing: actor.facing,
        maxCost: 4,
      }).routeTo(to),
    ).toBe(expected);
  }
}

it('allows transit through a friendly Mek without allowing a stop or jump landing there', () => {
  const grid = lane(other());
  check(grid, near, false);
  check(grid, near, false, MovementType.Jump);
  check(grid, far, true);
  expect(findPath(grid, origin, far)).toEqual([origin, near, far]);
});
it('blocks entering and passing an enemy Mek, but allows jumping over it', () => {
  const grid = lane(other({ side: GameSide.Opponent }));
  check(grid, near, false);
  check(grid, far, false);
  check(grid, far, true, MovementType.Jump);
});
it('allows a Mek to stop at an enemy tank but not continue through it, even in a second leg', () => {
  const grid = lane(other({ side: GameSide.Opponent, unitType: 'Vehicle' }));
  check(grid, near, true);
  check(grid, far, false);
  expect(
    routeLeg({
      grid,
      unitId: actor.id,
      from: { hex: near, facing: actor.facing },
      to: far,
      mode: MovementType.Walk,
      capability: cap,
      currentHeat: 0,
      consumedMp: 1,
      startsMove: false,
    }),
  ).toBeNull();
});
it('rejects an explicit blocked shortcut even if a legal detour reaches the same hex', () => {
  const grid = gridWithUnitOccupants(
    createHexGrid({ radius: 4 }),
    [actor, other({ side: GameSide.Opponent })],
    actor,
  );
  const request = {
    grid,
    unit: actor,
    to: far,
    facing: actor.facing,
    movementType: MovementType.Walk,
    capability: { ...cap, walkMP: 10 },
  };
  const detour = validateCommittedMovement(request);
  if (!detour.valid) throw new Error(detour.details);
  expect(detour.path.length).toBeGreaterThan(3);
  expect(detour.path).not.toContainEqual(near);
  expect(
    validateCommittedMovement({ ...request, path: [origin, near, far] }),
  ).toMatchObject({
    valid: false,
    reason: 'DestinationOccupied',
  });
});
it('allows a Mek to pass or stop with enemy infantry', () => {
  const grid = lane(other({ unitType: 'Infantry', side: GameSide.Opponent }));
  check(grid, near, true);
  check(grid, far, true);
});
it('applies the friendly cap to all occupants, independent of insertion order', () => {
  const units = [
    other({ unitType: 'Infantry' }),
    other({ id: 'third', unitType: 'Vehicle' }),
  ];
  for (const occupants of [units, [...units].reverse()]) {
    const grid = lane(...occupants);
    check(grid, near, false);
    check(grid, far, true);
  }
});
it.each([
  { destroyed: true },
  { hasRetreated: true },
  { hasEjected: true },
  { isPassenger: true },
  { isMakingDFA: true },
  { isAirborne: true, unitType: 'Aerospace' },
])('does not block a hex for an inactive or airborne occupant %j', (patch) => {
  const grid = lane(other({ ...patch, side: GameSide.Opponent }));
  check(grid, near, true);
  check(grid, far, true);
});
it('allows leaving a shared starting hex with an enemy and allows in-place facing changes', () => {
  const grid = lane(
    other({ position: origin, side: GameSide.Opponent, unitType: 'Vehicle' }),
  );
  check(grid, near, true);
  expect(
    validateCommittedMovement({
      grid,
      unit: actor,
      to: origin,
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability: cap,
    }).valid,
  ).toBe(true);
});
it('respects grounded DropShip footprints for either moving party without mutating the terrain', () => {
  const base = setOccupant(createHexGrid({ radius: 5 }), near, 'stale');
  const ship = other({ position: far, unitType: 'DropShip' });
  const grid = gridWithUnitOccupants(base, [actor, ship], actor);
  expect(findPath(grid, origin, near)).toBeNull();
  expect(grid.hexes.get(coordToKey(near))?.occupantId).toBe(ship.id);
  expect(base.hexes.get(coordToKey(near))?.occupantId).toBe('stale');
  expect(
    findPath(gridWithUnitOccupants(base, [actor, ship], ship), far, near),
  ).toBeNull();
  expect(
    findPath(gridWithUnitOccupants(grid, [actor], actor), origin, near),
  ).toEqual([origin, near]);
});
it('still permits reaching the occupied search endpoint on a legacy scalar grid, without passing through it', () => {
  const base = setOccupant(createHexGrid({ radius: 3 }), near, 'legacy');
  expect(findPath(base, origin, near)).toEqual([origin, near]);
  expect(findPath(base, origin, far)).not.toContainEqual(near);
  expect(
    validateCommittedMovement({
      grid: base,
      unit: actor,
      to: near,
      facing: actor.facing,
      movementType: MovementType.Walk,
      capability: cap,
    }).valid,
  ).toBe(false);
});

describe('new battles let units share a hex up to the stacking limits', () => {
  it.each(['Vehicle', 'Infantry', 'ProtoMech'])(
    'allows crossing, stopping with and landing on a friendly %s',
    (unitType) => {
      const grid = movementLane(true, other({ unitType }));
      check(grid, near, true);
      check(grid, near, true, MovementType.Jump);
      check(grid, far, true);
      expect(findPath(grid, origin, far)).toEqual([origin, near, far]);
    },
  );
  it("refuses a third friend and a second friendly 'Mech", () => {
    const tank = other({ unitType: 'Vehicle' });
    const full = movementLane(true, tank, {
      ...tank,
      id: 'second-tank',
    });
    check(full, near, false);
    check(full, near, false, MovementType.Jump);
    const mek = movementLane(true, other({ unitType: 'BattleMech' }));
    check(mek, near, false);
    check(mek, near, false, MovementType.Jump);
  });
  it('stops with an enemy tank or jumps over it, but never walks through', () => {
    const grid = movementLane(
      true,
      other({ unitType: 'Vehicle', side: GameSide.Opponent }),
    );
    check(grid, near, true);
    check(grid, near, true, MovementType.Jump);
    check(grid, far, false);
    check(grid, far, true, MovementType.Jump);
  });
  it('ignores passengers and destroyed units when considering a landing', () => {
    for (const patch of [{ isPassenger: true }, { destroyed: true }]) {
      const grid = movementLane(true, other({ unitType: 'Vehicle', ...patch }));
      check(grid, near, true);
      check(grid, near, true, MovementType.Jump);
    }
  });
});

it('treats a return to a shared start as a new landing, without blocking a turn in place or an ordinary departure', () => {
  const shared = other({ unitType: 'BattleMech', position: origin });
  const grid = movementLane(true, shared);
  const request = {
    grid,
    unit: actor,
    capability: { walkMP: 12, runMP: 18, jumpMP: 4 },
    to: origin,
    facing: Facing.South,
    movementType: MovementType.Walk,
  };
  const loop = [origin, near, origin];
  expect(validateCommittedMovement({ ...request, path: [origin] }).valid).toBe(
    true,
  );
  expect(
    validateCommittedMovement({
      ...request,
      to: near,
      facing: Facing.North,
      path: [origin, near],
    }).valid,
  ).toBe(true);
  expect(
    validateCommittedMovement({
      ...request,
      path: loop,
      grid: movementLane(false, shared),
    }).valid,
  ).toBe(true);
  expect(validateCommittedMovement({ ...request, path: loop })).toMatchObject({
    valid: false,
    reason: 'DestinationOccupied',
  });
  expect(
    validateCommittedMovement({
      ...request,
      path: loop,
      movementType: MovementType.Jump,
    }),
  ).toMatchObject({ valid: false, reason: 'DestinationOccupied' });
});
