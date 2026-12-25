import type { IHexGrid } from '@/types/gameplay';
import type { FiringArc } from '@/types/gameplay';

import { hasAmmoForAI } from '@/utils/gameplay/ammoTracking/weapons';
import { determineArc } from '@/utils/gameplay/firingArcs';
import {
  hullDownLegWeaponBlockedReason,
  hullDownVehicleFrontWeaponBlockedReason,
  isRepresentedVehicleAttacker,
} from '@/utils/gameplay/hullDownRestrictions';
import {
  canFireInSameHex,
  isSelfSuppliedArm,
} from '@/utils/gameplay/infantry/ranged';
import {
  protoSensorRangeBlocked,
  hasDestroyedProtoSensors,
} from '@/utils/gameplay/protomech/sensorRestrictions';
import {
  getWeaponRangeBracket,
  weaponRangeProfile,
} from '@/utils/gameplay/range';
import { weaponPassesRepresentedWaterAttackRules } from '@/utils/gameplay/underwaterAttacks';
import { getVehicleWeaponArcs } from '@/utils/gameplay/vehicleFiringArc';
import { weaponAttackGeometry } from '@/utils/gameplay/weaponAttackDistance';
import { weaponMountCoversTargetArc } from '@/utils/gameplay/weaponMountArcs';
import {
  type IAttackerArcContext,
  type IWeaponMountFacingProfile,
  resolveAttackerTorsoFacing,
  weaponMountCanFireAtHex,
  armsHeld,
} from '@/utils/gameplay/weaponMountFiringArc';

import type { IAIUnitState, IWeapon } from './types';

import { weaponAsFiredAt } from './AILoadedWeapon';

export interface IAttackPlanningOptions {
  /** Optional encounter grid used to evaluate represented underwater/torpedo rules. */
  readonly grid?: IHexGrid;
}

export function attackerArcContextFromAIUnit(
  attacker: IAIUnitState,
): IAttackerArcContext {
  return {
    unitId: attacker.unitId,
    position: attacker.position,
    facing: attacker.facing,
    secondaryFacing: attacker.secondaryFacing,
    frontTurretFacing: attacker.frontTurretFacing,
    torsoTwist: attacker.torsoTwist,
    ...(attacker.mountFacings ? { mountFacings: attacker.mountFacings } : {}),
    ...armsHeld(attacker),
    prone: attacker.prone === true,
    unitType: attacker.unitType,
    combatStateKind: attacker.combatStateKind,
    onlyMainGunTurns: attacker.onlyMainGunTurns,
  };
}

function effectiveAIMountArcProfile(
  weapon: IWeapon,
): IWeaponMountFacingProfile {
  if (
    weapon.mountingArc === undefined &&
    weapon.mountingArcs === undefined &&
    weapon.vehicleMountLocation !== undefined &&
    weapon.vehicleIsTurretMounted !== true
  ) {
    const chassisArcs = getVehicleWeaponArcs({
      mountLocation: weapon.vehicleMountLocation,
      isTurretMounted: false,
      isSponsonMounted: false,
      turretLocked: false,
    });
    if (chassisArcs.length > 0) {
      return {
        mountingArc: chassisArcs.length === 1 ? chassisArcs[0] : undefined,
        mountingArcs: chassisArcs,
        location: weapon.location,
        vehicleMountLocation: weapon.vehicleMountLocation,
        vehicleIsTurretMounted: weapon.vehicleIsTurretMounted,
      };
    }
  }

  return weapon;
}

/**
 * Per `improve-bot-basic-combat-competence` task 3.2: the arc the
 * target hex lies in relative to the attacker's effective torso/primary facing
 * (delegated to `weaponMountFiringArc.resolveAttackerTorsoFacing` so prone
 * Mechs, vehicles/non-Mechs, and `secondaryFacing` are handled by the single
 * shared owner without double-stacking torso twist).
 *
 * NOTE: `calculateFiringArc` (in `firingArc.ts`) computes the arc
 * the ATTACKER is in relative to the TARGET's facing (used for hit
 * location). We need the dual — what arc the TARGET is in relative
 * to the ATTACKER — so we use `determineArc` with the attacker as
 * the "observer" directly.
 */
export function targetArcFromAttacker(
  attacker: IAIUnitState,
  target: IAIUnitState,
): FiringArc {
  const attackerFacing = resolveAttackerTorsoFacing(
    attackerArcContextFromAIUnit(attacker),
  );

  return determineArc(
    {
      unitId: attacker.unitId,
      coord: attacker.position,
      facing: attackerFacing,
      prone: attacker.prone === true,
    },
    target.position,
  ).arc;
}

/**
 * Per `improve-bot-basic-combat-competence` task 3.2: true when a
 * weapon's mounted arc coverage includes the target's relative arc
 * from the attacker.
 *
 * Audit C-8 (2026-06-09): routed through the shared
 * `weaponMountCoversTargetArc` helper so multi-arc mounts (arm-mounted
 * mech weapons hydrate `mountingArcs` [Front, Left/Right] per MegaMek
 * `Mek.getWeaponArc`; vehicle sponsons/turrets do the same) union their
 * arcs instead of being read as singular-only. Semantics for legacy
 * shapes are unchanged: a weapon with NO arc metadata is treated as
 * OMNIDIRECTIONAL (the filter does not exclude it), and singular
 * `mountingArc` weapons cover exactly that one arc.
 */
export function weaponCanCoverArc(
  weapon: IWeapon,
  targetArc: FiringArc,
): boolean {
  return weaponMountCoversTargetArc(weapon, targetArc);
}

/**
 * Pure per-mount shot-planning legality gate used by `AttackAI.selectWeapons`.
 *
 * Delegates every check to its single shared gameplay owner without inventing
 * arcs or facts for absent metadata:
 * - Per-mount torso vs leg arc, prone twist lock, vehicle/non-Mech facing,
 *   same-hex rejection: `weaponMountFiringArc.ts` + `vehicleFiringArc.ts`
 * - Hull-down Mech leg and Vehicle front restrictions: `hullDownRestrictions.ts`
 * - Underwater / torpedo restrictions (when `options.grid` is provided):
 *   `underwaterAttacks.ts`
 */
export function createWeaponPlanningLegalityCheck(
  attacker: IAIUnitState,
  target: IAIUnitState,
  options?: IAttackPlanningOptions,
  geometry = weaponAttackGeometry(attacker, target),
): (weapon: IWeapon) => boolean {
  const attackerArcContext = attackerArcContextFromAIUnit(attacker);
  const attackerIsVehicle = isRepresentedVehicleAttacker({
    unitType: attacker.unitType,
    combatStateKind: attacker.combatStateKind,
  });
  const grid = options?.grid;
  const sight = attacker.sightByTarget?.get(target.unitId);
  const sensors = attacker.estimatedShotContext?.attackerState ?? attacker;
  const restricted = hasDestroyedProtoSensors(sensors);
  const { distance, targetFootprint } = geometry;

  return (weapon: IWeapon): boolean => {
    if (target.nativeDamageUnavailable) return false;
    if (
      restricted &&
      protoSensorRangeBlocked(
        sensors,
        getWeaponRangeBracket(distance, weaponRangeProfile(weapon)),
        sight?.direct.hasLOS !== false &&
          attacker.c3BracketsByTarget?.get(target.unitId)?.has(weapon.id) ===
            true,
      )
    )
      return false;
    if (sight && !sight.direct.hasLOS && !sight.indirect.has(weapon.id))
      return false;
    if (
      !weaponMountCanFireAtHex(
        attackerArcContext,
        effectiveAIMountArcProfile(weapon),
        target.position,
        distance,
        targetFootprint,
      )
    ) {
      return false;
    }

    if (
      hullDownLegWeaponBlockedReason(attacker.hullDown, weapon) !== undefined
    ) {
      return false;
    }

    const vehicleMountLocation =
      weapon.vehicleMountLocation ??
      (attackerIsVehicle ? weapon.location : undefined);
    if (
      hullDownVehicleFrontWeaponBlockedReason(
        attacker.hullDown,
        attackerIsVehicle,
        {
          vehicleMountLocation,
          mode: sight?.indirect.has(weapon.id) ? 'Indirect' : undefined,
        },
      ) !== undefined
    ) {
      return false;
    }

    if (
      grid !== undefined &&
      !weaponPassesRepresentedWaterAttackRules({
        grid,
        attackerPosition: attacker.position,
        targetPosition: target.position,
        weapon,
      })
    ) {
      return false;
    }

    return true;
  };
}

/**
 * Per `improve-bot-basic-combat-competence` task 4: sort weapons by
 * damage-per-heat descending, with Short > Medium > Long range
 * bracket preference within equal-efficiency buckets. Uses
 * `damage / max(heat, 1)` so zero-heat energy weapons do not divide
 * by zero and instead get their `damage` directly as efficiency.
 *
 * Pure function — returns a new sorted array.
 */
export function orderWeaponsByEfficiency(
  weapons: readonly IWeapon[],
  distance: number,
): readonly IWeapon[] {
  const rank = (weapon: IWeapon) => {
    const efficiency = weapon.damage / Math.max(1, weapon.heat);
    return {
      weapon,
      efficiency,
      bracketRank: bracketRankFor(weapon, distance),
    };
  };
  const ranked = weapons.map(rank);
  ranked.sort((a, b) => {
    if (b.efficiency !== a.efficiency) return b.efficiency - a.efficiency;
    // Lower bracketRank = preferred (Short=0, Medium=1, Long=2).
    return a.bracketRank - b.bracketRank;
  });
  return ranked.map((r) => r.weapon);
}

export function bracketRankFor(weapon: IWeapon, distance: number): number {
  if (distance <= weapon.shortRange) return 0;
  if (distance <= weapon.mediumRange) return 1;
  if (distance <= weapon.longRange) return 2;
  return 3;
}

/**
 * Single-owner check for whether a weapon is live, within range, and
 * ammo-ready for AI target estimation and weapon planning.
 */
export function isAIWeaponReachableWithAmmo(
  attacker: IAIUnitState,
  weapon: IWeapon,
  distance: number,
): boolean {
  if (weapon.destroyed) return false;
  const { extremeRange, longRange } = weaponAsFiredAt(
    attacker,
    weapon,
    distance,
  );
  if (distance > (extremeRange ?? longRange)) return false;
  if (distance === 0 && !canFireInSameHex(attacker, weapon)) return false;
  const remaining = attacker.ammo[weapon.id];
  if (isSelfSuppliedArm(attacker, weapon))
    return remaining === undefined || remaining > 0;
  return hasAmmoForAI(weapon, remaining);
}

/** The weapons that reach that far, each with the ammunition it would fire. */
export function weaponsInReach(
  attacker: IAIUnitState,
  distance: number,
): readonly IWeapon[] {
  return attacker.weapons
    .filter((weapon) => isAIWeaponReachableWithAmmo(attacker, weapon, distance))
    .map((weapon) => weaponAsFiredAt(attacker, weapon, distance));
}

/**
 * Single-owner Pass 1 weapon filter: destroyed, range, ammo readiness, and
 * per-mount planning legality (arc/facing/torso twist, hull-down blocks,
 * same-hex, and represented underwater rules when `options.grid` is given).
 */
export function filterPlannableWeapons(
  attacker: IAIUnitState,
  target: IAIUnitState,
  options?: IAttackPlanningOptions,
  geometry = weaponAttackGeometry(attacker, target),
): readonly IWeapon[] {
  const { distance } = geometry;
  const canPlanWeapon = createWeaponPlanningLegalityCheck(
    attacker,
    target,
    options,
    geometry,
  );
  return weaponsInReach(attacker, distance).filter(canPlanWeapon);
}

/**
 * Single-owner planned weapon set (Pass 1 legality + Pass 2 min-range
 * preference) shared by `AttackAI.selectWeapons`, target-selection planning
 * legality, and coordinated fire verification.
 */
export function selectPlannableWeapons(
  attacker: IAIUnitState,
  target: IAIUnitState,
  options?: IAttackPlanningOptions,
): readonly IWeapon[] {
  const geometry = weaponAttackGeometry(attacker, target);
  const { distance } = geometry;
  const viable = filterPlannableWeapons(attacker, target, options, geometry);
  // An MML takes long-range missiles only where they beat its short-range ones.
  const aboveMinRange = viable.filter(
    (w) =>
      w.minRange === 0 ||
      distance > w.minRange ||
      w.firingModes?.kind === 'ammo-mode',
  );
  return aboveMinRange.length > 0 ? aboveMinRange : viable;
}

/**
 * Per task 5: apply the heat budget to a sorted weapon list.
 *
 * Heat projection, which must match how the resolver counts heat:
 *
 *   projected = currentHeat + movementHeat + sum(firedWeaponHeat)
 *
 * Dissipation is not subtracted here: the caller adds it to the budget
 * (`heatBudgetBeforeSinks`).
 *
 * While projected > threshold, drop the LOWEST damage-per-heat
 * weapon that makes heat (preserves ordering invariant from
 * `orderWeaponsByEfficiency`) and recompute. A weapon without heat stays,
 * since dropping it lowers nothing. Returns the trimmed list.
 */
export function applyHeatBudget(
  weapons: readonly IWeapon[],
  currentHeat: number,
  movementHeat: number,
  safeHeatThreshold: number,
): readonly IWeapon[] {
  const result = [...weapons];
  const projected = () =>
    currentHeat + movementHeat + result.reduce((s, w) => s + w.heat, 0);

  const efficiency = (w: IWeapon) => w.damage / Math.max(1, w.heat);

  while (projected() > safeHeatThreshold && result.some((w) => w.heat > 0)) {
    // Find the weapon with lowest efficiency in the result list.
    // This drops from the TAIL of the sorted list — preserving the
    // descending-efficiency invariant from `orderWeaponsByEfficiency`
    // (task 5.3: removal comes from the tail of the sorted list).
    let worstIdx = 0;
    let worst: IWeapon | undefined;
    for (const [i, weapon] of result.entries()) {
      if (weapon.heat <= 0) continue;
      if (!worst || efficiency(weapon) < efficiency(worst)) {
        worstIdx = i;
        worst = weapon;
      }
    }
    result.splice(worstIdx, 1);
  }
  return result;
}
