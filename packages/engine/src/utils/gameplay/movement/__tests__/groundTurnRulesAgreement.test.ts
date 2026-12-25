/**
 * Agreement tests for ground turn rules (`turnRules`: free turns, tripod
 * consecutive turns) and `startsAfterStanding` across:
 * - `TurnAwareGroundSearch` (`turnAwareGroundSearch.ts`)
 * - `GroundSearchCache` / `GroundSearches` (`groundSearchCache.ts`)
 * - Ground projection (`reachableDestination.ts`, `reachableGround.ts`,
 *   `reachableEnvelope.ts`)
 * - Movement validation & planning (`validation.ts`: `validateMovement`,
 *   `planMovement`, `calculateGroundPathMpCost`, `prepareGroundPathMpCost`,
 *   `getValidDestinations`)
 * - Intent leg routing (`intentRouting.ts`: `routeLeg`, `routeLegMemoKey`)
 * - Commit validation (`commitValidation.ts`: `validateCommittedMovement`)
 *
 * All sourced rules verified against pinned MegaMek
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587` (`goalPins.megamek`,
 * `config/reference-policy/derivation.json`), paths under
 * `megamek/src/megamek/common/`:
 * - Standard / jumping / free turns (BattleArmor, ConvInfantry without active
 *   field artillery) / `hasJustStood`: `moves/TurnStep.java:76-79`,
 *   `units/ConvInfantry.java:2148-2150`.
 * - Tripod consecutive turns: `moves/TurnStep.java:90-96`,
 *   `units/Mek.java:1397-1404`.
 * - `hasJustStood` set by `GET_UP` / `CAREFUL_STAND`, preserved across turns,
 *   cleared on moving step: `moves/GetUpStep.java:63`,
 *   `moves/CarefulStandStep.java:67`, `moves/MoveStep.java:1002`,
 *   `moves/MoveStep.java:575`.
 * - Turn-aware shortest ground path: `pathfinder/MovePathFinder.java:55`,
 *   `pathfinder/ShortestPathFinder.java:101`.
 */
import { describe, expect, it } from '@jest/globals';

import {
  Facing,
  MovementType,
  TerrainType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';

import { coordToKey, hexNeighbors } from '../../hexMath';
import { facingForPathEnd } from '../eventPath';
import {
  GroundSearchCache,
  GroundSearches,
  type IGroundSearchBinding,
} from '../groundSearchCache';
import {
  groundTurnRulesForUnit,
  type IGroundTurnRules,
} from '../groundTurnRules';
import { routeLeg, routeLegMemoKey } from '../intentRouting';
import { createPathSearchSpace } from '../pathfinding';
import { TurnAwareGroundSearch } from '../turnAwareGroundSearch';
import {
  calculateGroundPathMpCost,
  getValidDestinations,
  planMovement,
  prepareGroundPathMpCost,
  validateMovement,
} from '../validation';
import {
  createHexGrid,
  deriveMovementRangeHexForDestination,
  deriveReachableHexes,
  makeUnitAtOrigin,
  setHex,
  terrainStringFromFeatures,
  validateCommittedMovement,
} from './reachable.test-helpers';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const N = (n: number): IHexCoordinate => ({ q: 0, r: -n });
const S = (n: number): IHexCoordinate => ({ q: 0, r: n });
const SE = (n: number): IHexCoordinate => ({ q: n, r: 0 });
const NE = (n: number): IHexCoordinate => ({ q: n, r: -n });

const FREE_TURN_RULES: IGroundTurnRules = {
  turnsAreFree: true,
  onlyFirstOfConsecutiveTurnsCosts: false,
};
const TRIPOD_TURN_RULES: IGroundTurnRules = {
  turnsAreFree: false,
  onlyFirstOfConsecutiveTurnsCosts: true,
};
const DEFAULT_TURN_RULES: IGroundTurnRules = {
  turnsAreFree: false,
  onlyFirstOfConsecutiveTurnsCosts: false,
};

const BA_CAPABILITY: IMovementCapability = {
  walkMP: 1,
  runMP: 1,
  jumpMP: 0,
  movementTerrainProfile: 'infantry',
  movementHeatProfile: 'none',
  turnsAreFree: true,
};

const WATER_1 = terrainStringFromFeatures([
  { type: TerrainType.Water, level: 1 },
]);
const HEAVY_WOODS = terrainStringFromFeatures([
  { type: TerrainType.HeavyWoods, level: 2 },
]);
const LIGHT_WOODS = terrainStringFromFeatures([
  { type: TerrainType.LightWoods, level: 1 },
]);
const ROUGH = terrainStringFromFeatures([
  { type: TerrainType.Rough, level: 1 },
]);

/**
 * Grid where reaching `(0, 3)` from `(0, 0)` facing North has two corridors:
 * - East detour `(0,0)->(1,-1)->(2,-1)->(2,0)->(2,1)->(1,2)->(0,3)`? No:
 *   Keep it compact and unambiguous using impassable depth-3 water walls!
 *
 * Here we build a tight 2-corridor map from `(0, 0)` facing North to `(0, 2)`:
 * - Straight South corridor: `(0,0) -> (0,1) [elevation 1] -> (0,2) [elevation 0]`
 *   Entries: `(0,1)` costs 2 MP (+1 elev), `(0,2)` costs 2 MP (-1 elev) => 4 entry MP.
 *   Turns: ONE 3-hexside turn N->S before first step:
 *   - Default biped: 3 turning MP => total 7 MP
 *   - Intact tripod: 1 turning MP => total 5 MP
 *   - After standing (`startsAfterStanding`): 0 turning MP => total 4 MP
 * - East zig-zag corridor: `(0,0) -> (1,-1) [NE] -> (1,0) [S] -> (1,1) [S] -> (0,2) [SW]`?
 *   Wait: `(0,0)` to `(1,-1)` is NE (1 turn), `(1,-1)->(1,0)` is S (2 turns).
 *   Instead use a 3-step clear zig-zag with 3 SEPARATE 1-hexside turns, OR
 *   `(0,0)->(0,-1)[N]->(1,-1)[SE]->(1,0)[S]` (3 entry MP, turns: N->SE (2), SE->S (1))!
 *
 * Even cleaner: destination `(1, 1)` from `(0, 0)` facing North:
 * - Corridor A (3 entry MP, clear, 2 separate turns):
 *   `(0,0) -> (1,-1)[NE: 1 turn] -> (2,-1)[SE: 1 turn]?` No, `(1,0)` is SE of `(0,0)`.
 *   Path A: `(0,0) -> (1,-1)[NE, 1 turn] -> (1,0)[S, 2 turns] -> (1,1)[S, 0 turns]` = 3 entry + 3 turns.
 *   Let's construct explicit walls so ONLY two routes exist to `dest = (0, 2)`:
 *   Route A (North-East arc, clear, 3 entry? min dist from (0,0) to (0,2) is 2):
 *   To `(0, 2)` with walls blocking West (`q < 0`) and `(1, 1)` blocked?
 *   Check exact axial neighbors:
 *   - N: `(0, -1)` (facing 0)
 *   - NE: `(1, -1)` (facing 1)
 *   - SE: `(1, 0)` (facing 2)
 *   - S: `(0, 1)` (facing 3)
 *   - SW: `(-1, 1)` (facing 4)
 *   - NW: `(-1, 0)` (facing 5)
 *
 *   Destination `(0, 2)` from `(0, 0)` facing North (0):
 *   - Route S (straight South over hill at `(0,1)` elev 1):
 *     `(0,0) -> (0,1)[S, elev 1: 2 MP] -> (0,2)[S, elev 0: 2 MP]`
 *     Entry = 4 MP.
 *     Turns (toFacing = S):
 *       - Default biped: N->S (3) = 3 MP => total 7 MP
 *       - Intact tripod: N->S (1) = 1 MP => total 5 MP
 *       - After standing (biped): N->S (0) = 0 MP => total 4 MP
 *   - Route E (flat clear arc around hill, 4 hexes? `(0,0)->(1,0)->(1,1)->(0,2)` is 3 hexes!):
 *     `(0,0) -> (1,0)[SE, clear: 1] -> (1,1)[S, clear: 1] -> (0,2)[SW, clear: 1]`
 *     Entry = 3 MP! (Strictly cheaper entry-only than Route S's 4 MP, so entry-only A* ALWAYS picks Route E!)
 *     Directions: SE (2), S (3), SW (4).
 *     Turns ending at path-end facing (SW):
 *       - N->SE (2), SE->S (1), S->SW (1):
 *         - Default biped: 2 + 1 + 1 = 4 MP => total 3 + 4 = 7 MP
 *         - Intact tripod: 1 + 1 + 1 = 3 MP => total 3 + 3 = 6 MP (Route S is 5 MP — STRICTLY CHEAPER!)
 *         - After standing (biped): 0 + 1 + 1 = 2 MP => total 3 + 2 = 5 MP (Route S is 4 MP — STRICTLY CHEAPER!)
 *     Turns ending at declared final facing `Facing.South`:
 *       - N->SE (2), SE->S (1), S->SW (1), SW->S (1):
 *         - Default biped: 2 + 1 + 1 + 1 = 5 MP => total 8 MP (Route S is 7 MP)
 *         - Intact tripod: 1 + 1 + 1 + 1 = 4 MP => total 7 MP (Route S is 5 MP — STRICTLY CHEAPER!)
 *         - After standing (biped): 0 + 1 + 1 + 1 = 3 MP!
 *           NOTE: `turning (3) <= groundTurnMpCost(North, South) (3)`!
 *           So if `cheapestValidatedGroundPath` forgets `startsAfterStanding ? 0 : ...`,
 *           it early-exits and keeps Route E (total 6 MP) instead of Route S (total 4 MP)!!
 */
function twoCorridorGrid(): IHexGrid {
  // Deep water (level 3) is impassable for BattleMechs (Mek max water depth is 2? Wait: Meks can walk in depth 3!
  // Use elevation 4 cliffs (delta > 2 is impassable for ground Mechs) as airtight walls!)
  let grid = createHexGrid({ radius: 4 });
  for (const hex of grid.hexes.values()) {
    grid = setHex(grid, hex.coord, '', 5);
  }
  // Open origin and destination at elevation 0
  grid = setHex(grid, ORIGIN, '', 0);
  grid = setHex(grid, S(2), '', 0);
  // Route S: straight South over a level-1 hill at (0, 1) -> entry 2 + 2 = 4 MP
  grid = setHex(grid, S(1), '', 1);
  // Route E: flat clear arc (0,0) -> (1,0) -> (1,1) -> (0,2) -> entry 1 + 1 + 1 = 3 MP
  grid = setHex(grid, SE(1), '', 0);
  grid = setHex(grid, { q: 1, r: 1 }, '', 0);
  return grid;
}

const ROUTE_S: readonly IHexCoordinate[] = [ORIGIN, S(1), S(2)];
const ROUTE_E: readonly IHexCoordinate[] = [
  ORIGIN,
  SE(1),
  { q: 1, r: 1 },
  S(2),
];

describe('free turns (BattleArmor / non-artillery infantry; TurnStep.java:76-79)', () => {
  it('projection, validation, planning, routing and commit all agree on 1-hex off-facing Walk at Walk 1', () => {
    const grid = createHexGrid({ radius: 4 });
    const unit = makeUnitAtOrigin(); // facing North
    const dest = S(1); // 3 hexsides from North

    const projection = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      BA_CAPABILITY,
      dest,
    );
    expect(projection).toMatchObject({
      reachable: true,
      mpCost: 1,
      path: [ORIGIN, dest],
    });
    expect(projection?.turningCost).toBeUndefined();

    const envelope = deriveReachableHexes(
      unit,
      MovementType.Walk,
      grid,
      BA_CAPABILITY,
    );
    const envelopeCell = envelope.find(
      (cell) => cell.hex.q === dest.q && cell.hex.r === dest.r,
    );
    expect(envelopeCell).toStrictEqual(projection);

    const planned = planMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: ORIGIN,
        facing: Facing.North,
        prone: false,
      },
      destination: dest,
      newFacing: Facing.Southeast,
      movementType: MovementType.Walk,
      capability: BA_CAPABILITY,
    });
    expect(planned).toMatchObject({
      valid: true,
      mpCost: 1,
      path: [ORIGIN, dest],
    });

    const commitWithoutPath = validateCommittedMovement({
      grid,
      unit,
      to: dest,
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
      capability: BA_CAPABILITY,
    });
    expect(commitWithoutPath).toMatchObject({
      valid: true,
      mpCost: 1,
      path: [ORIGIN, dest],
    });
    expect(
      commitWithoutPath.valid ? commitWithoutPath.validatorDisagreement : null,
    ).toBeUndefined();

    const commitWithPath = validateCommittedMovement({
      grid,
      unit,
      to: dest,
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
      capability: BA_CAPABILITY,
      path: [ORIGIN, dest],
    });
    expect(commitWithPath).toMatchObject({ valid: true, mpCost: 1 });
    expect(
      commitWithPath.valid ? commitWithPath.validatorDisagreement : null,
    ).toBeUndefined();

    const validDests = getValidDestinations({
      grid,
      position: {
        unitId: unit.id,
        coord: ORIGIN,
        facing: Facing.North,
        prone: false,
      },
      movementType: MovementType.Walk,
      capability: BA_CAPABILITY,
    });
    // Origin + all 6 adjacent hexes are reachable at Walk 1 when turns are free.
    expect(validDests).toHaveLength(7);

    const leg = routeLeg({
      unitId: unit.id,
      grid,
      from: { hex: ORIGIN, facing: Facing.North },
      to: dest,
      mode: MovementType.Walk,
      capability: BA_CAPABILITY,
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
    });
    expect(leg).toMatchObject({ mpCost: 1, path: [dest] });
  });

  it('validates and commits an in-place facing change for 0 MP without validator disagreement', () => {
    const grid = createHexGrid({ radius: 4 });
    const unit = makeUnitAtOrigin();

    const validation = validateMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: ORIGIN,
        facing: Facing.North,
        prone: false,
      },
      destination: ORIGIN,
      newFacing: Facing.South,
      movementType: MovementType.Walk,
      capability: BA_CAPABILITY,
    });
    expect(validation).toMatchObject({ valid: true, mpCost: 0 });

    const commit = validateCommittedMovement({
      grid,
      unit,
      to: ORIGIN,
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability: BA_CAPABILITY,
    });
    expect(commit).toMatchObject({ valid: true, mpCost: 0 });
    expect(commit.valid ? commit.validatorDisagreement : null).toBeUndefined();
  });
});

describe('tripod consecutive turns (TripodMek; TurnStep.java:90-96, Mek.java:1397-1404)', () => {
  const TRIPOD = (): IUnitGameState => ({
    ...makeUnitAtOrigin(),
    isTripod: true,
  });

  it('projection, planning and commit agree on 1 hex South (3 hexsides = 1 MP turn) at Walk 2', () => {
    const grid = createHexGrid({ radius: 4 });
    const unit = TRIPOD();
    const capability: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    const dest = S(1);

    const projection = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      capability,
      dest,
    );
    expect(projection).toMatchObject({
      reachable: true,
      mpCost: 2,
      turningCost: 1,
      path: [ORIGIN, dest],
    });

    const planned = planMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: ORIGIN,
        facing: Facing.North,
        prone: false,
      },
      destination: dest,
      newFacing: Facing.South,
      movementType: MovementType.Walk,
      capability,
      turnRules: groundTurnRulesForUnit(unit, capability),
    });
    expect(planned).toMatchObject({
      valid: true,
      mpCost: 2,
      path: [ORIGIN, dest],
    });

    const commit = validateCommittedMovement({
      grid,
      unit,
      to: dest,
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability,
    });
    expect(commit).toMatchObject({
      valid: true,
      mpCost: 2,
      path: [ORIGIN, dest],
    });
    expect(commit.valid ? commit.validatorDisagreement : null).toBeUndefined();
  });

  it('in-place 3-hexside tripod turn costs 1 MP across validateMovement and destination-only commit', () => {
    const grid = createHexGrid({ radius: 4 });
    const unit = TRIPOD();
    const capability: IMovementCapability = { walkMP: 1, runMP: 2, jumpMP: 0 };

    const validation = validateMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: ORIGIN,
        facing: Facing.North,
        prone: false,
      },
      destination: ORIGIN,
      newFacing: Facing.South,
      movementType: MovementType.Walk,
      capability,
      turnRules: TRIPOD_TURN_RULES,
    });
    expect(validation).toMatchObject({ valid: true, mpCost: 1 });

    const commit = validateCommittedMovement({
      grid,
      unit,
      to: ORIGIN,
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability,
    });
    expect(commit).toMatchObject({ valid: true, mpCost: 1 });
    expect(commit.valid ? commit.validatorDisagreement : null).toBeUndefined();
  });

  it('a damaged tripod leg removes the consecutive-turn discount in projection and commit', () => {
    const grid = createHexGrid({ radius: 4 });
    const unit: IUnitGameState = {
      ...TRIPOD(),
      destroyedLocations: ['center_leg'],
    };
    const capability: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };

    const projection = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      capability,
      S(1),
    );
    expect(projection).toMatchObject({
      reachable: false,
      mpCost: 4,
      turningCost: 3,
      movementInvalidReason: 'InsufficientMP',
    });

    const commit = validateCommittedMovement({
      grid,
      unit,
      to: S(1),
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability,
    });
    expect(commit).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
      mpCost: 4,
    });
  });

  it('turn-aware search picks the 5 MP single-turn hill route over the 6 MP 3-turn clear arc for an intact tripod', () => {
    const grid = twoCorridorGrid();
    const tripod = TRIPOD();
    const biped = makeUnitAtOrigin();
    const capability: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };

    // Intact tripod: Route S costs 4 entry + 1 turn = 5 MP <= Walk 5;
    // Route E costs 3 entry + 3 separate turns = 6 MP > Walk 5.
    const tripodProjection = deriveMovementRangeHexForDestination(
      tripod,
      MovementType.Walk,
      grid,
      capability,
      S(2),
    );
    expect(tripodProjection).toMatchObject({
      reachable: true,
      mpCost: 5,
      turningCost: 1,
      path: ROUTE_S,
    });

    const tripodPlanned = planMovement({
      grid,
      position: {
        unitId: tripod.id,
        coord: ORIGIN,
        facing: Facing.North,
        prone: false,
      },
      destination: S(2),
      newFacing: Facing.South,
      movementType: MovementType.Walk,
      capability,
      turnRules: TRIPOD_TURN_RULES,
    });
    expect(tripodPlanned).toMatchObject({
      valid: true,
      mpCost: 5,
      path: ROUTE_S,
    });

    const tripodCommit = validateCommittedMovement({
      grid,
      unit: tripod,
      to: S(2),
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability,
    });
    expect(tripodCommit).toMatchObject({
      valid: true,
      mpCost: 5,
      path: ROUTE_S,
    });
    expect(
      tripodCommit.valid ? tripodCommit.validatorDisagreement : null,
    ).toBeUndefined();

    // Control: default biped pays 7 MP for both routes and cannot Walk 5.
    const bipedProjection = deriveMovementRangeHexForDestination(
      biped,
      MovementType.Walk,
      grid,
      capability,
      S(2),
    );
    expect(bipedProjection).toMatchObject({
      reachable: false,
      mpCost: 7,
      movementInvalidReason: 'InsufficientMP',
    });
  });
});

describe('startsAfterStanding (prone stand-up & hull-down exit; GetUpStep.java:63, TurnStep.java:78, MoveStep.java:575)', () => {
  it('prone Mek standing and walking 2 hexes South costs 4 MP across projection, planning and commit', () => {
    const grid = createHexGrid({ radius: 4 });
    const unit: IUnitGameState = { ...makeUnitAtOrigin(), prone: true };
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

    // Stand 2 MP + free turn N->S (0 MP) + 2 clear hexes = 4 MP.
    const projection = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      capability,
      S(2),
    );
    expect(projection).toMatchObject({
      reachable: true,
      mpCost: 4,
      standUpRequired: true,
      standUpCost: 2,
      path: ROUTE_S,
    });
    expect(projection?.turningCost).toBeUndefined();

    const envelope = deriveReachableHexes(
      unit,
      MovementType.Walk,
      grid,
      capability,
    );
    const envelopeCell = envelope.find(
      (cell) => cell.hex.q === 0 && cell.hex.r === 2,
    );
    expect(envelopeCell).toStrictEqual(projection);

    const commitWithoutPath = validateCommittedMovement({
      grid,
      unit,
      to: S(2),
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability,
    });
    expect(commitWithoutPath).toMatchObject({
      valid: true,
      mpCost: 4,
      path: ROUTE_S,
    });
    expect(
      commitWithoutPath.valid ? commitWithoutPath.validatorDisagreement : null,
    ).toBeUndefined();

    const commitWithPath = validateCommittedMovement({
      grid,
      unit,
      to: S(2),
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability,
      path: ROUTE_S,
    });
    expect(commitWithPath).toMatchObject({ valid: true, mpCost: 4 });
    expect(
      commitWithPath.valid ? commitWithPath.validatorDisagreement : null,
    ).toBeUndefined();
  });

  it('hull-down Mek exiting hull-down gets free initial turns across projection and commit, while tracked vehicles do not', () => {
    const grid = createHexGrid({ radius: 4 });
    const unit: IUnitGameState = { ...makeUnitAtOrigin(), hullDown: true };
    const mekCap: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };

    // Mek: hull-down exit (2 MP GET_UP) + free turn N->SE (0) + 1 hex = 3 MP.
    const mekProj = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      mekCap,
      SE(1),
    );
    expect(mekProj).toMatchObject({
      reachable: true,
      mpCost: 3,
      hullDownExitRequired: true,
      hullDownExitCost: 2,
    });
    expect(mekProj?.turningCost).toBeUndefined();

    const mekCommit = validateCommittedMovement({
      grid,
      unit,
      to: SE(1),
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
      capability: mekCap,
    });
    expect(mekCommit).toMatchObject({ valid: true, mpCost: 3 });
    expect(
      mekCommit.valid ? mekCommit.validatorDisagreement : null,
    ).toBeUndefined();

    // Tracked vehicle: hull-down exit costs 0 (no GET_UP), so turns are NOT free.
    // At Walk 1 (maxPathCost 2 with road bonus), 2 turns + 1 entry = 3 MP is blocked.
    const tankCap: IMovementCapability = {
      walkMP: 1,
      runMP: 2,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };
    const tankProj = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      tankCap,
      SE(1),
    );
    expect(tankProj).toMatchObject({
      reachable: false,
      mpCost: 3,
      turningCost: 2,
      movementInvalidReason: 'InsufficientMP',
    });
    const tankCommit = validateCommittedMovement({
      grid,
      unit,
      to: SE(1),
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
      capability: tankCap,
    });
    expect(tankCommit).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
      mpCost: 3,
    });
  });

  it('pending conversion reserve does not grant free turns in projection or commit', () => {
    const grid = createHexGrid({ radius: 4 });
    const unit: IUnitGameState = {
      ...makeUnitAtOrigin(),
      pendingConversionStepCount: 1,
      pendingConversionMpCost: 1,
    };
    const capability: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };

    // 1 conversion + 2 turns (N->SE) + 1 entry = 4 MP > Walk 3.
    const projection = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      capability,
      SE(1),
    );
    expect(projection).toMatchObject({
      reachable: false,
      mpCost: 4,
      turningCost: 2,
      movementInvalidReason: 'InsufficientMP',
    });
  });

  it('prone Mek still pays turns after the first hex (MoveStep.java:575)', () => {
    const grid = createHexGrid({ radius: 4 });
    const unit: IUnitGameState = { ...makeUnitAtOrigin(), prone: true };
    const capability: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };
    // (0,0) -> (0,1)[S, free turn] -> (1,1)[SE, 1 turn after first hex]
    // Wait: (0,1) -> (1,1) is delta (+1, 0) = SE (facing 2), from S (facing 3) => 1 hexside turn.
    const dest = { q: 1, r: 1 };
    const projection = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      capability,
      dest,
    );
    // Stand 2 + 0 initial turn + 2 clear entries + 1 turn = 5 MP
    expect(projection).toMatchObject({
      reachable: true,
      mpCost: 5,
      turningCost: 1,
    });
    const commit = validateCommittedMovement({
      grid,
      unit,
      to: dest,
      facing: facingForPathEnd(projection!.path!, unit.facing),
      movementType: MovementType.Walk,
      capability,
      path: projection!.path,
    });
    expect(commit).toMatchObject({ valid: true, mpCost: 5 });
    expect(commit.valid ? commit.validatorDisagreement : null).toBeUndefined();
  });

  it('prone Mek destination-only in-place turn after standing commits at 2 MP without disagreement', () => {
    const grid = createHexGrid({ radius: 4 });
    const unit: IUnitGameState = { ...makeUnitAtOrigin(), prone: true };
    const capability: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };

    const validation = validateMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: ORIGIN,
        facing: Facing.North,
        prone: true,
      },
      destination: ORIGIN,
      newFacing: Facing.South,
      movementType: MovementType.Walk,
      capability,
      startsAfterStanding: true,
    });
    expect(validation).toMatchObject({ valid: true, mpCost: 0 });

    const commit = validateCommittedMovement({
      grid,
      unit,
      to: ORIGIN,
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability,
    });
    expect(commit).toMatchObject({ valid: true, mpCost: 2 });
    expect(commit.valid ? commit.validatorDisagreement : null).toBeUndefined();
  });

  it('turn-aware search and planMovement find the 4 MP straight-South hill route after standing (killing the net-facing lower-bound mutant)', () => {
    const grid = twoCorridorGrid();
    const unit: IUnitGameState = { ...makeUnitAtOrigin(), prone: true };
    const capability: IMovementCapability = { walkMP: 6, runMP: 9, jumpMP: 0 };

    // Projection (pathBudget = 6 - 2 = 4):
    // Route E costs 3 entry + 2 turns (0 + 1 + 1) = 5 MP > 4 pathBudget!
    // Route S costs 4 entry + 0 turns = 4 MP <= 4 pathBudget => total 6 MP!
    const projection = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      capability,
      S(2),
    );
    expect(projection).toMatchObject({
      reachable: true,
      mpCost: 6,
      path: ROUTE_S,
    });
    expect(projection?.turningCost).toBeUndefined();

    // planMovement with declared final facing South:
    // Entry-only A* returns ROUTE_E (3 entry + 3 turns after standing = 6 MP).
    // Notice ROUTE_E turning (3) === groundTurnMpCost(North, South) (3)!
    // With startsAfterStanding: true, the lower bound is 0, so TurnAwareGroundSearch
    // MUST run and find ROUTE_S (4 entry + 0 turns = 4 MP)!
    const planned = planMovement({
      grid,
      position: {
        unitId: unit.id,
        coord: ORIGIN,
        facing: Facing.North,
        prone: true,
      },
      destination: S(2),
      newFacing: Facing.South,
      movementType: MovementType.Walk,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      startsAfterStanding: true,
    });
    expect(planned).toMatchObject({
      valid: true,
      mpCost: 4,
      path: ROUTE_S,
    });

    const commit = validateCommittedMovement({
      grid,
      unit,
      to: S(2),
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability,
    });
    expect(commit).toMatchObject({
      valid: true,
      mpCost: 6,
      path: ROUTE_S,
    });
    expect(commit.valid ? commit.validatorDisagreement : null).toBeUndefined();
  });
});

describe('GroundSearchCache, GroundSearches and pricing helpers cache keys & defaults', () => {
  it('separates GroundSearchCache entries across turnRules and startsAfterStanding', () => {
    const grid = twoCorridorGrid();
    const cache = new GroundSearchCache(grid);
    const baseBinding: IGroundSearchBinding = {
      grid,
      origin: ORIGIN,
      movementMode: 'walk',
      pathBudget: 7,
      maxPathCost: 7,
      costContext: {},
    };

    const defaultSearches = cache.searchesFor(baseBinding)!;
    const tripodSearches = cache.searchesFor({
      ...baseBinding,
      turnRules: TRIPOD_TURN_RULES,
    })!;
    const freeSearches = cache.searchesFor({
      ...baseBinding,
      turnRules: FREE_TURN_RULES,
    })!;
    const standingSearches = cache.searchesFor({
      ...baseBinding,
      startsAfterStanding: true,
    })!;
    const explicitDefaultSearches = cache.searchesFor({
      ...baseBinding,
      turnRules: DEFAULT_TURN_RULES,
      startsAfterStanding: false,
    })!;

    // Explicit default shares the same normalized key as omitted defaults.
    expect(explicitDefaultSearches).toBe(defaultSearches);
    // Distinct turn rules / startsAfterStanding do not collide.
    expect(tripodSearches).not.toBe(defaultSearches);
    expect(freeSearches).not.toBe(defaultSearches);
    expect(standingSearches).not.toBe(defaultSearches);

    expect(
      defaultSearches
        .turnAwareSearch('budget', Facing.North)
        .routeTo(S(2), Facing.South),
    ).toMatchObject({ path: ROUTE_S, mpCost: 7 });
    expect(
      tripodSearches
        .turnAwareSearch('budget', Facing.North)
        .routeTo(S(2), Facing.South),
    ).toMatchObject({ path: ROUTE_S, mpCost: 5 });
    expect(
      freeSearches
        .turnAwareSearch('budget', Facing.North)
        .routeTo(S(2), Facing.South),
    ).toMatchObject({ path: ROUTE_E, mpCost: 3 });
    expect(
      standingSearches
        .turnAwareSearch('budget', Facing.North)
        .routeTo(S(2), Facing.South),
    ).toMatchObject({ path: ROUTE_S, mpCost: 4 });
  });

  it('separates GroundSearches.turnAwareSearch entries when turnOptions override the binding', () => {
    const grid = twoCorridorGrid();
    const searches = new GroundSearches({
      grid,
      origin: ORIGIN,
      movementMode: 'walk',
      pathBudget: 7,
      maxPathCost: 7,
      costContext: {},
    });

    const normal = searches.turnAwareSearch('budget', Facing.North);
    const tripod = searches.turnAwareSearch('budget', Facing.North, {
      turnRules: TRIPOD_TURN_RULES,
    });
    const standing = searches.turnAwareSearch('budget', Facing.North, {
      startsAfterStanding: true,
    });
    const free = searches.turnAwareSearch('budget', Facing.North, {
      turnRules: FREE_TURN_RULES,
    });

    expect(normal.routeTo(S(2), Facing.South)?.mpCost).toBe(7);
    expect(tripod.routeTo(S(2), Facing.South)?.mpCost).toBe(5);
    expect(standing.routeTo(S(2), Facing.South)?.mpCost).toBe(4);
    expect(free.routeTo(S(2), Facing.South)?.mpCost).toBe(3);
  });

  it('TurnAwareGroundSearch honors startsAfterStanding only before the first step', () => {
    const grid = createHexGrid({ radius: 3 });
    const space = createPathSearchSpace(grid, ORIGIN, 'walk', {});
    const search = new TurnAwareGroundSearch({
      space,
      fromFacing: Facing.North,
      maxCost: 6,
      startsAfterStanding: true,
    });

    // Straight South (0,2) ending South: 0 turn + 2 entries = 2 MP.
    expect(search.routeTo(S(2), Facing.South)).toMatchObject({
      path: ROUTE_S,
      mpCost: 2,
    });
    // Straight South (0,2) then final turn to North: 0 initial + 2 entries + 3 final = 5 MP.
    expect(search.routeTo(S(2), Facing.North)).toMatchObject({
      path: ROUTE_S,
      mpCost: 5,
    });
  });

  it('calculateGroundPathMpCost and prepareGroundPathMpCost support turnOptions while preserving defaults', () => {
    const grid = createHexGrid({ radius: 3 });
    const path = [ORIGIN, S(1)]; // 1 clear hex South from North facing

    // Unchanged default: 3 turns + 1 entry = 4 MP.
    expect(
      calculateGroundPathMpCost(grid, path, 'walk', Facing.North, Facing.South),
    ).toBe(4);

    // Free turns: 0 turns + 1 entry = 1 MP.
    expect(
      calculateGroundPathMpCost(
        grid,
        path,
        'walk',
        Facing.North,
        Facing.South,
        undefined,
        { turnRules: FREE_TURN_RULES },
      ),
    ).toBe(1);

    // Tripod: 1 turn + 1 entry = 2 MP.
    const preparedTripod = prepareGroundPathMpCost(
      grid,
      path,
      'walk',
      Facing.North,
      undefined,
      { turnRules: TRIPOD_TURN_RULES },
    );
    expect(preparedTripod(Facing.South)).toBe(2);
    // Turning again at the destination (S -> North = 1 more turn run): 1 + 1 + 1 = 3 MP.
    expect(preparedTripod(Facing.North)).toBe(3);

    // startsAfterStanding: 0 initial turn + 1 entry = 1 MP (then final turn S->North = +3 => 4 MP).
    const preparedStanding = prepareGroundPathMpCost(
      grid,
      path,
      'walk',
      Facing.North,
      undefined,
      { startsAfterStanding: true },
    );
    expect(preparedStanding(Facing.South)).toBe(1);
    expect(preparedStanding(Facing.North)).toBe(4);
  });

  it('routeLegMemoKey separates turnRules and startsAfterStanding', () => {
    const grid = createHexGrid({ radius: 3 });
    const base = {
      unitId: 'u1',
      grid,
      from: { hex: ORIGIN, facing: Facing.North },
      to: SE(1),
      mode: MovementType.Walk,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
    };
    const keyDefault = routeLegMemoKey(base);
    const keyTripod = routeLegMemoKey({
      ...base,
      turnRules: TRIPOD_TURN_RULES,
    });
    const keyFree = routeLegMemoKey({ ...base, turnRules: FREE_TURN_RULES });
    const keyStanding = routeLegMemoKey({ ...base, startsAfterStanding: true });

    expect(new Set([keyDefault, keyTripod, keyFree, keyStanding]).size).toBe(4);
  });
});

describe('seeded preview / planning / validation / commit agreement invariants across unit rules and terrain', () => {
  const FACINGS: readonly Facing[] = [
    Facing.North,
    Facing.Northeast,
    Facing.Southeast,
    Facing.South,
    Facing.Southwest,
    Facing.Northwest,
  ];
  const TERRAINS = [LIGHT_WOODS, HEAVY_WOODS, ROUGH, WATER_1] as const;

  function lcg(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function randomExceptionalGrid(random: () => number): IHexGrid {
    let grid = createHexGrid({ radius: 5 });
    for (const hex of grid.hexes.values()) {
      if (hex.coord.q === 0 && hex.coord.r === 0) continue;
      const roll = random();
      if (roll < 0.3) {
        const terrain = TERRAINS[Math.floor(random() * TERRAINS.length)];
        grid = setHex(grid, hex.coord, terrain, 0);
      } else if (roll < 0.48) {
        grid = setHex(grid, hex.coord, '', roll < 0.4 ? 1 : 2);
      }
    }
    return grid;
  }

  const PROFILES: readonly {
    readonly label: string;
    readonly makeUnit: (facing: Facing) => IUnitGameState;
    readonly capability: IMovementCapability;
    readonly reservedCost: number;
    readonly startsAfterStanding: boolean;
    /** Moves the trials must check, 20 unless the unit can barely move. */
    readonly moreReachableThan?: number;
  }[] = [
    {
      label: 'standard biped',
      makeUnit: (facing) => ({ ...makeUnitAtOrigin(), facing }),
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      reservedCost: 0,
      startsAfterStanding: false,
    },
    {
      label: 'BattleArmor free turns',
      makeUnit: (facing) => ({ ...makeUnitAtOrigin(), facing }),
      capability: { ...BA_CAPABILITY, walkMP: 3, runMP: 3 },
      reservedCost: 0,
      startsAfterStanding: false,
    },
    {
      label: 'intact TripodMek',
      makeUnit: (facing) => ({ ...makeUnitAtOrigin(), facing, isTripod: true }),
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      reservedCost: 0,
      startsAfterStanding: false,
    },
    {
      label: 'damaged-leg TripodMek',
      makeUnit: (facing) => ({
        ...makeUnitAtOrigin(),
        facing,
        isTripod: true,
        destroyedLocations: ['center_leg'],
      }),
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      reservedCost: 0,
      startsAfterStanding: false,
      // The lost leg leaves 1 MP.
      moreReachableThan: 0,
    },
    {
      label: 'prone biped standing up',
      makeUnit: (facing) => ({ ...makeUnitAtOrigin(), facing, prone: true }),
      capability: { walkMP: 5, runMP: 8, jumpMP: 0 },
      reservedCost: 2,
      startsAfterStanding: true,
    },
    {
      label: 'hull-down biped exiting',
      makeUnit: (facing) => ({ ...makeUnitAtOrigin(), facing, hullDown: true }),
      capability: { walkMP: 5, runMP: 8, jumpMP: 0 },
      reservedCost: 2,
      startsAfterStanding: true,
    },
  ];

  it.each(PROFILES)(
    'agrees across envelope, single-destination, planning and commit ($label)',
    (profile) => {
      const random = lcg(0x51a7 + profile.label.length * 97);
      const mismatches: string[] = [];
      let checkedReachable = 0;
      let checkedUnreachable = 0;

      for (let trial = 0; trial < 5; trial++) {
        const grid = randomExceptionalGrid(random);
        const facing = FACINGS[Math.floor(random() * FACINGS.length)];
        const unit = profile.makeUnit(facing);
        const turnRules = groundTurnRulesForUnit(unit, profile.capability);

        for (const movementType of [MovementType.Walk, MovementType.Run]) {
          const envelope = deriveReachableHexes(
            unit,
            movementType,
            grid,
            profile.capability,
          );
          for (const hex of envelope) {
            // Skip same-hex hull-down exit in ground-path loop (tested separately).
            if (
              hex.hex.q === unit.position.q &&
              hex.hex.r === unit.position.r
            ) {
              continue;
            }
            if (random() > 0.55) continue;

            // 1. Cached envelope === uncached single-destination projection.
            const single = deriveMovementRangeHexForDestination(
              unit,
              movementType,
              grid,
              profile.capability,
              hex.hex,
            );
            expect(single).toStrictEqual(hex);

            if (hex.reachable && hex.path && hex.path.length >= 2) {
              checkedReachable++;
              const endFacing = facingForPathEnd(hex.path, unit.facing);
              // Pre-existing separate discrepancy: `validation.ts`'s `findPath`
              // allows Run into water on step 1 (`startsMove: true`), while
              // `calculateGroundPathMpCost` does not apply `isFirstStep`
              // (frozen by `groundPathPricingReference.test-helpers.ts`), so
              // Run moves from a hex adjacent to water can still report
              // `Destination costs Infinity MP` in `validateMovement` even while
              // commit accepts at the projection's exact MP cost.
              const hasAdjacentWaterRun =
                movementType === MovementType.Run &&
                hexNeighbors(unit.position).some(
                  (neighbor) =>
                    grid.hexes.get(coordToKey(neighbor))?.terrain === WATER_1,
                );

              const commitWithPath = validateCommittedMovement({
                grid,
                unit,
                to: hex.hex,
                facing: endFacing,
                movementType,
                capability: profile.capability,
                path: hex.path,
              });
              const commitNoPath = validateCommittedMovement({
                grid,
                unit,
                to: hex.hex,
                facing: endFacing,
                movementType,
                capability: profile.capability,
              });
              const isKnownRunFirstStepWaterDisagreement = (
                disagreement: string | undefined,
              ): boolean =>
                hasAdjacentWaterRun &&
                disagreement !== undefined &&
                disagreement.includes('Destination costs Infinity MP');

              if (
                !commitWithPath.valid ||
                commitWithPath.mpCost !== hex.mpCost ||
                (commitWithPath.validatorDisagreement !== undefined &&
                  !isKnownRunFirstStepWaterDisagreement(
                    commitWithPath.validatorDisagreement,
                  ))
              ) {
                mismatches.push(
                  `trial ${trial} ${movementType} (${hex.hex.q},${hex.hex.r}) path commit mismatch: proj=${hex.mpCost}, commit=${JSON.stringify(commitWithPath)}`,
                );
              }
              if (
                !commitNoPath.valid ||
                commitNoPath.mpCost !== hex.mpCost ||
                (commitNoPath.validatorDisagreement !== undefined &&
                  !isKnownRunFirstStepWaterDisagreement(
                    commitNoPath.validatorDisagreement,
                  ))
              ) {
                mismatches.push(
                  `trial ${trial} ${movementType} (${hex.hex.q},${hex.hex.r}) dest-only commit mismatch: proj=${hex.mpCost}, commit=${JSON.stringify(commitNoPath)}`,
                );
              }

              // For non-reserved moves (outside the frozen first-step-water Run contract),
              // planMovement/validateMovement must agree directly.
              if (profile.reservedCost === 0) {
                const planned = planMovement({
                  grid,
                  position: {
                    unitId: unit.id,
                    coord: unit.position,
                    facing: unit.facing,
                    prone: unit.prone ?? false,
                  },
                  destination: hex.hex,
                  newFacing: endFacing,
                  movementType,
                  capability: profile.capability,
                  movementContext: {
                    declaredMovementType: movementType,
                    movementTerrainProfile:
                      profile.capability.movementTerrainProfile,
                  },
                  turnRules,
                  startsAfterStanding: profile.startsAfterStanding,
                });
                const isKnownPlannedInfinity =
                  hasAdjacentWaterRun &&
                  !planned.valid &&
                  planned.error?.includes('Destination costs Infinity MP');
                if (
                  !isKnownPlannedInfinity &&
                  (!planned.valid || planned.mpCost !== hex.mpCost)
                ) {
                  mismatches.push(
                    `trial ${trial} ${movementType} (${hex.hex.q},${hex.hex.r}) planMovement mismatch: proj=${hex.mpCost}, planned=${JSON.stringify(planned)}`,
                  );
                }
              }
            } else if (
              !hex.reachable &&
              hex.movementInvalidReason === 'InsufficientMP'
            ) {
              checkedUnreachable++;
              const endFacing = hex.path
                ? facingForPathEnd(hex.path, unit.facing)
                : unit.facing;
              const commit = validateCommittedMovement({
                grid,
                unit,
                to: hex.hex,
                facing: endFacing,
                movementType,
                capability: profile.capability,
              });
              if (commit.valid) {
                mismatches.push(
                  `trial ${trial} ${movementType} (${hex.hex.q},${hex.hex.r}) unreachable projection accepted by commit: ${JSON.stringify(commit)}`,
                );
              }
            }
          }
        }
      }

      expect(checkedReachable).toBeGreaterThan(profile.moreReachableThan ?? 20);
      expect(checkedUnreachable).toBeGreaterThan(0);
      expect(mismatches).toEqual([]);
    },
  );
});

// An artillery platoon pays for its turns (TurnStep.java:76-79) and has 1 MP.
// MoveStep.java:2489-2494: a first hex next to its own is a walk whatever it
// costs, but each turn before it is a step of its own, legal only within the
// walking MP.
describe('an artillery platoon with 1 MP that turns first', () => {
  const ARTILLERY: IMovementCapability = {
    walkMP: 1,
    runMP: 1,
    jumpMP: 0,
    movementMode: 'tracked',
    pavementRoadBonusProfile: 'tacops_infantry',
    movementHeatProfile: 'none',
  };
  const ON_FOOT: IMovementCapability = {
    ...ARTILLERY,
    movementMode: 'walk',
    movementTerrainProfile: 'infantry',
  };
  const commit = (
    grid: IHexGrid,
    to: IHexCoordinate,
    facing: Facing,
    capability: IMovementCapability,
    path?: readonly IHexCoordinate[],
  ) =>
    validateCommittedMovement({
      grid,
      unit: makeUnitAtOrigin(),
      to,
      facing,
      movementType: MovementType.Walk,
      capability,
      ...(path ? { path } : {}),
    });

  it.each([
    ['tracked', ARTILLERY],
    ['on foot', ON_FOOT],
  ])(
    '%s: turns one hexside and enters the hex, spending its 1 MP',
    (_, capability) => {
      const grid = createHexGrid({ radius: 4 });
      const unit = makeUnitAtOrigin();
      const dest = NE(1);

      expect(
        deriveMovementRangeHexForDestination(
          unit,
          MovementType.Walk,
          grid,
          capability,
          dest,
        ),
      ).toMatchObject({ reachable: true, mpCost: 1, path: [ORIGIN, dest] });
      const reachable = deriveReachableHexes(
        unit,
        MovementType.Walk,
        grid,
        capability,
      )
        .filter((cell) => cell.reachable)
        .map((cell) => coordToKey(cell.hex))
        .sort();
      // Ahead and one hexside to either side; two hexsides are out.
      expect(reachable).toEqual(
        [N(1), NE(1), { q: -1, r: 0 }].map(coordToKey).sort(),
      );
      for (const path of [undefined, [ORIGIN, dest]]) {
        expect(
          commit(grid, dest, Facing.Northeast, capability, path),
        ).toMatchObject({ valid: true, mpCost: 1 });
      }
      expect(
        routeLeg({
          unitId: unit.id,
          grid,
          from: { hex: ORIGIN, facing: Facing.North },
          to: dest,
          mode: MovementType.Walk,
          capability,
          currentHeat: 0,
          consumedMp: 0,
          startsMove: true,
        }),
      ).toMatchObject({ mpCost: 1, path: [dest] });
    },
  );

  it('goes no further: no second turn, no turn after, no second hex', () => {
    const grid = createHexGrid({ radius: 4 });
    expect(commit(grid, SE(1), Facing.Southeast, ARTILLERY).valid).toBe(false);
    expect(commit(grid, NE(1), Facing.Southeast, ARTILLERY).valid).toBe(false);
    expect(commit(grid, NE(2), Facing.Northeast, ARTILLERY).valid).toBe(false);
  });

  it('does not use the road bonus to go on after the turn', () => {
    let grid = createHexGrid({ radius: 4 });
    const road = terrainStringFromFeatures([
      { type: TerrainType.Pavement, level: 1 },
    ]);
    for (const hex of [ORIGIN, NE(1), NE(2), N(1), N(2)]) {
      grid = setHex(grid, hex, road, 0);
    }
    const optionalRules = ['tacops_inf_pave_bonus'];
    const along = (to: IHexCoordinate, facing: Facing) =>
      validateCommittedMovement({
        grid,
        unit: makeUnitAtOrigin(),
        to,
        facing,
        movementType: MovementType.Walk,
        capability: ARTILLERY,
        optionalRules,
      }).valid;
    expect(along(N(2), Facing.North)).toBe(true);
    expect(along(NE(2), Facing.Northeast)).toBe(false);
  });
});
