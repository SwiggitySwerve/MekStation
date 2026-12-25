/**
 * Test-only independent turn-cost and standing-posture oracle correcting the
 * frozen entry-cost search (`reference*.test-helpers.ts`, origin/main 438598bd9).
 *
 * All turn-rule, standing/hull-down posture, and turning-MP formulas below are
 * derived independently from pinned MegaMek (`config/reference-policy/derivation.json`
 * `goalPins.megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`) without calling
 * production `groundTurnRules.ts`, `eventPath.ts`, `hullDownExit.ts`,
 * `standaloneStandUp.ts`, or `validation.ts` (`getStandingCost`):
 * - `megamek/src/megamek/common/moves/MoveStep.java:3293,3575` &
 *   `megamek/src/megamek/common/pathfinder/MovePathFinder.java:55`:
 *   charge both entry and turns and compare routes by `(hex, facing)`.
 * - `megamek/src/megamek/common/moves/TurnStep.java:76-79`:
 *   standard turns cost 1 MP/hexside; jumping, `isHasJustStood()`, `BattleArmor`,
 *   and `ConvInfantry` without active field artillery turn for 0 MP.
 * - `megamek/src/megamek/common/moves/TurnStep.java:90-96`,
 *   `megamek/src/megamek/common/units/Mek.java:1397-1404`,
 *   `megamek/src/megamek/common/units/TripodMek.java:101-103`:
 *   an intact `TripodMek` (no destroyed `left_leg`, `right_leg`, `center_leg`)
 *   pays only the first facing change of consecutive turns.
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63` &
 *   `megamek/src/megamek/common/moves/CarefulStandStep.java:61-67`:
 *   standing costs `runMP === 1 ? 1 : 2` (or `walkMP` for careful stand when
 *   `walkMP > 2`) and sets `hasJustStood = true`.
 * - `megamek/src/megamek/common/moves/MoveStep.java:575,1002`:
 *   `hasJustStood` persists across non-moving steps and clears on the first
 *   hex entry.
 * - `megamek/src/megamek/common/moves/MoveStep.java:2276-2285` &
 *   `megamek/src/megamek/common/moves/StartJumpStep.java:61`:
 *   Jump never uses ground `startsAfterStanding` overrides.
 * - `megamek/src/megamek/common/moves/MoveStep.java:2441-2445` &
 *   `megamek/src/megamek/common/units/TripodMek.java:354-371`:
 *   tanks/non-Meks drive out of hull-down without `GET_UP`; Meks stand up.
 *
 * The production search uses a priority queue. Here we enumerate successive MP
 * budgets, keeping complete paths, in first-discovery order for equal costs.
 */
import type {
  Facing,
  IHexCoordinate,
  IMovementCapability,
  IUnitGameState,
  StandUpMode,
} from '@/types/gameplay';
import type { IMovementProjectionRuleOptions } from '@/utils/gameplay/movement/reachableProjectionTypes';

import { AXIAL_DIRECTION_DELTAS, MovementType } from '@/types/gameplay';
import { isInBounds, isOccupied } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexEquals } from '@/utils/gameplay/hexMath';
import {
  calculatePathMovementCost,
  getHexMovementCost,
  movementCostContextForStep,
} from '@/utils/gameplay/movement/calculations';

import {
  findPath,
  hexHasPavementRoadBonusSurface,
  type IFindPathRequest,
} from './referencePathfinding.test-helpers';

export interface IOracleTurnRules {
  readonly turnsAreFree: boolean;
  readonly onlyFirstOfConsecutiveTurnsCosts: boolean;
  /** An artillery platoon with 1 MP (MoveStep.java:2489-2494). */
  readonly artillery?: boolean;
}

export interface IOracleTurnOptions {
  readonly turnRules?: IOracleTurnRules;
  readonly startsAfterStanding?: boolean;
}

export interface IOracleStandingPosture {
  readonly standingCost: number;
  readonly startsAfterStanding: boolean;
  readonly stoodEarlierInPhase: boolean;
}

export interface IOracleProjectionTurnOptions extends IOracleTurnOptions {
  readonly turnRules: IOracleTurnRules;
  readonly startsAfterStanding: boolean;
  readonly standingCost: number;
  readonly stoodEarlierInPhase: boolean;
}

interface IRoute {
  readonly path: readonly IHexCoordinate[];
  readonly facing: number;
  readonly cost: number;
  /** Turned free into its only hex, so it goes no further. */
  readonly endOnly?: boolean;
}

/** `TripodMek.java:101-103` & `Mek.java:1397-1404` leg locations. */
const ORACLE_LEG_LOCATIONS = new Set<string>([
  'left_leg',
  'right_leg',
  'center_leg',
]);

/** Mek-style movement modes that require `GET_UP` to exit hull-down (`MoveStep.java:2441-2445`). */
const ORACLE_MEK_HULL_DOWN_MODES = new Set<string | undefined>([
  undefined,
  'walk',
  'umu',
  'biped_swim',
  'quad_swim',
]);

/**
 * Independent test-only turn-rule derivation (`TurnStep.java:76-79,90-96`;
 * `Mek.java:1397-1404`; `TripodMek.java:101-103`).
 */
export function oracleTurnRulesForUnit(
  unit: Pick<IUnitGameState, 'isTripod' | 'destroyedLocations'>,
  capability:
    | Pick<
        IMovementCapability,
        'turnsAreFree' | 'walkMP' | 'pavementRoadBonusProfile'
      >
    | null
    | undefined,
): IOracleTurnRules {
  const hasBadLeg = unit.destroyedLocations.some((location) =>
    ORACLE_LEG_LOCATIONS.has(location),
  );
  return {
    turnsAreFree: capability?.turnsAreFree === true,
    onlyFirstOfConsecutiveTurnsCosts: unit.isTripod === true && !hasBadLeg,
    ...(capability?.turnsAreFree !== true &&
    capability?.pavementRoadBonusProfile === 'tacops_infantry' &&
    capability.walkMP === 1
      ? { artillery: true }
      : {}),
  };
}

/** One hexside on the way into the only hex of an artillery platoon's move. */
function freeIntoOnlyHex(
  from: number,
  to: number,
  turnRules?: IOracleTurnRules,
): boolean {
  const difference = Math.abs(from - to);
  return (
    turnRules?.artillery === true && Math.min(difference, 6 - difference) === 1
  );
}

/**
 * Independent stand-up MP cost (`GetUpStep.java:62-63`, `CarefulStandStep.java:61-67`).
 */
export function oracleStandUpCost(
  capability: Pick<IMovementCapability, 'walkMP' | 'runMP'>,
  standUpMode: StandUpMode = 'normal',
): number {
  if (standUpMode === 'careful' && capability.walkMP > 2) {
    return capability.walkMP;
  }
  return capability.runMP === 1 ? 1 : 2;
}

/**
 * Independent hull-down exit MP cost (`MoveStep.java:2441-2445`, `GetUpStep.java:62-63`).
 */
export function oracleHullDownExitCost(
  unit: Pick<IUnitGameState, 'prone' | 'hullDown'>,
  capability: Pick<
    IMovementCapability,
    'walkMP' | 'runMP' | 'movementMode' | 'movementHeatProfile'
  >,
  mpType: MovementType,
): number {
  if (
    unit.prone ||
    !unit.hullDown ||
    mpType === MovementType.Jump ||
    mpType === MovementType.Stationary
  ) {
    return 0;
  }
  if (
    capability.movementHeatProfile === 'none' ||
    capability.movementHeatProfile === 'airmek'
  ) {
    return 0;
  }
  if (!ORACLE_MEK_HULL_DOWN_MODES.has(capability.movementMode)) {
    return 0;
  }
  return oracleStandUpCost(capability, 'normal');
}

/**
 * Independent standing/hull-down/`hasJustStood` accounting
 * (`GetUpStep.java:62-63`, `CarefulStandStep.java:61-67`, `TurnStep.java:77-79`,
 * `MoveStep.java:575,1002,2276-2285`, `StartJumpStep.java:61`).
 * Never enables `startsAfterStanding` for `MovementType.Jump` or `Stationary`.
 */
export function oracleStandingPosture(
  unit: Pick<IUnitGameState, 'prone' | 'hullDown'>,
  capability: Pick<
    IMovementCapability,
    'walkMP' | 'runMP' | 'movementMode' | 'movementHeatProfile'
  >,
  mpType: MovementType,
  standUpMode: StandUpMode = 'normal',
  ruleOptions: Pick<IMovementProjectionRuleOptions, 'hasJustStood'> = {},
): IOracleStandingPosture {
  const stoodEarlierInPhase =
    ruleOptions.hasJustStood === true &&
    unit.prone !== true &&
    unit.hullDown !== true;

  if (mpType === MovementType.Stationary) {
    return {
      standingCost: 0,
      startsAfterStanding: false,
      stoodEarlierInPhase,
    };
  }

  if (mpType === MovementType.Jump) {
    const standingCost = unit.prone
      ? oracleStandUpCost(capability, standUpMode)
      : stoodEarlierInPhase
        ? oracleStandUpCost(capability, 'normal')
        : 0;
    return {
      standingCost,
      startsAfterStanding: false,
      stoodEarlierInPhase,
    };
  }

  const standingCost = unit.prone
    ? oracleStandUpCost(capability, standUpMode)
    : stoodEarlierInPhase
      ? oracleStandUpCost(capability, 'normal')
      : oracleHullDownExitCost(unit, capability, mpType);

  return {
    standingCost,
    startsAfterStanding: standingCost > 0,
    stoodEarlierInPhase,
  };
}

/**
 * Combined independent turn options for a reachability projection.
 */
export function oracleTurnOptionsForProjection(
  unit: Pick<
    IUnitGameState,
    'prone' | 'hullDown' | 'isTripod' | 'destroyedLocations'
  >,
  capability: Pick<
    IMovementCapability,
    | 'walkMP'
    | 'runMP'
    | 'movementMode'
    | 'movementHeatProfile'
    | 'turnsAreFree'
    | 'pavementRoadBonusProfile'
  >,
  mpType: MovementType,
  standUpMode: StandUpMode = 'normal',
  ruleOptions: Pick<IMovementProjectionRuleOptions, 'hasJustStood'> = {},
): IOracleProjectionTurnOptions {
  const posture = oracleStandingPosture(
    unit,
    capability,
    mpType,
    standUpMode,
    ruleOptions,
  );
  return {
    turnRules: oracleTurnRulesForUnit(unit, capability),
    startsAfterStanding: posture.startsAfterStanding,
    standingCost: posture.standingCost,
    stoodEarlierInPhase: posture.stoodEarlierInPhase,
  };
}

/**
 * Independent single-run turn cost (`TurnStep.java:76-79,90-96`).
 */
export function oracleHexsideTurnCost(
  from: number,
  to: number,
  turnRules?: IOracleTurnRules,
): number {
  const difference = Math.abs(from - to);
  const hexsides = Math.min(difference, 6 - difference);
  if (hexsides === 0) return 0;
  if (turnRules?.turnsAreFree === true) return 0;
  if (turnRules?.onlyFirstOfConsecutiveTurnsCosts === true) {
    return 1;
  }
  return hexsides;
}

/**
 * Independent test-only replacement for `calculateGroundPathTurningMpCost`
 * (`TurnStep.java:76-79,90-96`, `MoveStep.java:575,1002`).
 * Never delegates to production `eventPath.ts`.
 */
export function oracleGroundPathTurningMpCost(
  params: {
    readonly path: readonly IHexCoordinate[];
    readonly fromFacing: Facing;
    readonly toFacing: Facing;
    readonly startsAfterStanding?: boolean;
    readonly turnRules?: IOracleTurnRules;
  },
  fallbackTurnOptions?: IOracleTurnOptions,
): number {
  const { path, fromFacing, toFacing } = params;
  if (path.length === 0) return 0;

  const turnRules = params.turnRules ?? fallbackTurnOptions?.turnRules;
  let freeInitialTurns =
    (params.startsAfterStanding ?? fallbackTurnOptions?.startsAfterStanding) ===
    true;
  let currentFacing: number = fromFacing;
  let currentCoord = path[0];
  let total = 0;

  for (let i = 1; i < path.length; i++) {
    const next = path[i];
    if (hexEquals(currentCoord, next)) continue;

    const dir = AXIAL_DIRECTION_DELTAS.findIndex(
      ({ q, r }) =>
        currentCoord.q + q === next.q && currentCoord.r + r === next.r,
    );
    if (dir >= 0) {
      if (
        !freeInitialTurns &&
        !(path.length === 2 && freeIntoOnlyHex(currentFacing, dir, turnRules))
      ) {
        total += oracleHexsideTurnCost(currentFacing, dir, turnRules);
      }
      currentFacing = dir;
    }
    // MoveStep.java:575 — first moving step clears hasJustStood.
    freeInitialTurns = false;
    currentCoord = next;
  }

  if (!freeInitialTurns) {
    total += oracleHexsideTurnCost(currentFacing, toFacing, turnRules);
  }
  return total;
}

function turns(
  from: number,
  to: number,
  turnOptions?: IOracleTurnOptions,
): number {
  return oracleHexsideTurnCost(from, to, turnOptions?.turnRules);
}

function turnCost(
  path: readonly IHexCoordinate[],
  facing: number,
  turnOptions?: IOracleTurnOptions,
): number {
  let total = 0;
  let free = turnOptions?.startsAfterStanding === true;
  for (let i = 1; i < path.length; i++) {
    const dir = AXIAL_DIRECTION_DELTAS.findIndex(
      ({ q, r }) =>
        path[i - 1].q + q === path[i].q && path[i - 1].r + r === path[i].r,
    );
    if (dir < 0) throw new Error('Non-adjacent reference path');
    const intoOnlyHex =
      path.length === 2 && freeIntoOnlyHex(facing, dir, turnOptions?.turnRules);
    if (!free && !intoOnlyHex) total += turns(facing, dir, turnOptions);
    free = false;
    facing = dir;
  }
  return total;
}

function routesByBudget(
  request: IFindPathRequest,
  facing: number,
  turnOptions?: IOracleTurnOptions,
) {
  const {
    grid,
    start,
    context = {},
    movementType = 'walk',
    maxCost = 0,
    options,
  } = request;
  const routes = new Map<string, IRoute>();
  const best = new Map<string, IRoute>();
  routes.set('origin', { path: [start], facing, cost: 0 });
  for (let mp = 0; mp <= maxCost; mp++) {
    for (const route of routes.values()) {
      if (route.cost !== mp) continue;
      const from = route.path[route.path.length - 1];
      const key = coordToKey(from);
      if (route.path.length > 1) {
        if (!best.has(key)) best.set(key, route);
        if (isOccupied(grid, from) || route.endOnly) continue;
      }
      for (const [dir, delta] of AXIAL_DIRECTION_DELTAS.entries()) {
        const next = { q: from.q + delta.q, r: from.r + delta.r };
        if (hexEquals(start, next) || !isInBounds(grid, next)) continue;
        if (
          options?.requirePavementRoadBonusSurface &&
          !hexHasPavementRoadBonusSurface(grid, next, movementType)
        )
          continue;
        const entry = getHexMovementCost(
          grid,
          next,
          movementType,
          from,
          movementCostContextForStep(context, route.path.length === 1),
        );
        const intoOnlyHex =
          route.path.length === 1 &&
          freeIntoOnlyHex(route.facing, dir, turnOptions?.turnRules);
        const stepTurn =
          (route.path.length === 1 &&
            turnOptions?.startsAfterStanding === true) ||
          intoOnlyHex
            ? 0
            : turns(route.facing, dir, turnOptions);
        const cost = mp + stepTurn + entry;
        if (!Number.isFinite(cost) || cost > maxCost) continue;
        if (!Number.isInteger(cost))
          throw new Error('Expected whole MP in the search corpus');
        const state = coordToKey(next) + '|' + dir;
        if (cost < (routes.get(state)?.cost ?? Infinity)) {
          routes.set(state, {
            path: [...route.path, next],
            facing: dir,
            cost,
            endOnly: intoOnlyHex,
          });
        }
      }
    }
  }
  return best;
}

/** One origin and grid per projection. Preserve the frozen path on ties,
 * unreachable destinations and unbounded diagnostic searches. */
export function projectionSearch(
  facing: number,
  turnOptions?: IOracleTurnOptions,
): (request: IFindPathRequest) => readonly IHexCoordinate[] | null {
  const cache = new Map<string, ReturnType<typeof routesByBudget>>();
  return (request: IFindPathRequest) => {
    const original = findPath(request);
    const {
      grid,
      end,
      maxCost,
      movementType = 'walk',
      context,
      options,
    } = request;
    if (
      !original ||
      maxCost === undefined ||
      !Number.isSafeInteger(maxCost) ||
      maxCost === Number.MAX_SAFE_INTEGER
    )
      return original;
    const key = JSON.stringify([movementType, context, options, maxCost]);
    let routes = cache.get(key);
    if (!routes) {
      routes = routesByBudget(request, facing, turnOptions);
      cache.set(key, routes);
    }
    const candidate = routes.get(coordToKey(end));
    if (!candidate) return original;
    const cost =
      calculatePathMovementCost(grid, original, movementType, context) +
      turnCost(original, facing, turnOptions);
    if (candidate.cost >= cost) return original;
    return candidate.path;
  };
}
