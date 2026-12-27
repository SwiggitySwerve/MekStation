/**
 * Shared pure reactive AMS eligibility & selection rules owner (CJ-5).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `MissileWeaponHandler.java:511-543,586-616`
 * - `MRMSaturationHandler.java:185-193,238-255`
 * - `Entity.java:8408-8446,8470-8540,13871-13943`
 * - `TWGameManager.java:10732-10739,10901-10904`
 * - `Mounted.java:759-771,986-991`
 * - `Game.java:1453-1456,1620-1641`
 */

import type {
  FiringArc,
  IAmmoSlotState,
  IGameEvent,
  IUnitGameState,
} from '@/types/gameplay';

import {
  findAvailableAmmoBin,
  isEnergyWeapon,
  normalizeAmmoWeaponType,
} from './ammoTracking';
import { usableBins } from './ammoTracking/usableBins';
import {
  countPriorAMSUsesThisTurn,
  hasAMSRemainingShotBudget,
} from './amsEligibilityUsage';
import {
  getLiveWeaponLegality,
  type ILiveWeaponCandidate,
} from './attackLegality';
import { isAMS } from './specialWeaponMechanics/defensiveSystems';
import { getUnitLifecycle } from './unitOperability';
import {
  weaponMountCoversTargetArc,
  type IWeaponMountArcProfile,
} from './weaponMountArcs';
import { weaponTypeFromMountId, weaponTypeText } from './weaponTypeText';

export {
  countPriorAMSUsesThisTurn,
  hasAMSRemainingShotBudget,
  hasAlreadyInterceptedIncomingAttack,
} from './amsEligibilityUsage';

type ReactiveAMSDefenderIneligibleReason =
  | 'destroyed'
  | 'ejected'
  | 'retreated'
  | 'shutdown';

interface IReactiveAMSDefenderEligibility {
  readonly eligible: boolean;
  readonly reason?: ReactiveAMSDefenderIneligibleReason;
  readonly details?: string;
}

export interface IReactiveAMSMountCandidate
  extends ILiveWeaponCandidate, IWeaponMountArcProfile {
  readonly amsMultiUse?: boolean;
  readonly ammoWeaponType?: string;
  readonly heat?: number;
  readonly vehicleMountLocation?: string | null;
}

export function isAMSMount(weaponId: string, weaponName: string): boolean {
  return isAMS(weaponTypeText(weaponId, weaponName));
}

/**
 * Why an anti-missile system may not be declared as a weapon. It stays in its
 * On mode, which is not valid to fire (Entity.java:5363); "Use as Weapon" needs
 * the manual-AMS option, off by default (GameOptions.java:197).
 */
export function amsAsWeaponBlockedReason(
  weaponId: string,
  weaponName: string,
): string | undefined {
  return isAMSMount(weaponId, weaponName)
    ? `${weaponName} fires by itself at incoming missiles`
    : undefined;
}

/**
 * Reactive defender operability for automated AMS (`unitOperability.ts`):
 * requires `onField` (`Game.java:1453-1456,1620-1641`) and `!shutdown`
 * (`MissileWeaponHandler.java:540-541`, `TWGameManager.java:10902-10904`),
 * intentionally preserving MegaMek's unconscious-pilot exception.
 */
export function checkReactiveAMSDefenderEligibility(
  defender: IUnitGameState,
): IReactiveAMSDefenderEligibility {
  const lifecycle = getUnitLifecycle(defender);

  if (lifecycle.standing.kind !== 'onField') {
    const [reason, phrase]: readonly [
      ReactiveAMSDefenderIneligibleReason,
      string,
    ] =
      lifecycle.standing.kind === 'exited'
        ? lifecycle.standing.reason === 'ejected'
          ? ['ejected', 'has ejected']
          : ['retreated', 'has retreated']
        : ['destroyed', 'is destroyed'];
    return {
      eligible: false,
      reason,
      details: `Defender '${defender.id}' ${phrase} and cannot fire AMS`,
    };
  }

  if (lifecycle.shutdown) {
    return {
      eligible: false,
      reason: 'shutdown',
      details: `Defender '${defender.id}' is shut down and cannot fire AMS`,
    };
  }

  return { eligible: true };
}

export function resolveAMSAmmoWeaponType(
  weaponId: string,
  weaponName: string,
  targetAmmoState: Record<string, IAmmoSlotState> | undefined,
): string {
  const mountType = normalizeAmmoWeaponType(weaponTypeFromMountId(weaponId));
  if (
    targetAmmoState &&
    findAvailableAmmoBin(targetAmmoState, mountType) !== null
  ) {
    return mountType;
  }

  return normalizeAmmoWeaponType(weaponName);
}

export function hasAMSAmmoAvailable(
  weaponId: string,
  weaponName: string,
  targetAmmoState: Record<string, IAmmoSlotState> | undefined,
  explicitAmmoWeaponType?: string,
): boolean {
  if (isEnergyWeapon(weaponName)) {
    return true;
  }

  if (!targetAmmoState || Object.keys(targetAmmoState).length === 0) {
    return false;
  }

  const ammoWeaponType =
    explicitAmmoWeaponType ??
    resolveAMSAmmoWeaponType(weaponId, weaponName, targetAmmoState);
  return findAvailableAmmoBin(targetAmmoState, ammoWeaponType) !== null;
}

interface IReactiveAMSMountReadiness {
  readonly targetState?: IUnitGameState;
  readonly legalityOptions: {
    readonly roster?: readonly ILiveWeaponCandidate[];
  };
  readonly usableAmmo: Record<string, IAmmoSlotState> | undefined;
  readonly incomingAttackArc?: FiringArc;
  readonly unavailableAMSWeaponIds?: readonly string[];
  readonly optionalRules?: readonly string[];
  readonly events?: readonly IGameEvent[];
  readonly turn?: number;
}

/**
 * Whether one mount can engage: an anti-missile system that may still fire,
 * with a shot left this turn, ammunition, and the arc when one is given. The
 * defender's own state is the caller's to check.
 */
export function isReactiveAMSMountReady(
  mount: IReactiveAMSMountCandidate,
  input: IReactiveAMSMountReadiness,
): boolean {
  const weaponId = mount.weaponId ?? mount.id ?? '';
  const weaponName = mount.weaponName ?? mount.name ?? '';
  const { targetState, events, turn } = input;
  if (!isAMSMount(weaponId, weaponName)) {
    return false;
  }
  if (!getLiveWeaponLegality(mount, targetState, input.legalityOptions).legal) {
    return false;
  }
  const priorUsesThisTurn = countPriorAMSUsesThisTurn({
    weaponId,
    weaponsFiredThisTurn: targetState?.weaponsFiredThisTurn,
    unavailableWeaponIds: input.unavailableAMSWeaponIds,
    events,
    turn,
    defenderId: targetState?.id,
  });
  if (
    !hasAMSRemainingShotBudget({
      mount,
      optionalRules: input.optionalRules,
      priorUsesThisTurn,
    })
  ) {
    return false;
  }
  if (
    input.incomingAttackArc !== undefined &&
    !weaponMountCoversTargetArc(mount, input.incomingAttackArc)
  ) {
    return false;
  }

  return hasAMSAmmoAvailable(
    weaponId,
    weaponName,
    input.usableAmmo,
    mount.ammoWeaponType,
  );
}

/**
 * Pure reactive AMS selection filter shared by simulation interception and any
 * future UI/AI selector. Callers with an explicit selection id must NOT fall
 * back when that id is absent from the returned eligible list.
 */
export function getEligibleReactiveAMSMounts<
  TMount extends IReactiveAMSMountCandidate,
>(input: {
  readonly mounts: readonly TMount[] | undefined;
  readonly roster?: readonly ILiveWeaponCandidate[];
  readonly targetState?: IUnitGameState;
  readonly targetAmmoState?: Record<string, IAmmoSlotState>;
  readonly incomingAttackArc?: FiringArc;
  readonly unavailableAMSWeaponIds?: readonly string[];
  readonly optionalRules?: readonly string[];
  readonly events?: readonly IGameEvent[];
  readonly turn?: number;
}): readonly TMount[] {
  const {
    events,
    incomingAttackArc,
    mounts,
    optionalRules,
    roster,
    targetAmmoState,
    targetState,
    turn,
    unavailableAMSWeaponIds,
  } = input;
  if (!mounts || mounts.length === 0) return [];

  if (
    targetState !== undefined &&
    !checkReactiveAMSDefenderEligibility(targetState).eligible
  ) {
    return [];
  }

  const readiness: IReactiveAMSMountReadiness = {
    targetState,
    legalityOptions: { roster: roster?.length ? roster : mounts },
    usableAmmo: usableBins(
      targetAmmoState ?? targetState?.ammoState,
      targetState,
    ),
    incomingAttackArc,
    unavailableAMSWeaponIds,
    optionalRules,
    events,
    turn,
  };

  return mounts.filter((mount) => isReactiveAMSMountReady(mount, readiness));
}
