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

import type {} from '@/types/construction/UnitLocation';
import type {
  FiringArc,
  IAmmoSlotState,
  IGameEvent,
  IUnitGameState,
} from '@/types/gameplay';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import {
  findAvailableAmmoBin,
  isEnergyWeapon,
  normalizeAmmoWeaponType,
} from './ammoTracking';
import {
  countPriorAMSUsesThisTurn,
  hasAMSRemainingShotBudget,
} from './amsEligibilityUsage';
import {
  canonicalWeaponMountLocation,
  getLiveWeaponLegality,
  type ILiveWeaponCandidate,
  type ILiveWeaponLegalityOptions,
  type LiveWeaponLegalityResult,
  type LiveWeaponLegalityUnitState,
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

export type ReactiveAMSDefenderIneligibleReason =
  | 'destroyed'
  | 'ejected'
  | 'retreated'
  | 'shutdown';

export interface IReactiveAMSDefenderEligibility {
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

/**
 * Live mount legality for reactive AMS, delegating directly to the single
 * shared owner `getLiveWeaponLegality` (`attackLegality.ts`), which enforces
 * static destroyed state, exact/counted legacy destroyed lists, critical-slot
 * manifest `destroyed`/`missing` status, canonicalized destroyed locations,
 * and jammed mounts.
 */
export function checkReactiveAMSMountLegality(
  mount: ILiveWeaponCandidate,
  defender?: LiveWeaponLegalityUnitState,
  options?: ILiveWeaponLegalityOptions,
): LiveWeaponLegalityResult {
  return getLiveWeaponLegality(mount, defender, options);
}

function collectDestroyedAmmoBinIds(
  manifest: CriticalSlotManifest | undefined,
  destroyedLocations?: ReadonlySet<string>,
): ReadonlySet<string> {
  const destroyedBins = new Set<string>();
  if (!manifest) return destroyedBins;
  for (const [location, slots] of Object.entries(manifest)) {
    const canonicalLoc = canonicalWeaponMountLocation(location);
    const locationDestroyed =
      canonicalLoc !== undefined &&
      destroyedLocations?.has(canonicalLoc) === true;
    for (const slot of slots) {
      if (
        typeof slot.ammoBinId === 'string' &&
        slot.ammoBinId.length > 0 &&
        (slot.destroyed === true || slot.missing === true || locationDestroyed)
      ) {
        destroyedBins.add(slot.ammoBinId);
      }
    }
  }
  return destroyedBins;
}

/**
 * Filter `ammoState` to physically usable bins (`Mounted.java:986-991`,
 * `Entity.java:13871-13943`), excluding destroyed locations, destroyed crit
 * slots, and `destroyedEquipment` bin ids.
 */
export function usableAMSAmmoState(
  ammoState: Record<string, IAmmoSlotState> | undefined,
  defender?: Pick<
    LiveWeaponLegalityUnitState,
    'destroyedLocations' | 'destroyedEquipment'
  > &
    Partial<Pick<IUnitGameState, 'criticalSlotManifest'>>,
): Record<string, IAmmoSlotState> | undefined {
  if (!ammoState) return undefined;
  if (!defender) return ammoState;

  const destroyedLocations = new Set(
    (defender.destroyedLocations ?? [])
      .map(canonicalWeaponMountLocation)
      .filter((loc): loc is string => loc !== undefined),
  );
  const destroyedEquipment = new Set(defender.destroyedEquipment ?? []);
  const destroyedManifestBins = collectDestroyedAmmoBinIds(
    defender.criticalSlotManifest,
    destroyedLocations,
  );

  if (
    destroyedLocations.size === 0 &&
    destroyedEquipment.size === 0 &&
    destroyedManifestBins.size === 0
  ) {
    return ammoState;
  }

  const usable: Record<string, IAmmoSlotState> = {};
  for (const [binKey, bin] of Object.entries(ammoState)) {
    const canonicalLoc = canonicalWeaponMountLocation(bin.location);
    if (canonicalLoc !== undefined && destroyedLocations.has(canonicalLoc)) {
      continue;
    }
    if (
      destroyedEquipment.has(bin.binId) ||
      destroyedManifestBins.has(bin.binId)
    ) {
      continue;
    }
    usable[binKey] = bin;
  }

  return usable;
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

  const usableAmmo = usableAMSAmmoState(
    targetAmmoState ?? targetState?.ammoState,
    targetState,
  );
  const legalityOptions = { roster: roster?.length ? roster : mounts };

  return mounts.filter((mount) => {
    const weaponId = mount.weaponId ?? mount.id ?? '';
    const weaponName = mount.weaponName ?? mount.name ?? '';
    if (!isAMSMount(weaponId, weaponName)) {
      return false;
    }
    if (
      !checkReactiveAMSMountLegality(mount, targetState, legalityOptions).legal
    ) {
      return false;
    }
    const priorUsesThisTurn = countPriorAMSUsesThisTurn({
      weaponId,
      weaponsFiredThisTurn: targetState?.weaponsFiredThisTurn,
      unavailableWeaponIds: unavailableAMSWeaponIds,
      events,
      turn,
      defenderId: targetState?.id,
    });
    if (
      !hasAMSRemainingShotBudget({
        mount,
        optionalRules,
        priorUsesThisTurn,
      })
    ) {
      return false;
    }
    if (
      incomingAttackArc !== undefined &&
      !weaponMountCoversTargetArc(mount, incomingAttackArc)
    ) {
      return false;
    }

    return hasAMSAmmoAvailable(
      weaponId,
      weaponName,
      usableAmmo,
      mount.ammoWeaponType,
    );
  });
}
