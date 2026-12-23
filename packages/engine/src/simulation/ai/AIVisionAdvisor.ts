/**
 * AI spotting and vision advisor — fog-of-war awareness.
 *
 * Per `add-ai-advanced-systems` design D3: the engine ships a per-side
 * fog-of-war module (`packages/engine/src/lib/multiplayer/server/fogOfWar.ts`) that decides,
 * via `canPlayerSeeUnit` in `packages/engine/src/utils/gameplay/visibility.ts`, whether one
 * side can see a unit — line of sight within sensor range. The bot reads
 * none of it. This advisor consumes those same fog-of-war spotting
 * primitives (without modifying the module) and advises move scoring:
 *
 *   - **scouting** — a destination that newly spots a previously-unspotted
 *     enemy earns a bonus. Spotting an enemy that no friendly unit could
 *     see before enables indirect fire and lance awareness.
 *   - **LOS-breaking** — a destination that breaks an enemy's spotting line
 *     to the moving unit earns a smaller bonus. This complements A1's
 *     LOS-denial term (which uses raw `calculateLOS`); A4's term is
 *     fog-of-war-aware — it values denying the *enemy's* spotting of this
 *     unit, i.e. the enemy can no longer see this unit within its sensor
 *     range.
 *
 * The advisor models spotting with exactly the primitives `fogOfWar.ts`
 * uses — `calculateLOS` for terrain-blocked line of sight, plus a
 * sensor-range distance gate (`canPlayerSeeUnit`'s `DEFAULT_SENSOR_RANGE`).
 * It never modifies the fog-of-war module and never hides enemy positions
 * from the bot's planner (proposal Non-Goals): the bot reasons with full
 * knowledge of enemy positions; the advisor only *values* gaining spotting.
 *
 * This module is a pure deterministic function of unit / grid state — it
 * never consumes `SeededRandom` (design D6).
 *
 * @spec openspec/changes/add-ai-advanced-systems/specs/simulation-system/spec.md
 *   Requirement: AI Spotting and Vision Awareness
 */

import type {
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
} from '@/types/gameplay';
import {
  buildVisibilityState,
  canPlayerSeeUnit,
  visibleUnitsForPlayer,
  type VisibilityState,
} from '@/utils/gameplay/visibility';

import type { IAIUnitState } from './types';

const VISION_GAME_ID = 'ai-vision-advisor';

/**
 * The advice an `AIVisionAdvisor` produces for one candidate destination.
 * Both fields are non-negative magnitudes; `scoreMove` combines them as
 * `scoutBonus + losBreakBonus`, scaled by `visionWeight`.
 */
export interface IVisionAdvice {
  /** Bonus magnitude for scouting a previously-unspotted enemy (>= 0). */
  readonly scoutBonus: number;
  /** Bonus magnitude for breaking an enemy's spotting line to this unit (>= 0). */
  readonly losBreakBonus: number;
}

/** The inert advice — both terms zero. Returned on the disabled / no-data path. */
const NO_ADVICE: IVisionAdvice = { scoutBonus: 0, losBreakBonus: 0 };

/**
 * The sensor range, in hexes, beyond which a unit cannot spot an enemy even
 * with clear line of sight. Mirrors `DEFAULT_SENSOR_RANGE` in
 * `packages/engine/src/utils/gameplay/visibility.ts` — the fog-of-war baseline `canPlayerSeeUnit`
 * uses — so the advisor's spotting model matches the engine's.
 */
const SENSOR_RANGE = 10;

/**
 * The full LOS-break bonus is a fraction of the scouting bonus. Per design
 * D3 the LOS-break term is a "smaller `+visionWeight` share" — it complements
 * A1's LOS-denial term rather than duplicating it, so it only tilts ties.
 */
const LOS_BREAK_FRACTION = 0.4;

/**
 * The inputs `adviseDestination` needs beyond the destination hex.
 */
export interface IVisionContext {
  /** The hex grid — needed for `calculateLOS` terrain blocking. */
  readonly grid: IHexGrid;
  /** Every living enemy unit visible to the planner. */
  readonly enemies: readonly IAIUnitState[];
  /**
   * The moving unit's friendly lancemates (excluding the unit itself). Used
   * to decide whether an enemy was *previously* spotted by the side — an
   * enemy already in a lancemate's LOS + sensor range is not newly scouted.
   * Empty / absent => only the moving unit's own prior spotting counts.
   */
  readonly lancemates?: readonly IAIUnitState[];
  /** Optional rules governing LOS (omitted = legacy diagram LOS, `[]` = TW, TacOps). */
  readonly optionalRules?: readonly string[];
  /** Additional live unit occupants (e.g., grounded DropShips not in `enemies`/`lancemates`). */
  readonly occupants?: readonly IAIUnitState[];
}

function aiUnitToVisibilityUnit(
  unit: IAIUnitState,
  side: GameSide,
  position: IHexCoordinate = unit.position,
): IUnitGameState {
  return {
    id: unit.unitId,
    side,
    position,
    facing: unit.facing,
    heat: unit.heat,
    movementThisTurn: unit.movementType,
    hexesMovedThisTurn: unit.hexesMoved,
    armor: {},
    structure: {},
    destroyedLocations: unit.destroyedLocations
      ? [...unit.destroyedLocations]
      : [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: unit.destroyed,
    lockState: LockState.Pending,
    ...(unit.unitType !== undefined ? { unitType: unit.unitType } : {}),
    ...(unit.isAirborne !== undefined ? { isAirborne: unit.isAirborne } : {}),
  };
}

function buildVisionState(
  units: readonly IUnitGameState[],
  grid: IHexGrid,
  optionalRules?: readonly string[],
): VisibilityState {
  const unitMap: Record<string, IUnitGameState> = {};
  for (const unit of units) {
    unitMap[unit.id] = unit;
  }
  const baseState: IGameState = {
    gameId: VISION_GAME_ID,
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: unitMap,
    turnEvents: [],
  };
  return buildVisibilityState(baseState, {
    grid,
    ...(optionalRules !== undefined ? { optionalRules } : {}),
  });
}

function deduplicateExtraOccupants(
  occupants: readonly IAIUnitState[] | undefined,
  knownUnitIds: ReadonlySet<string>,
): readonly IAIUnitState[] {
  if (!occupants || occupants.length === 0) return [];
  const seen = new Set(knownUnitIds);
  const extra: IAIUnitState[] = [];
  for (const occupant of occupants) {
    if (occupant.destroyed || seen.has(occupant.unitId)) continue;
    seen.add(occupant.unitId);
    extra.push(occupant);
  }
  return extra;
}

/**
 * True when `observer` can spot a unit at `targetPos` — terrain-unblocked
 * line of sight within sensor range. Delegates to the shared authoritative
 * visibility owner (`buildVisibilityState` / `canPlayerSeeUnit`).
 */
function canSpot(
  observerPos: IHexCoordinate,
  targetPos: IHexCoordinate,
  grid: IHexGrid,
  optionalRules?: readonly string[],
  occupants?: readonly IAIUnitState[],
): boolean {
  const observer: IUnitGameState = {
    id: '__observer__',
    side: GameSide.Player,
    position: observerPos,
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  };
  const target: IUnitGameState = {
    ...observer,
    id: '__target__',
    side: GameSide.Opponent,
    position: targetPos,
  };
  const extra = deduplicateExtraOccupants(
    occupants,
    new Set([observer.id, target.id]),
  );
  return canPlayerSeeUnit(
    GameSide.Player,
    target.id,
    buildVisionState(
      [
        observer,
        target,
        ...extra.map((occ) => aiUnitToVisibilityUnit(occ, GameSide.Opponent)),
      ],
      grid,
      optionalRules,
    ),
  );
}

/**
 * Advise move scoring for one candidate destination of the moving unit.
 *
 *   - `scoutBonus` — for each living enemy that NO friendly unit (the moving
 *     unit at its current hex, or any lancemate) can currently spot, but
 *     that the moving unit COULD spot from the destination, add one unit of
 *     bonus. The destination newly reveals that enemy to the bot's side.
 *   - `losBreakBonus` — when at least one enemy can currently spot the
 *     moving unit (LOS + sensor range to its current hex) but NO enemy can
 *     spot it at the destination, add the fractional LOS-break bonus. The
 *     destination breaks the enemy's spotting line to the unit.
 *
 * Both terms are raw magnitudes; the caller scales them by `visionWeight`.
 *
 * Pure — never mutates inputs, consumes no `SeededRandom`.
 */
export function adviseDestination(
  movingUnit: IAIUnitState,
  destination: IHexCoordinate,
  context: IVisionContext,
): IVisionAdvice {
  const { grid, enemies, optionalRules } = context;
  const livingLancemates = (context.lancemates ?? []).filter(
    (mate) => !mate.destroyed && mate.unitId !== movingUnit.unitId,
  );
  const livingEnemies = enemies.filter(
    (enemy) => !enemy.destroyed && enemy.unitId !== movingUnit.unitId,
  );
  if (livingEnemies.length === 0) {
    return NO_ADVICE;
  }

  const knownUnitIds = new Set<string>([
    movingUnit.unitId,
    ...livingLancemates.map((mate) => mate.unitId),
    ...livingEnemies.map((enemy) => enemy.unitId),
  ]);
  const extraOccupants = deduplicateExtraOccupants(
    context.occupants,
    knownUnitIds,
  );

  // --- Scouting ---------------------------------------------------------
  const originFriendlyState = buildVisionState(
    [
      aiUnitToVisibilityUnit(movingUnit, GameSide.Player),
      ...livingLancemates.map((mate) =>
        aiUnitToVisibilityUnit(mate, GameSide.Player),
      ),
      ...livingEnemies.map((enemy) =>
        aiUnitToVisibilityUnit(enemy, GameSide.Opponent),
      ),
      ...extraOccupants.map((occ) =>
        aiUnitToVisibilityUnit(occ, GameSide.Opponent),
      ),
    ],
    grid,
    optionalRules,
  );
  const spottedNowIds = new Set(
    visibleUnitsForPlayer(GameSide.Player, originFriendlyState),
  );
  const unspottedEnemies = livingEnemies.filter(
    (enemy) => !spottedNowIds.has(enemy.unitId),
  );

  let scoutBonus = 0;
  if (unspottedEnemies.length > 0) {
    const destMoverState = buildVisionState(
      [
        aiUnitToVisibilityUnit(movingUnit, GameSide.Player, destination),
        ...livingLancemates.map((mate) =>
          aiUnitToVisibilityUnit(mate, GameSide.Opponent),
        ),
        ...livingEnemies.map((enemy) =>
          aiUnitToVisibilityUnit(enemy, GameSide.Opponent),
        ),
        ...extraOccupants.map((occ) =>
          aiUnitToVisibilityUnit(occ, GameSide.Opponent),
        ),
      ],
      grid,
      optionalRules,
    );
    const spottedAtDestIds = new Set(
      visibleUnitsForPlayer(GameSide.Player, destMoverState),
    );
    for (const enemy of unspottedEnemies) {
      if (spottedAtDestIds.has(enemy.unitId)) {
        scoutBonus += 1;
      }
    }
  }

  // --- LOS-breaking -----------------------------------------------------
  const originEnemyState = buildVisionState(
    [
      aiUnitToVisibilityUnit(movingUnit, GameSide.Player),
      ...livingLancemates.map((mate) =>
        aiUnitToVisibilityUnit(mate, GameSide.Player),
      ),
      ...extraOccupants.map((occ) =>
        aiUnitToVisibilityUnit(occ, GameSide.Player),
      ),
      ...livingEnemies.map((enemy) =>
        aiUnitToVisibilityUnit(enemy, GameSide.Opponent),
      ),
    ],
    grid,
    optionalRules,
  );
  const spottedAtOrigin = canPlayerSeeUnit(
    GameSide.Opponent,
    movingUnit.unitId,
    originEnemyState,
  );
  let losBreakBonus = 0;
  if (spottedAtOrigin) {
    const destEnemyState = buildVisionState(
      [
        aiUnitToVisibilityUnit(movingUnit, GameSide.Player, destination),
        ...livingLancemates.map((mate) =>
          aiUnitToVisibilityUnit(mate, GameSide.Player),
        ),
        ...extraOccupants.map((occ) =>
          aiUnitToVisibilityUnit(occ, GameSide.Player),
        ),
        ...livingEnemies.map((enemy) =>
          aiUnitToVisibilityUnit(enemy, GameSide.Opponent),
        ),
      ],
      grid,
      optionalRules,
    );
    const spottedAtDestination = canPlayerSeeUnit(
      GameSide.Opponent,
      movingUnit.unitId,
      destEnemyState,
    );
    if (!spottedAtDestination) {
      losBreakBonus = LOS_BREAK_FRACTION;
    }
  }

  return { scoutBonus, losBreakBonus };
}

/**
 * Convenience guard for callers that resolved an inert advanced block — when
 * advanced systems are disabled the advisor is never consulted, but exposing
 * the inert advice keeps the call site uniform.
 */
export function inertVisionAdvice(): IVisionAdvice {
  return NO_ADVICE;
}

/**
 * Per-change test hook: re-export the spotting model constants so unit tests
 * can pin the vision math. Not part of the public surface.
 */
export const __testing__ = {
  SENSOR_RANGE,
  LOS_BREAK_FRACTION,
  canSpot,
};
