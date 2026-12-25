/**
 * Single owner for AI ranged target to-hit estimation, shared by
 * `AttackAITargetScoring.scoreTarget` and `AIFireCoordinator.expectedDamage`.
 *
 * Delegates all rule computations to the authoritative pure gameplay owners:
 * - To-hit aggregation, movement/TMM, heat, wounds, cover/hull-down replace,
 *   min-range, and range brackets: `@/utils/gameplay/toHit`
 * - Board line of sight & intervening terrain: `@/utils/gameplay/lineOfSight`
 * - Mek-only standing partial cover: `@/utils/gameplay/terrainCover`
 * - Indirect-fire weapon eligibility: `@/utils/gameplay/indirectFire`
 * - Hydrated attacker/target state (e.g. BattleMech-only pilot wounds,
 *   immobility): forwarded via `AIUnitProjection.projectAIUnit` ->
 *   `@/utils/gameplay/toHit/stateHydration`.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/client/bot/princess/WeaponFireInfo.java:415-418,1084-1086,1112`
 * - `megamek/src/megamek/client/bot/princess/FireControl.java:363-375,897-902,1042-1047`
 * - `megamek/src/megamek/common/PartialCover.java:59-64,83-93`
 * - `megamek/src/megamek/common/LosEffects.java:717,1771-1781`
 * - `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:154-155,283-291`
 * - `megamek/src/megamek/common/actions/compute/ComputeAttackerToHitMods.java:423-451`
 */

import type {
  IHexGrid,
  IToHitModifierDetail,
  RangeBracket,
} from '@/types/gameplay';

import { flightAttackModifier } from '@/utils/gameplay/aerospace/flightAttack';
import { buildEnvironmentalAttackModifiers } from '@/utils/gameplay/combatProjection.conditions';
import {
  iNarcHomingModifier,
  isTagDesignatorWeapon,
  narcPodModifier,
} from '@/utils/gameplay/designatorMarkers';
import { ghostTargetModifiers } from '@/utils/gameplay/electronicWarfare/ghostTargets';
import { isGroundToGroundGameAttack } from '@/utils/gameplay/groundToGround';
import { directMortarModifiers } from '@/utils/gameplay/indirectFire';
import { loadedSemiGuided } from '@/utils/gameplay/indirectFireSemiGuided';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { isArmLocation } from '@/utils/gameplay/overheadArms';
import { strictestApplicableMinimumRange } from '@/utils/gameplay/range';
import { getTargetCoverInfo } from '@/utils/gameplay/terrainCover';
import {
  calculateInterveningTerrainModifier,
  calculateToHit,
  getRangeBracket,
} from '@/utils/gameplay/toHit';
import { aggregateModifiers } from '@/utils/gameplay/toHit/aggregation';
import { applySemiGuidedTag } from '@/utils/gameplay/toHit/semiGuidedTagModifiers';
import { weaponAttackDistance } from '@/utils/gameplay/weaponAttackDistance';

import type { IAIUnitState, IWeapon } from './types';

import {
  canAttemptIndirectWithSight,
  canWeaponsEngageWithGridLOS,
} from './AIAttackSight';
import { plannedLineOfSight } from './AILineOfSight';
import { weaponAsFiredAt } from './AILoadedWeapon';
import {
  terrainUnit,
  resolveTargetCoverOptionsForAI,
  collectBoardTerrainModifiers,
  enhancedImagingFor,
  buildAttackerToHitState,
  buildTargetToHitState,
} from './AIShotProjection';
export { canWeaponsEngageWithGridLOS } from './AIAttackSight';

import {
  createWeaponPlanningLegalityCheck,
  isAIWeaponReachableWithAmmo,
  selectPlannableWeapons,
  weaponsInReach,
} from './AttackAIWeaponSelection';

export interface IAITargetEstimateOptions {
  /** Optional encounter board grid for LOS, partial cover, and terrain modifiers. */
  readonly grid?: IHexGrid;
  /**
   * When `true`, restrict ranged weapon candidates to mounts passing
   * `selectPlannableWeapons` (arc/facing/torso twist, hull-down, same-hex,
   * ammo, range, and represented underwater rules) and return `impossible`
   * when no weapon can legally fire rather than falling back to the coarse
   * `3/6/9` range profile.
   */
  readonly enforceWeaponPlanningLegality?: boolean;
}

interface IAITargetToHitEstimateOptions extends IAITargetEstimateOptions {
  /**
   * Optional specific weapon to evaluate (used per-weapon by
   * `AIFireCoordinator.expectedDamage`). When omitted, the estimator evaluates
   * the attacker's live ammo-ready in-range weapons and returns the lowest-TN
   * legal shot, falling back to the documented coarse `3/6/9` range profile
   * only when no live weapon reaches `distance`.
   */
  readonly weapon?: IWeapon;
}

interface IAITargetToHitEstimate {
  /** True when direct LOS exists (always `true` when `grid` is omitted). */
  readonly hasLOS: boolean;
  /** True when the estimated shot relies on indirect fire (no direct LOS). */
  readonly usesIndirectFire: boolean;
  /** True when the target stands in partial cover from this attacker. */
  readonly partialCover: boolean;
  /** Capped BattleTech target number (`13` when impossible). */
  readonly finalToHit: number;
  /** True when the shot cannot legally be taken or `finalToHit > 12`. */
  readonly impossible: boolean;
  /** Exact 2d6 hit probability from `calculateToHit` (`0` when impossible). */
  readonly probability2d6: number;
  /**
   * Linear score factor `clamp01(1 - finalToHit / 12)` (`0` when impossible),
   * which the bot uses to rank targets by threat and chance to kill.
   */
  readonly linearKillProbability: number;
}

/**
 * Documented fallback range brackets (`<=3: Short`, `<=6: Medium`, `<=9: Long`,
 * `>9: Extreme`) used ONLY when a caller invokes target estimation without any
 * live ammo-ready weapon reaching `distance` (e.g. `AIThreatMap` scoring distant
 * enemies, empty-weapon synthetic fixtures, or disarmed melee selection).
 */
const FALLBACK_SHORT_RANGE = 3;
const FALLBACK_MEDIUM_RANGE = 6;
const FALLBACK_LONG_RANGE = 9;
const IMPOSSIBLE_TO_HIT = 13;

/** Between 0 and 1; 0 when it is not a number. */
export function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function impossibleEstimate(hasLOS: boolean): IAITargetToHitEstimate {
  return {
    hasLOS,
    usesIndirectFire: false,
    partialCover: false,
    finalToHit: IMPOSSIBLE_TO_HIT,
    impossible: true,
    probability2d6: 0,
    linearKillProbability: 0,
  };
}

interface IShotEvalContext {
  readonly grid: IHexGrid | undefined;
  readonly attacker: IAIUnitState;
  readonly target: IAIUnitState;
  readonly distance: number;
  readonly hasDirectLOS: boolean;
  readonly usesIndirectFire: boolean;
  readonly partialCover: boolean;
  readonly terrainModifiers: readonly IToHitModifierDetail[];
}

function evaluateShot(
  ctx: IShotEvalContext,
  rangeBracket: RangeBracket,
  minRange: number,
  weapon?: IWeapon,
): IAITargetToHitEstimate {
  const indirect =
    weapon && ctx.usesIndirectFire
      ? ctx.attacker.sightByTarget
          ?.get(ctx.target.unitId)
          ?.indirect.get(weapon.id)
      : undefined;
  const shooter = terrainUnit(ctx.attacker);
  const target = terrainUnit(ctx.target);
  const base = ctx.attacker.estimatedShotContext?.attackerState;
  const modifiers = [
    ...ctx.terrainModifiers,
    ...buildEnvironmentalAttackModifiers({
      environmentalConditions: ctx.attacker.environmentalConditions,
      weapon,
      attackerUnit: {
        abilities: ctx.attacker.abilities ?? base?.abilities,
        pilotSpas: shooter.pilotSpas,
        designatedEnvironment: base?.designatedEnvironment,
        neuralInterfaceActive: base?.neuralInterfaceActive,
      },
      targetUnit: { ...target, heat: ctx.target.heat },
    }),
  ];
  const probeRelief = ctx.usesIndirectFire
    ? indirect?.probeRelief
    : ctx.attacker.sightByTarget?.get(ctx.target.unitId)?.probeRelief;
  modifiers.push(...(probeRelief ?? []));
  const followsTag =
    weapon !== undefined &&
    ctx.target.tagDesignated === true &&
    loadedSemiGuided(ctx.attacker.ammoState, weapon);
  modifiers.push(
    ...ghostTargetModifiers(
      ctx.attacker.sightByTarget?.get(ctx.target.unitId)?.ghostTargets,
      {
        isTag: weapon !== undefined && isTagDesignatorWeapon(weapon),
        followsTag,
      },
    ),
  );
  modifiers.push(...directMortarModifiers(weapon, ctx.usesIndirectFire));
  const flight = flightAttackModifier(
    {
      ...shooter,
      position: ctx.attacker.position,
      abilities: ctx.attacker.abilities ?? base?.abilities,
    },
    { ...target, position: ctx.target.position, facing: ctx.target.facing },
    weapon?.name,
  );
  if (flight) modifiers.push(flight);
  if (weapon) {
    const { side, ammoState, narcHelpsToHit = false } = ctx.attacker;
    const { iNarcHomingTeams = [], narcPodTeams = [] } = ctx.target;
    const guided = { attackerTeamId: side, weapon, ammoState };
    const homing = iNarcHomingModifier({
      ...guided,
      homingTeams: iNarcHomingTeams,
    });
    if (homing) modifiers.push(homing);
    const mark = narcPodModifier({
      ...guided,
      markedTeams: narcPodTeams,
      isIndirect: ctx.usesIndirectFire,
      ruleOn: narcHelpsToHit,
    });
    if (mark) modifiers.push(mark);
  }
  if (ctx.attacker.iNarcHaywire) modifiers.push(ctx.attacker.iNarcHaywire);
  if (indirect) {
    const terrain = calculateInterveningTerrainModifier(
      indirect.spotterLos?.interveningTerrainEffects ?? [],
    );
    if (terrain) modifiers.push(terrain);
    const imaging = enhancedImagingFor(
      ctx.attacker,
      ctx.target,
      [],
      indirect.spotterLos?.interveningTerrainEffects ?? [],
    );
    if (imaging) modifiers.push(imaging);
    if (indirect.penalty > 0)
      modifiers.push({
        name: 'Indirect fire',
        value: indirect.penalty,
        source: 'other',
      });
  }
  const c3 =
    weapon && !ctx.usesIndirectFire
      ? ctx.attacker.c3BracketsByTarget?.get(ctx.target.unitId)?.get(weapon.id)
      : undefined;
  const unmarked = calculateToHit({
    rules: ctx.attacker.rangedRules,
    attacker: buildAttackerToHitState(
      ctx.attacker,
      ctx.target.unitId,
      ctx.grid,
      weapon,
      modifiers,
      ctx.usesIndirectFire && !indirect,
    ),
    target: buildTargetToHitState(ctx.target, ctx.partialCover, ctx.grid),
    rangeBracket: c3?.bestBracket ?? rangeBracket,
    directRangeBracket: rangeBracket,
    c3BenefitApplied: c3 !== undefined,
    ...(c3?.underEcm && { c3UnderEcm: true }),
    range: ctx.distance,
    minRange: strictestApplicableMinimumRange(
      [minRange],
      ctx.distance,
      isGroundToGroundGameAttack(shooter, target),
    ),
    ...(weapon ? { weaponId: weapon.id } : {}),
  });
  const calc = aggregateModifiers(
    applySemiGuidedTag(
      {
        isSemiGuided:
          weapon !== undefined &&
          loadedSemiGuided(ctx.attacker.ammoState, weapon),
        targetTagDesignated: ctx.target.tagDesignated,
        isIndirectFire: ctx.usesIndirectFire,
        isBlindLob: indirect?.blind,
      },
      unmarked.modifiers,
    ),
    hasGunneryAptitude(ctx.attacker.abilities ?? base?.abilities),
  );

  return {
    hasLOS: ctx.hasDirectLOS,
    usesIndirectFire: ctx.usesIndirectFire,
    partialCover: ctx.partialCover,
    finalToHit: calc.finalToHit,
    impossible: calc.impossible,
    probability2d6: calc.impossible ? 0 : calc.probability,
    linearKillProbability: calc.impossible
      ? 0
      : clamp01(1 - calc.finalToHit / 12),
  };
}

function evaluateWeaponShot(
  ctx: IShotEvalContext,
  weapon: IWeapon,
): IAITargetToHitEstimate {
  return evaluateShot(
    ctx,
    getRangeBracket(
      ctx.distance,
      weapon.shortRange,
      weapon.mediumRange,
      weapon.longRange,
      weapon.extremeRange,
    ),
    weapon.minRange,
    weapon,
  );
}

function bestWeaponEstimate(
  ctx: IShotEvalContext,
  weapons: readonly IWeapon[],
): IAITargetToHitEstimate {
  let best: IAITargetToHitEstimate | null = null;
  for (const weapon of weapons) {
    const candidate = evaluateWeaponShot(ctx, weapon);
    if (
      best === null ||
      (candidate.impossible !== best.impossible
        ? !candidate.impossible
        : candidate.finalToHit < best.finalToHit)
    ) {
      best = candidate;
    }
  }
  return best ?? impossibleEstimate(ctx.hasDirectLOS);
}

/**
 * Single-owner check for whether `attacker` has at least one planned weapon
 * that can legally engage `target` (mount legality + optional grid LOS /
 * indirect-fire legality) and can hit it. Shared by coordinated and self-scored selection.
 */
export function hasEngageablePlannedWeapons(
  attacker: IAIUnitState,
  target: IAIUnitState,
  options?: IAITargetEstimateOptions,
): boolean {
  const grid = options?.grid;
  const planned = selectPlannableWeapons(
    attacker,
    target,
    grid !== undefined ? { grid } : undefined,
  );
  if (planned.length === 0) return false;
  return (
    (grid === undefined ||
      canWeaponsEngageWithGridLOS(attacker, target, planned, grid)) &&
    planned.some((weapon) => canHit(attacker, target, weapon, grid))
  );
}

/** Whether two dice can reach the number `weapon` needs against `target`. */
export function canHit(
  attacker: IAIUnitState,
  target: IAIUnitState,
  weapon: IWeapon,
  grid?: IHexGrid,
): boolean {
  return !estimateAIAttackToHit(attacker, target, { weapon, grid }).impossible;
}

/**
 * Estimate the BattleTech ranged to-hit number and hit probabilities for an AI
 * attacker engaging `target` using shared gameplay rules.
 */
export function estimateAIAttackToHit(
  attacker: IAIUnitState,
  target: IAIUnitState,
  options?: IAITargetToHitEstimateOptions,
): IAITargetToHitEstimate {
  const distance = weaponAttackDistance(attacker, target);
  const grid = options?.grid;
  const sight = attacker.sightByTarget?.get(target.unitId);
  const los =
    (isArmLocation(options?.weapon?.location) ? sight?.fromArms : undefined) ??
    sight?.direct ??
    (grid !== undefined
      ? plannedLineOfSight(attacker, target, grid)
      : undefined);
  const hasDirectLOS = los?.hasLOS ?? true;
  if (target.nativeDamageUnavailable) return impossibleEstimate(hasDirectLOS);
  const canAttemptIndirect = (weapon: IWeapon) =>
    canAttemptIndirectWithSight(attacker, target, weapon);

  const makeContext = (usesIndirectFire: boolean): IShotEvalContext => ({
    grid,
    attacker,
    target,
    distance,
    hasDirectLOS,
    usesIndirectFire,
    partialCover:
      grid !== undefined && !usesIndirectFire
        ? getTargetCoverInfo(
            grid,
            attacker.position,
            target.position,
            resolveTargetCoverOptionsForAI(target),
            los,
          ).partialCover
        : false,
    terrainModifiers: collectBoardTerrainModifiers(
      grid,
      los,
      target,
      usesIndirectFire,
      attacker,
    ),
  });

  const enforcePlanningLegality =
    options?.enforceWeaponPlanningLegality === true;
  const planningOptions = grid !== undefined ? { grid } : undefined;
  const explicitWeapon =
    options?.weapon && weaponAsFiredAt(attacker, options.weapon, distance);
  if (explicitWeapon !== undefined) {
    if (
      !isAIWeaponReachableWithAmmo(attacker, explicitWeapon, distance) ||
      (enforcePlanningLegality &&
        !createWeaponPlanningLegalityCheck(
          attacker,
          target,
          planningOptions,
        )(explicitWeapon))
    ) {
      return impossibleEstimate(hasDirectLOS);
    }
    const usesIndirectFire = !hasDirectLOS;
    if (usesIndirectFire && !canAttemptIndirect(explicitWeapon)) {
      return impossibleEstimate(false);
    }
    return evaluateWeaponShot(makeContext(usesIndirectFire), explicitWeapon);
  }

  const reachableWeapons = enforcePlanningLegality
    ? selectPlannableWeapons(attacker, target, planningOptions)
    : weaponsInReach(attacker, distance);
  if (enforcePlanningLegality && reachableWeapons.length === 0) {
    return impossibleEstimate(hasDirectLOS);
  }
  const damagingReachable = reachableWeapons.filter((w) => w.damage > 0);
  const candidatePool =
    damagingReachable.length > 0 ? damagingReachable : reachableWeapons;

  if (!hasDirectLOS) {
    const indirectCandidates = candidatePool.filter(canAttemptIndirect);
    return indirectCandidates.length === 0
      ? impossibleEstimate(false)
      : bestWeaponEstimate(makeContext(true), indirectCandidates);
  }

  const directContext = makeContext(false);
  if (candidatePool.length > 0) {
    return bestWeaponEstimate(directContext, candidatePool);
  }

  // Documented fallback when no live ammo-ready weapon reaches `distance`
  // (e.g. distant `AIThreatMap` ranking, empty-weapon synthetic tests, or
  // disarmed melee selection). Still evaluates real attacker/target/terrain
  // modifiers through `calculateToHit`.
  return evaluateShot(
    directContext,
    getRangeBracket(
      distance,
      FALLBACK_SHORT_RANGE,
      FALLBACK_MEDIUM_RANGE,
      FALLBACK_LONG_RANGE,
      Number.POSITIVE_INFINITY,
    ),
    0,
  );
}
