/**
 * Weapon Utilities
 * Fireable weapons filtering and energy weapon detection.
 */

import type { IUnitGameState, IWeaponAttack } from '@/types/gameplay';
import type { IAmmoSlotState } from '@/types/gameplay/GameSessionInterfaces';

import { isSelfSuppliedArm } from '../infantry/ranged';
import { isTAG } from '../specialWeaponMechanics/defensiveSystems';
import { isMissileWeapon } from '../specialWeaponMechanics/missileMechanics';
import { effectiveWeaponLocation } from '../weaponMountArcProfile';
import { weaponTypeFromMountId } from '../weaponTypeText';
import {
  binsFeedingWeapon,
  findAvailableAmmoBin,
  getTotalAmmo,
  hasAmmoForWeapon,
  hasBinFor,
  normalizeAmmoWeaponType,
} from './state';

/**
 * Get all weapons that can currently fire (have ammo or are energy weapons).
 */
export function getFireableWeapons(
  ammoState: Record<string, IAmmoSlotState>,
  weapons: readonly {
    weaponId: string;
    weaponType: string;
    isEnergy: boolean;
  }[],
): readonly string[] {
  return weapons
    .filter((w) => hasAmmoForWeapon(ammoState, w.weaponType, w.isEnergy))
    .map((w) => w.weaponId);
}

/**
 * Check if a weapon is an energy weapon by name: lasers, PPCs, flamers, the
 * TSEMP cannons, the Light Blazer and the Centurion Weapon System. Most fire
 * without ammunition (TSEMPWeapon.java, ISCenturionWeaponSystem.java,
 * 48fcb2f64); whether a mount spends rounds is `firesWithoutAmmo`'s answer.
 */
export function isEnergyWeapon(weaponName: string): boolean {
  const name = weaponName.toLowerCase();
  const normalized = normalizeAmmoWeaponType(name);
  if (normalized === 'clan-plasma-cannon' || normalized === 'plasma-rifle') {
    return false;
  }

  return (
    name.includes('laser') ||
    name.includes('ppc') ||
    name.includes('flamer') ||
    name.includes('plasma') ||
    isTAG(name) ||
    /tsemp|blazer|centurion weapon system/.test(name)
  );
}

/**
 * Whether the mount fires with no round to spend: an energy weapon that
 * carries no bin of its own. A chemical laser is energy and ammunition-fed
 * (CLChemicalLaserWeapon.java:56-72), so its bins, empty ones too, say it
 * draws from them; a unit recorded without any still fires it.
 */
export function firesWithoutAmmo(
  ammoState: Readonly<Record<string, IAmmoSlotState>> | undefined,
  weaponName: string,
  weaponId?: string,
): boolean {
  return (
    isEnergyWeapon(weaponName) &&
    !hasBinFor(ammoState ?? {}, [normalizeAmmoWeaponType(weaponName)], weaponId)
  );
}

export function selectedAmmoWeaponType(
  weapon: { readonly id: string; readonly ammoWeaponType?: string },
  mode?: { readonly ammoWeaponType?: string },
): string {
  return (
    mode?.ammoWeaponType ??
    weapon.ammoWeaponType ??
    weaponTypeFromMountId(weapon.id)
  );
}

type SmallArmUnit = Pick<
  IUnitGameState,
  'ammoState' | 'combatState' | 'unitType' | 'smallUnitWeaponsById'
>;

/**
 * InfantryWeaponHandler.java:447-472 at 48fcb2f64a1b only draws linked
 * ammunition for support vehicles. Preserve a matching bin carried by a
 * MekStation save, including an empty bin. An unrelated bin has no effect.
 */
export function platoonAmmunition(
  unit: SmallArmUnit,
  weapon: {
    readonly id: string;
    readonly name: string;
    readonly location?: string | null;
  },
):
  | { readonly family: string; readonly remaining: number }
  | 'personal'
  | undefined {
  if (!isSelfSuppliedArm(unit, weapon)) return undefined;
  const bins = binsFeedingWeapon(unit.ammoState ?? {}, weapon);
  const [first] = bins;
  if (!first) return 'personal';
  return {
    family: first.weaponType,
    remaining: bins.reduce((sum, bin) => sum + bin.remainingRounds, 0),
  };
}

/** Only an explicit bin limits an otherwise self-supplied platoon mount. */
export function platoonAttackAmmoRemaining(
  unit: IUnitGameState,
  attack: Pick<IWeaponAttack, 'weaponId' | 'weaponName' | 'location'>,
): number | undefined {
  const supply = platoonAmmunition(unit, {
    id: attack.weaponId,
    name: attack.weaponName,
    location: effectiveWeaponLocation(unit, {
      id: attack.weaponId,
      location: attack.location,
    }),
  });
  return supply === 'personal' ? undefined : supply?.remaining;
}

interface IWeaponAmmoData {
  readonly name: string;
  readonly ammoPerTon: number;
  readonly ammoWeaponType?: string;
  readonly firingModes?: {
    readonly modes: readonly { readonly ammoWeaponType?: string }[];
  };
}

/** Missing capacity on a known missile cannot imply an unlimited energy supply. */
function requiresExplicitAmmo(weapon: IWeaponAmmoData): boolean {
  return !(weapon.ammoPerTon > 0) && isMissileWeapon(weapon.name);
}

function isUsableRoundCount(count: number | undefined): boolean {
  return count !== undefined && Number.isInteger(count) && count > 0;
}

/** Whether AI and adapters account for ammunition on this weapon. */
export function isAmmoDependent(weapon: IWeaponAmmoData): boolean {
  return weapon.ammoPerTon > 0 || requiresExplicitAmmo(weapon);
}

/**
 * An unknown count does not hold the computer player back, except on a missile
 * of unknown capacity. A count of zero does, whatever the catalog capacity: a
 * rocket launcher has none there and one round of its own.
 */
export function hasAmmoForAI(
  weapon: IWeaponAmmoData,
  remaining: number | undefined,
): boolean {
  if (requiresExplicitAmmo(weapon)) return isUsableRoundCount(remaining);
  return !(
    (isAmmoDependent(weapon) || !isEnergyWeapon(weapon.name)) &&
    remaining !== undefined &&
    remaining <= 0
  );
}

/** Preview historically treats zero capacity differently from the AI. */
export function hasAmmoForDamagePreview(
  weapon: IWeaponAmmoData,
  remaining: number | undefined,
): boolean {
  if (requiresExplicitAmmo(weapon)) return isUsableRoundCount(remaining);
  return !(
    weapon.ammoPerTon !== -1 &&
    remaining !== undefined &&
    remaining <= 0
  );
}

/**
 * Rounds left for every weapon that draws on ammunition: those with a catalog
 * capacity, and any other non-energy weapon that has a bin, spent or not.
 */
export function ammoFromWeapons<
  TWeapon extends IWeaponAmmoData & { readonly id: string },
>(
  weapons: readonly TWeapon[],
  ammoState: Record<string, IAmmoSlotState>,
  baseAmmoFamily: (weapon: TWeapon) => string = (weapon) =>
    weapon.ammoWeaponType ?? weapon.name,
  unit?: SmallArmUnit,
): Record<string, number> {
  const ammo: Record<string, number> = {};
  for (const weapon of weapons) {
    const personal = unit && platoonAmmunition(unit, weapon);
    if (personal) {
      if (personal !== 'personal') ammo[weapon.id] = personal.remaining;
      continue;
    }
    const families = [
      ...new Set(
        [
          baseAmmoFamily(weapon),
          ...(weapon.firingModes?.modes.flatMap((mode) =>
            mode.ammoWeaponType === undefined ? [] : [mode.ammoWeaponType],
          ) ?? []),
        ].map(normalizeAmmoWeaponType),
      ),
    ];
    if (
      isAmmoDependent(weapon) ||
      (!isEnergyWeapon(weapon.name) &&
        hasBinFor(ammoState, families, weapon.id))
    ) {
      ammo[weapon.id] = getTotalAmmo(
        ammoState,
        families.filter(
          (family) =>
            !requiresExplicitAmmo(weapon) ||
            hasAmmoForAttack(ammoState, weapon, family),
        ),
        weapon.id,
      );
    }
  }
  return ammo;
}

/** Require a usable selected bin for unknown-capacity missiles; retain legacy fallback. */
export function hasAmmoForAttack(
  ammoState: Record<string, IAmmoSlotState> | undefined,
  weapon: IWeaponAmmoData & { readonly id?: string },
  ammoWeaponType: string,
): boolean {
  if (requiresExplicitAmmo(weapon)) {
    const bin =
      ammoState && findAvailableAmmoBin(ammoState, ammoWeaponType, weapon.id);
    return isUsableRoundCount(bin?.remainingRounds);
  }
  if (firesWithoutAmmo(ammoState, weapon.name, weapon.id)) return true;
  if (!ammoState || Object.keys(ammoState).length === 0) return true;
  return hasAmmoForWeapon(ammoState, ammoWeaponType, false, weapon.id);
}
