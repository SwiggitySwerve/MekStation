import type {
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay';

import { FiringArc, MovementType, TerrainType } from '@/types/gameplay';
import { hasAmmoForAI } from '@/utils/gameplay/ammoTracking/weapons';
import { determineArc } from '@/utils/gameplay/firingArcs';
import { normalizeFacing } from '@/utils/gameplay/gameSessionTorsoTwist';
import { isBurning } from '@/utils/gameplay/hexFire';
import { getHex } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import { canFireInSameHex } from '@/utils/gameplay/infantry/ranged';
import { terrainTagOffersCover } from '@/utils/gameplay/terrainCover';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';
import { weaponMountCoversTargetArc } from '@/utils/gameplay/weaponMountArcs';
import { weaponUsesSecondaryFacing } from '@/utils/gameplay/weaponMountFiringArc';

import type { IElectronicWarfareContext } from './AIElectronicWarfareAdvisor';
import type { ObjectiveRole } from './AIObjectivePlanner';
import type { IAIPath } from './AITerrainPathfinder';
import type {
  IAITierAdvancedParameters,
  IAITierCoordinationParameters,
  IAITierMovementParameters,
  IAITierObjectiveParameters,
} from './AITierRegistry';
import type { IVisionContext } from './AIVisionAdvisor';
import type { IAIUnitState, IMove } from './types';

import { adviseDestination as adviseEcmDestination } from './AIElectronicWarfareAdvisor';
import { plannedLineOfSight } from './AILineOfSight';
import { missionGoalScore } from './AIMissionGoal';
import { adviseDestination as adviseVisionDestination } from './AIVisionAdvisor';
import { attackerArcContextFromAIUnit } from './AttackAIWeaponSelection';
import { RangeEstimates } from './MoveAI.range';

export interface IScoreMoveContext {
  readonly attacker: IAIUnitState;
  readonly allUnits: readonly IAIUnitState[];
  readonly grid: IHexGrid;
  readonly highestThreatTarget?: IAIUnitState;
  readonly bearingShares?: IBearingShares;
  readonly rangeEstimates?: RangeEstimates;
  readonly capability?: IMovementCapability;
  readonly tierMovement?: IAITierMovementParameters;
  readonly pathByDestination?: ReadonlyMap<string, IAIPath>;
  readonly tierCoordination?: IAITierCoordinationParameters;
  readonly lanceCentroid?: IHexCoordinate;
  readonly lancemates?: readonly IAIUnitState[];
  readonly tierObjective?: IAITierObjectiveParameters;
  readonly objectiveRole?: ObjectiveRole;
  readonly objectiveHex?: IHexCoordinate;
  readonly tierAdvanced?: IAITierAdvancedParameters;
  readonly jumpEvaluationScore?: number;
  readonly electronicWarfare?: IElectronicWarfareContext;
  readonly vision?: IVisionContext;
}

const ON_MARKER_BONUS_HEXES = 20;
const ADJACENT_HOLD_FRACTION = 0.5;

function destinationOffersCover(
  grid: IHexGrid,
  destination: IHexCoordinate,
): boolean {
  const hex = getHex(grid, destination);
  if (!hex) return false;
  return terrainTagOffersCover(hex.terrain);
}

const MAP_CENTER: IHexCoordinate = { q: 0, r: 0 };

/** Where a unit heads with no enemy in sight: without a hint, to the middle. */
export const lookingFor = ({ searchHex }: IAIUnitState): IHexCoordinate =>
  searchHex ?? MAP_CENTER;

/** What a shot that needs a torso twist is worth next to one straight ahead. */
const TWISTED_SHOT = 0.9;

/** Share of a unit's weapon damage that can fire into each arc. */
export type ArcShares = Readonly<Record<FiringArc, number>>;

export interface IBearingShares {
  /** Mounts that keep to the facing of the legs. */
  readonly fixed: ArcShares;
  /** Mounts that turn with the torso. */
  readonly torso: ArcShares;
  /** Share that can fire at an enemy in the unit's own hex. */
  readonly sameHex: number;
}

/**
 * Where a unit's weapons bear, as shares of all its weapon damage. A unit with
 * no working weapon counts as armed to the front and never twists.
 */
export function weaponBearingShares(unit: IAIUnitState): IBearingShares {
  const armed = unit.weapons.filter(
    (weapon) =>
      !weapon.destroyed &&
      weapon.damage > 0 &&
      hasAmmoForAI(weapon, unit.ammo[weapon.id]),
  );
  const total = armed.reduce((sum, weapon) => sum + weapon.damage, 0);
  const context = attackerArcContextFromAIUnit(unit);
  const share = (arc: FiringArc, turns: boolean): number =>
    total === 0
      ? Number(arc === FiringArc.Front && !turns)
      : armed
          .filter(
            (weapon) =>
              weaponUsesSecondaryFacing(context, weapon) === turns &&
              weaponMountCoversTargetArc(weapon, arc),
          )
          .reduce((sum, weapon) => sum + weapon.damage, 0) / total;
  const shares = (turns: boolean): ArcShares => ({
    [FiringArc.Front]: share(FiringArc.Front, turns),
    [FiringArc.Left]: share(FiringArc.Left, turns),
    [FiringArc.Right]: share(FiringArc.Right, turns),
    [FiringArc.Rear]: share(FiringArc.Rear, turns),
  });
  const sameHex = armed
    .filter((weapon) => canFireInSameHex(unit, weapon))
    .reduce((sum, weapon) => sum + weapon.damage, 0);
  return {
    fixed: shares(false),
    torso: shares(true),
    sameHex: total === 0 ? 0 : sameHex / total,
  };
}

export function scoreMove(move: IMove, ctx: IScoreMoveContext): number {
  return (
    scoreDestination(move, ctx) + scoreFacing(move, ctx) - (move.wayCost ?? 0)
  );
}

/**
 * Up to 500 for bringing the unit's weapons to bear on the biggest threat,
 * with the torso turned as far as it helps. A shot that needs the twist counts
 * a little less: only a unit facing its enemy can also kick it.
 */
export function scoreFacing(move: IMove, ctx: IScoreMoveContext): number {
  const { attacker, allUnits, highestThreatTarget } = ctx;
  const aim =
    highestThreatTarget && !highestThreatTarget.destroyed
      ? highestThreatTarget.position
      : allUnits.length === 0
        ? lookingFor(attacker)
        : undefined;
  if (!aim) return 0;
  const { fixed, torso, sameHex } =
    ctx.bearingShares ?? weaponBearingShares(attacker);
  if (allUnits.length > 0 && hexDistance(move.destination, aim) === 0)
    return 500 * sameHex;
  const arcAt = (turn: number): FiringArc =>
    determineArc(
      {
        unitId: attacker.unitId,
        coord: move.destination,
        facing: normalizeFacing(move.facing + turn),
        prone: false,
      },
      aim,
    ).arc;
  const ahead = arcAt(0);
  const range = attacker.isRetreating ? 0 : (attacker.torsoTwistRange ?? 0);
  let best = torso[ahead];
  for (let turn = 1; turn <= range; turn++) {
    best = Math.max(
      best,
      TWISTED_SHOT * torso[arcAt(turn)],
      TWISTED_SHOT * torso[arcAt(-turn)],
    );
  }
  return 500 * (fixed[ahead] + best);
}

/** The part of a move's score that is the same for every facing. */
export function scoreDestination(move: IMove, ctx: IScoreMoveContext): number {
  const { attacker, allUnits, grid } = ctx;
  let score = 0;

  const livingEnemies = allUnits.filter(
    (u) => !u.destroyed && u.unitId !== attacker.unitId,
  );
  const anyEnemyHasLOS = livingEnemies.some(
    (enemy) =>
      plannedLineOfSight(enemy, attacker, grid, move.destination).hasLOS,
  );
  if (anyEnemyHasLOS) score += 1000;

  score +=
    livingEnemies.length > 0
      ? (ctx.rangeEstimates ?? new RangeEstimates(attacker, grid))
          .endingAt(move.destination)
          .score(move.destination, livingEnemies)
      : -100 * hexDistance(move.destination, lookingFor(attacker));

  score -= move.heatGenerated;
  score += fireScore(move, ctx);
  score += terrainAwareScore(move, ctx);
  score += cohesionScore(move, ctx);
  score += objectiveScore(move, ctx);
  score += missionGoalScore(attacker.missionGoal, move.destination);
  score += advancedScore(move, ctx);

  return score;
}

/** Worse than any place out of the fire that the unit can shoot from. */
const BURNS_UP = 2000;
/** Five points of heat: worth a step aside, not a lost shot. */
const HOT_FEET = 250;

/** What ending the move in a burning hex costs (hexFire.RULES.md). */
function fireScore(move: IMove, { attacker, grid }: IScoreMoveContext): number {
  const terrain = getHex(grid, move.destination)?.terrain;
  if (!terrain?.includes(TerrainType.Fire)) return 0;
  if (!isBurning(terrainFeaturesFromString(terrain))) return 0;
  if (attacker.canBurn) return -BURNS_UP;
  return attacker.tracksHeat === false ? 0 : -HOT_FEET;
}

function advancedScore(move: IMove, ctx: IScoreMoveContext): number {
  const { tierAdvanced } = ctx;
  if (!tierAdvanced || !tierAdvanced.advancedSystems) return 0;

  let delta = 0;

  if (
    move.movementType === MovementType.Jump &&
    tierAdvanced.jumpTacticsWeight !== 0 &&
    ctx.jumpEvaluationScore !== undefined
  ) {
    delta += tierAdvanced.jumpTacticsWeight * ctx.jumpEvaluationScore;
  }

  if (
    ctx.electronicWarfare &&
    (tierAdvanced.ecmAvoidanceWeight !== 0 ||
      tierAdvanced.ecmCoverageWeight !== 0)
  ) {
    const advice = adviseEcmDestination(
      ctx.attacker,
      move.destination,
      ctx.electronicWarfare,
    );
    delta += tierAdvanced.ecmCoverageWeight * advice.coverageBonus;
    delta -= tierAdvanced.ecmAvoidanceWeight * advice.hostileBubblePenalty;
  }

  if (ctx.vision && tierAdvanced.visionWeight !== 0) {
    const advice = adviseVisionDestination(
      ctx.attacker,
      move.destination,
      ctx.vision,
    );
    delta +=
      tierAdvanced.visionWeight * (advice.scoutBonus + advice.losBreakBonus);
  }

  return delta;
}

function objectiveScore(move: IMove, ctx: IScoreMoveContext): number {
  const { tierObjective, objectiveRole, objectiveHex, attacker } = ctx;

  if (!tierObjective || !tierObjective.objectiveAwareness) return 0;
  if (!objectiveRole || objectiveRole === 'screen') return 0;
  if (!objectiveHex) return 0;

  const destDistance = hexDistance(move.destination, objectiveHex);

  if (objectiveRole === 'capture') {
    const { objectiveSeekingWeight } = tierObjective;
    if (objectiveSeekingWeight === 0) return 0;
    if (destDistance === 0) {
      return objectiveSeekingWeight * ON_MARKER_BONUS_HEXES;
    }
    const originDistance = hexDistance(attacker.position, objectiveHex);
    return objectiveSeekingWeight * (originDistance - destDistance);
  }

  const { objectiveHoldWeight } = tierObjective;
  if (objectiveHoldWeight === 0) return 0;
  if (destDistance === 0) return objectiveHoldWeight;
  if (destDistance === 1) {
    return objectiveHoldWeight * ADJACENT_HOLD_FRACTION;
  }
  return 0;
}

function cohesionScore(move: IMove, ctx: IScoreMoveContext): number {
  const { tierCoordination, lanceCentroid, grid, allUnits, attacker } = ctx;

  if (
    !tierCoordination ||
    !tierCoordination.lanceCoordination ||
    tierCoordination.cohesionWeight === 0
  ) {
    return 0;
  }
  if (!lanceCentroid) return 0;

  const { cohesionRadius, cohesionWeight } = tierCoordination;
  let delta = 0;

  const centroidDistance = hexDistance(move.destination, lanceCentroid);
  if (centroidDistance > cohesionRadius) {
    delta -= cohesionWeight * (centroidDistance - cohesionRadius);
  }

  const lancemates = ctx.lancemates ?? [];
  const livingEnemies = allUnits.filter(
    (u) => !u.destroyed && u.unitId !== attacker.unitId,
  );
  const destInEnemyLOS = livingEnemies.some((enemy) => {
    if (lancemates.some((m) => m.unitId === enemy.unitId)) return false;
    return plannedLineOfSight(enemy, attacker, grid, move.destination).hasLOS;
  });
  if (destInEnemyLOS) {
    const hasNearbyLancemate = lancemates.some(
      (mate) =>
        !mate.destroyed &&
        hexDistance(mate.position, move.destination) <= cohesionRadius,
    );
    if (!hasNearbyLancemate) delta -= cohesionWeight;
  }

  return delta;
}

function terrainAwareScore(move: IMove, ctx: IScoreMoveContext): number {
  const { grid, highestThreatTarget, tierMovement, pathByDestination } = ctx;

  if (!tierMovement || !tierMovement.pathfinderEnabled) return 0;

  let delta = 0;

  if (
    tierMovement.coverWeight !== 0 &&
    destinationOffersCover(grid, move.destination)
  ) {
    delta += tierMovement.coverWeight;
  }

  if (
    tierMovement.losDenialWeight !== 0 &&
    highestThreatTarget &&
    !highestThreatTarget.destroyed
  ) {
    const threatLOS = plannedLineOfSight(
      highestThreatTarget,
      ctx.attacker,
      grid,
      move.destination,
    );
    if (!threatLOS.hasLOS) delta += tierMovement.losDenialWeight;
  }

  if (tierMovement.terrainCostWeight !== 0 && pathByDestination) {
    const path = pathByDestination.get(coordToKey(move.destination));
    if (path) {
      const straightLine = hexDistance(ctx.attacker.position, move.destination);
      const inefficiency = path.totalMpCost - straightLine;
      if (inefficiency > 0) {
        delta -= tierMovement.terrainCostWeight * inefficiency;
      }
    }
  }

  return delta;
}
