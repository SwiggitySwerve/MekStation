/**
 * SimulationRunner per-mount ranged attack legality (A1, A6e, A8a).
 *
 * Delegates every rule to its shared single owner without inventing arcs or
 * stats for absent metadata:
 * - Live mount operability & duplicate/reused IDs: `attackLegality.ts`
 * - Per-mount torso vs leg firing arc: `weaponMountFiringArc.ts`
 * - Vehicle turret-lock and chassis mount arcs: `vehicleFiringArc.ts`
 * - Hull-down leg and vehicle front restrictions: `hullDownRestrictions.ts`
 * - Underwater / torpedo restrictions: `underwaterAttacks.ts`
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `ComputeToHitIsImpossible.java:607-609,694-708,1975-1992`
 * - `ComputeArc.java:75,162-164,182-186`, `TurretFacing.java:62-64`
 * - `Mek.java:2499-2504,2657-2667,2695-2700`, `Tank.java:1306-1308`
 * - `Mounted.java:763-771,1438-1453`
 */

import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  type IAttackInvalidPayload,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IUnitGameState,
  type WeaponFireMode,
} from '@/types/gameplay';
import { flightAttackBlockedReason } from '@/utils/gameplay/aerospace/flightAttack';
import { groundToAirIndirectWeaponBlockedReason } from '@/utils/gameplay/aerospace/groundToAir';
import { spheroidGunBlockedReason } from '@/utils/gameplay/aerospace/spheroidGuns';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { amsAsWeaponBlockedReason } from '@/utils/gameplay/amsEligibility';
import { artilleryAsGunBlockedReason } from '@/utils/gameplay/artillery/artilleryWeapons';
import {
  canWeaponFireIndirectly,
  findAlreadyDeclaredWeaponIdsForTurn,
  declaredWeaponIdsForTurn,
  getLiveWeaponLegality,
} from '@/utils/gameplay/attackLegality';
import { firingArcProjectionLabel } from '@/utils/gameplay/firingArcs';
import {
  hullDownLegWeaponBlockedReason,
  hullDownVehicleFrontWeaponBlockedReason,
  isRepresentedVehicleAttacker,
} from '@/utils/gameplay/hullDownRestrictions';
import {
  calculateOccupiedLOS,
  resolveOccupiedLineOfSightContext,
} from '@/utils/gameplay/lineOfSight.occupied';
import { loadedWeapon } from '@/utils/gameplay/mmlRounds';
import { nativeDamageTargetBlockedReason } from '@/utils/gameplay/nativeDamageTarget';
import {
  getWeaponRangeBracket,
  weaponRangeProfile,
} from '@/utils/gameplay/range';
import {
  isTorpedoWeapon,
  representedWaterAttackInvalidStateForWeapon,
  type IRepresentedWaterAttackInvalidState,
} from '@/utils/gameplay/underwaterAttacks';
import { volleyFireBlockedReason } from '@/utils/gameplay/volleyFire';
import { requestedWeaponFireMode } from '@/utils/gameplay/weaponAttackBuilder';
import {
  weaponAttackGeometry,
  zeroRangeAttackDetails,
} from '@/utils/gameplay/weaponAttackDistance';
import { createSensorRangeCheck } from '@/utils/gameplay/weaponAttackRange';
import { effectiveWeaponMountArcProfile } from '@/utils/gameplay/weaponMountArcProfile';
import {
  attackerArcContextFromUnitState,
  evaluateWeaponMountArc,
} from '@/utils/gameplay/weaponMountFiringArc';

import type { IAttackEvent } from '../../ai/AIPlayerEvents';
import type { IWeapon } from '../../ai/types';

import { createMinimalWeapon } from '../SimulationRunnerSupport';
import {
  isUnavailableWeaponAttackTarget,
  weaponAttackRangeInvalidReason,
} from './weaponAttackContext';
import { evaluateRunnerShotSight } from './weaponAttackLineOfSight';

type RunnerMountPreShotLegalityResult =
  | {
      readonly legal: true;
      readonly deferredWaterInvalid?: IRepresentedWaterAttackInvalidState;
    }
  | {
      readonly legal: false;
      readonly reason: IAttackInvalidPayload['reason'];
      readonly details?: string;
    };

export function isRunnerVehicleAttacker(unit: IUnitGameState): boolean {
  return isRepresentedVehicleAttacker({
    unitType: unit.unitType,
    combatStateKind: unit.combatState?.kind,
  });
}

export function resolveRunnerWeaponRoster(
  hydratedWeapons: readonly IWeapon[] | undefined,
  weaponLookup?: ReadonlyMap<string, IWeapon>,
): readonly IWeapon[] | undefined {
  if (hydratedWeapons && hydratedWeapons.length > 0) {
    return hydratedWeapons;
  }
  if (weaponLookup && weaponLookup.size > 0) {
    return Array.from(weaponLookup.values());
  }
  return undefined;
}

export function evaluateRunnerMountPreShotLegality(options: {
  readonly currentState: IGameState;
  readonly manifestsByUnit?: ReadonlyMap<string, CriticalSlotManifest>;
  readonly events: readonly IGameEvent[];
  readonly unitId: string;
  readonly weaponId: string;
  readonly attackerNow: IUnitGameState;
  readonly targetNow: IUnitGameState;
  readonly baseWeapon: IWeapon;
  readonly weaponRoster?: readonly IWeapon[];
  readonly fireMode?: WeaponFireMode;
  readonly seenDeclaredWeaponIds?: ReadonlySet<string>;
  readonly grid?: IHexGrid;
  readonly optionalRules?: readonly string[];
}): RunnerMountPreShotLegalityResult {
  const {
    attackerNow,
    baseWeapon,
    currentState,
    events,
    grid,
    optionalRules,
    seenDeclaredWeaponIds,
    fireMode,
    targetNow,
    unitId,
    weaponId,
    weaponRoster,
  } = options;

  const unavailable =
    nativeDamageTargetBlockedReason(targetNow) ??
    flightAttackBlockedReason(attackerNow, targetNow);
  if (unavailable)
    return { legal: false, reason: 'InvalidTarget', details: unavailable };
  if (seenDeclaredWeaponIds?.has(weaponId)) {
    return {
      legal: false,
      reason: 'InvalidTarget',
      details: `Duplicate weapon instance '${weaponId}' cannot be declared more than once in an attack`,
    };
  }

  const alreadyDeclaredInEvents =
    findAlreadyDeclaredWeaponIdsForTurn({ events, currentState }, unitId, [
      weaponId,
    ]).length > 0;
  const alreadyFiredOnState =
    attackerNow.weaponsFiredThisTurn?.includes(weaponId) === true;
  if (alreadyDeclaredInEvents || alreadyFiredOnState) {
    return {
      legal: false,
      reason: 'InvalidTarget',
      details: `Weapon '${weaponId}' has already been declared this turn`,
    };
  }

  const amsReason =
    amsAsWeaponBlockedReason(baseWeapon.id, baseWeapon.name) ??
    artilleryAsGunBlockedReason(baseWeapon.id, baseWeapon.name);
  if (amsReason)
    return { legal: false, reason: 'InvalidTarget', details: amsReason };

  const liveWeaponLegality = getLiveWeaponLegality(
    baseWeapon,
    attackerNow,
    weaponRoster && weaponRoster.length > 0
      ? { roster: weaponRoster }
      : undefined,
  );
  if (!liveWeaponLegality.legal) {
    return {
      legal: false,
      reason: liveWeaponLegality.reason,
      details: liveWeaponLegality.details,
    };
  }

  const heightBlock = spheroidGunBlockedReason(attackerNow, targetNow, {
    location: baseWeapon.location,
    mode: fireMode,
  });
  if (heightBlock)
    return { legal: false, reason: 'InvalidTarget', details: heightBlock };

  const proneBlock = volleyFireBlockedReason(attackerNow, baseWeapon, {
    optionalRules,
    declaredWeaponIds: [
      ...declaredWeaponIdsForTurn({ events, currentState }, unitId),
      ...(attackerNow.weaponsFiredThisTurn ?? []),
      ...(seenDeclaredWeaponIds ?? []),
    ],
    roster: weaponRoster,
  });
  if (proneBlock)
    return { legal: false, reason: 'InvalidTarget', details: proneBlock };

  const { distance, targetFootprint } = weaponAttackGeometry(
    attackerNow,
    targetNow,
  );
  const profile = weaponRangeProfile(baseWeapon);
  const rangeBracket = getWeaponRangeBracket(distance, profile);
  const rangeInvalidReason = weaponAttackRangeInvalidReason(
    distance,
    rangeBracket,
    attackerNow,
    baseWeapon,
  );
  if (rangeInvalidReason !== null) {
    return {
      legal: false,
      reason: rangeInvalidReason,
      ...(rangeInvalidReason === 'SameHex' && {
        details: zeroRangeAttackDetails(
          attackerNow.position,
          targetNow.position,
        ),
      }),
    };
  }

  const sensorBlock = createSensorRangeCheck({
    attacker: attackerNow,
    combatState: currentState,
    manifestsByUnit: options.manifestsByUnit,
    grid,
    optionalRules,
    targetPosition: targetNow.position,
    targetId: targetNow.id,
  })?.(
    profile,
    distance,
    fireMode === 'Indirect' &&
      canWeaponFireIndirectly(weaponId, 'Indirect', baseWeapon.name),
  );
  if (sensorBlock)
    return { legal: false, reason: 'OutOfRange', details: sensorBlock };

  const attackerArcContext = attackerArcContextFromUnitState(
    unitId,
    attackerNow,
  );
  const mountProfile = effectiveWeaponMountArcProfile(attackerNow, baseWeapon);
  const arcEval = evaluateWeaponMountArc(
    attackerArcContext,
    mountProfile,
    targetNow.position,
    distance,
    targetFootprint,
  );
  if (!arcEval.inArc) {
    return {
      legal: false,
      reason: 'OutOfArc',
      details:
        arcEval.targetArc !== null
          ? `Weapon '${weaponId}' cannot fire into the ${firingArcProjectionLabel(arcEval.targetArc)} arc`
          : `Weapon '${weaponId}' is out of firing arc`,
    };
  }

  const airborneRestriction = groundToAirIndirectWeaponBlockedReason(
    attackerNow,
    targetNow,
    { weaponId, weaponName: baseWeapon.name, mode: fireMode },
  );
  if (airborneRestriction) {
    return {
      legal: false,
      reason: 'InvalidTarget',
      details: airborneRestriction,
    };
  }

  let cachedDirectLos: boolean | undefined;
  const checkDirectLos = (): boolean => {
    if (cachedDirectLos === undefined) {
      cachedDirectLos = grid
        ? calculateOccupiedLOS(
            resolveOccupiedLineOfSightContext({
              grid,
              units: currentState.units,
              optionalRules,
            }),
            attackerNow.position,
            targetNow.position,
            attackerNow.id,
            targetNow.id,
            currentState.units,
          ).hasLOS
        : true;
    }
    return cachedDirectLos;
  };

  const effectiveLocation =
    baseWeapon.location ?? attackerNow.weaponLocationById?.[baseWeapon.id];
  const legHullDownBlocked = hullDownLegWeaponBlockedReason(
    attackerNow.hullDown,
    { location: effectiveLocation },
  );
  if (legHullDownBlocked !== undefined) {
    return {
      legal: false,
      reason: 'InvalidTarget',
      details: legHullDownBlocked,
    };
  }

  const attackerIsVehicle = isRunnerVehicleAttacker(attackerNow);
  const effectiveVehicleMountLocation =
    baseWeapon.vehicleMountLocation ??
    (attackerIsVehicle ? effectiveLocation : undefined);
  const explicitIndirectMode =
    fireMode === 'Indirect' &&
    canWeaponFireIndirectly(weaponId, 'Indirect', baseWeapon.name);
  const implicitBlockedLosIndirect =
    attackerNow.hullDown === true &&
    grid !== undefined &&
    canWeaponFireIndirectly(weaponId, fireMode, baseWeapon.name) &&
    !checkDirectLos();
  const frontHullDownBlocked = hullDownVehicleFrontWeaponBlockedReason(
    attackerNow.hullDown,
    attackerIsVehicle,
    {
      mode:
        explicitIndirectMode || implicitBlockedLosIndirect
          ? 'Indirect'
          : 'Direct',
      vehicleMountLocation: effectiveVehicleMountLocation,
    },
  );
  if (frontHullDownBlocked !== undefined) {
    return {
      legal: false,
      reason: 'InvalidTarget',
      details: frontHullDownBlocked,
    };
  }

  if (grid !== undefined) {
    const waterInvalid = representedWaterAttackInvalidStateForWeapon({
      grid,
      attackerPosition: attackerNow.position,
      targetPosition: targetNow.position,
      attacker: attackerNow,
      target: targetNow,
      weapon: baseWeapon,
    });
    if (waterInvalid !== undefined) {
      if (isTorpedoWeapon(baseWeapon) || checkDirectLos()) {
        return {
          legal: false,
          reason: waterInvalid.reason,
          details: waterInvalid.details,
        };
      }
      return {
        legal: true,
        deferredWaterInvalid: waterInvalid,
      };
    }
  }

  return { legal: true };
}

export function legalDeclaredTargetIdsForPrimarySelection(options: {
  readonly currentState: IGameState;
  readonly manifestsByUnit?: ReadonlyMap<string, CriticalSlotManifest>;
  readonly events: readonly IGameEvent[];
  readonly unitId: string;
  readonly attackEvent: IAttackEvent;
  readonly hydratedWeapons?: readonly IWeapon[];
  readonly weaponLookup: ReadonlyMap<string, IWeapon>;
  readonly grid?: IHexGrid;
  readonly optionalRules?: readonly string[];
}): readonly string[] {
  const {
    attackEvent,
    currentState,
    events,
    grid,
    hydratedWeapons,
    optionalRules,
    unitId,
    weaponLookup,
  } = options;
  const attacker = currentState.units[unitId];
  if (!attacker || attacker.isEvading || attacker.sprintedThisTurn === true) {
    return [];
  }

  const weaponRoster = resolveRunnerWeaponRoster(hydratedWeapons, weaponLookup);
  const eligibleTargetIds: string[] = [];
  const seenDeclaredWeaponIds = new Set<string>();
  for (const weaponId of attackEvent.payload.weapons) {
    const initialTargetId =
      attackEvent.payload.weaponTargets?.[weaponId] ??
      attackEvent.payload.targetId;
    const initialTarget = currentState.units[initialTargetId];
    if (
      !initialTarget ||
      isUnavailableWeaponAttackTarget(initialTarget) ||
      initialTarget.side === attacker.side
    ) {
      seenDeclaredWeaponIds.add(weaponId);
      continue;
    }

    const hydratedWeapon = weaponLookup.get(weaponId);
    if (!hydratedWeapon && hydratedWeapons) {
      seenDeclaredWeaponIds.add(weaponId);
      continue;
    }

    const fireMode = requestedWeaponFireMode(weaponId, attackEvent.payload);
    const baseWeapon = loadedWeapon(
      hydratedWeapon ?? createMinimalWeapon(weaponId),
      fireMode,
      usableAmmo(attacker),
    );
    const preShot = evaluateRunnerMountPreShotLegality({
      currentState,
      manifestsByUnit: options.manifestsByUnit,
      events,
      unitId,
      weaponId,
      attackerNow: attacker,
      targetNow: initialTarget,
      baseWeapon,
      weaponRoster,
      fireMode,
      seenDeclaredWeaponIds,
      grid,
      optionalRules,
    });
    seenDeclaredWeaponIds.add(weaponId);
    if (!preShot.legal || preShot.deferredWaterInvalid !== undefined) continue;
    const sight = evaluateRunnerShotSight({
      currentState,
      events,
      grid,
      unitId,
      weaponId,
      weaponName: baseWeapon.name,
      location: baseWeapon.location ?? attacker.weaponLocationById?.[weaponId],
      fireMode,
      targetId: initialTargetId,
      attackerPosition: attacker.position,
      targetPosition: initialTarget.position,
      optionalRules,
    });
    if (sight.permitted) {
      eligibleTargetIds.push(initialTargetId);
    }
  }
  return eligibleTargetIds;
}
