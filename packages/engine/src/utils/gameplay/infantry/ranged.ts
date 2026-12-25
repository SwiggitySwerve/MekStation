import type {
  IAttackerState,
  IGameUnit,
  IToHitModifierDetail,
  IUnitGameState,
} from '@/types/gameplay';
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import {
  findInfantryWeapon,
  type IResolvedInfantryWeapon,
} from '@/utils/construction/infantry/infantryWeaponResolver';
import { isPrimaryWeaponDamageCapped } from '@/utils/construction/infantry/primaryWeaponDamage';
import { normalizedKey } from '@/utils/unit/mekUnitTypeTokens';

import type { IWeaponIdentityCandidate } from '../criticalWeaponManifestStatus';

import { isMicroBombRack } from '../battlearmor/microBombs';
import { isPopUpMineLauncher } from '../battlearmor/popUpMines';
import { hasSPA } from '../spaModifiers/canonicalize';
import { hasEnhancedProsthetics } from './closeCombat';
import { infantryKind } from './identity';
import { infantryFireTraits } from './rangedFlags';

type InfantrySecondary = NonNullable<IAttackerState['infantrySecondary']>;

export function platoonSecondary(
  unit: IGameUnit,
): InfantrySecondary | undefined {
  const init = unit.infantryInit;
  if (!init?.secondaryWeapon && !init?.secondaryWeaponId) return undefined;
  return { id: init.secondaryWeaponId, name: init.secondaryWeapon };
}

interface IFiringUnit {
  readonly unitType?: string | null;
  readonly tokenUnitType?: string | null;
  readonly combatStateKind?: string | null;
  readonly combatState?: { readonly kind: string };
}

function firingInfantryKind(unit: IFiringUnit) {
  return infantryKind({
    unitType: unit.unitType ?? unit.tokenUnitType ?? undefined,
    combatStateKind:
      unit.combatState?.kind ?? unit.combatStateKind ?? undefined,
  });
}

/** An editor option has the close-range flags of the catalog weapon it names. */
function closeRangeTraits(weapon: IResolvedInfantryWeapon) {
  return infantryFireTraits(weapon.editor?.catalogId ?? weapon.id);
}

/**
 * MegaMek 48fcb2f64a1b, Compute.java:1317,1538-1548 and
 * ConvInfantry.java:2067,2760-2772. A field piece never inherits the
 * personal weapon exception from its platoon or a display-name collision.
 */
function personalInfantryWeapon(
  weapon: IWeaponIdentityCandidate,
  allowPlatoonName = true,
) {
  const location = normalizedKey(weapon.location ?? undefined);
  if (location === 'fieldguns' || location === 'fieldgun') return undefined;
  const id = weapon.id ?? weapon.weaponId;
  const name = weapon.name ?? weapon.weaponName;
  // A recognized equipment ID takes precedence over a generic editor name.
  const ref = findInfantryWeapon({
    id,
    name: allowPlatoonName && !(id && getEquipmentEntry(id)) ? name : undefined,
  });
  return ref && !closeRangeTraits(ref).tag ? ref : undefined;
}

export function canFireInSameHex(
  unit: IFiringUnit,
  weapon: IWeaponIdentityCandidate,
): boolean {
  const kind = firingInfantryKind(unit);
  return (
    kind === 'squad' ||
    (kind === 'platoon' && personalInfantryWeapon(weapon) !== undefined)
  );
}

/**
 * Whether a weapon fires without an ammunition bin: the small arms of a
 * platoon, and what suits carry except missiles, pop-up mines and bombs, which
 * are counted.
 */
export function isSelfSuppliedArm(
  unit: IFiringUnit & Pick<IUnitGameState, 'smallUnitWeaponsById'>,
  weapon: IWeaponIdentityCandidate & Pick<IWeapon, 'smallUnit'>,
): boolean {
  const facts =
    weapon.smallUnit ??
    unit.smallUnitWeaponsById?.[weapon.id ?? weapon.weaponId ?? ''];
  if (facts) {
    const id = weapon.id ?? weapon.weaponId;
    const name = weapon.name ?? weapon.weaponName;
    return (
      facts.carriedBy !== 'fieldGun' &&
      !facts.isMissile &&
      !isPopUpMineLauncher(id, name) &&
      !isMicroBombRack(id, name)
    );
  }
  return (
    firingInfantryKind(unit) === 'platoon' &&
    personalInfantryWeapon(weapon) !== undefined
  );
}

/**
 * To-hit steps past short range of infantry weapons that reach 4 or more, as
 * [last hex, modifier]. MegaMek 48fcb2f64, Compute.java:1767-1838. Shorter
 * weapons follow the usual +2 and +4 of their brackets.
 */
const LONG_ARM_RANGE_STEPS: Readonly<
  Record<number, readonly (readonly [number, number])[]>
> = {
  4: [
    [4, 0],
    [6, 1],
    [8, 2],
    [10, 3],
    [12, 4],
  ],
  5: [
    [5, 0],
    [7, 1],
    [10, 2],
    [12, 3],
    [15, 4],
  ],
  6: [
    [6, 0],
    [9, 1],
    [12, 2],
    [15, 4],
    [18, 5],
  ],
  7: [
    [7, 0],
    [10, 1],
    [14, 2],
    [17, 4],
    [21, 6],
  ],
};

/**
 * The range modifier of an infantry weapon that reaches 4 or more, for a target
 * in another hex; undefined where the ordinary range bracket already says it.
 */
export function longArmRangeModifier(
  unit: IFiringUnit,
  weapon: IWeaponIdentityCandidate,
  distance: number,
): number | undefined {
  const kind = firingInfantryKind(unit);
  if (!kind) return undefined;
  const primary = personalInfantryWeapon(weapon, kind === 'platoon');
  if (!primary) return undefined;
  return LONG_ARM_RANGE_STEPS[primary.longRange / 3]?.find(
    ([lastHex]) => distance <= lastHex,
  )?.[1];
}

/** Compute.java:1676-1686,1724-1875. InfantryWeapon.java:191-195
 * returns three times infantryRange as the long range.
 */
export function sameHexInfantryModifiers(
  unit: IFiringUnit &
    Pick<IAttackerState, 'infantrySecondary' | 'abilities' | 'prostheticToHit'>,
  weapon: IWeaponIdentityCandidate,
): IToHitModifierDetail[] | undefined {
  const kind = firingInfantryKind(unit);
  if (!kind) return undefined;
  // Compute.java:1317,1676-1686. A BA mount named "Mortar (Heavy)"
  // is a different class from the personal infantry weapon. Only a
  // recognized personal weapon ID can opt a suit into the infantry table.
  const primary = personalInfantryWeapon(weapon, kind === 'platoon');
  if (!primary) return undefined;
  const traits = closeRangeTraits(primary);
  const secondary =
    unit.infantrySecondary && kind === 'platoon'
      ? findInfantryWeapon(unit.infantrySecondary)
      : undefined;
  const carried = secondary && closeRangeTraits(secondary);
  const range = primary.longRange / 3;
  const mods: IToHitModifierDetail[] = [];
  const add = (name: string, value: number) => {
    mods.push({ name, value, source: 'range' });
  };
  if (traits.pointBlank || carried?.pointBlank) add('Point-blank weapon', 1);
  if (traits.encumbered || carried?.encumbered)
    add('Point-blank support weapon', 1);
  if (traits.burst || isPrimaryWeaponDamageCapped(primary.infantryDamage)) {
    add('Point-blank burst fire', -1);
  }
  if (range > 0) add('Infantry range', range <= 4 ? -2 : -1);
  // ComputeAttackerToHitMods.java:160-190: prosthetics of a platoon.
  if (kind === 'platoon') {
    const abilities = unit.abilities ?? [];
    if (unit.prostheticToHit && hasEnhancedProsthetics(abilities))
      add('Prosthetic melee weapons', unit.prostheticToHit);
    if (hasSPA(abilities, 'pl_tail')) add('Prosthetic tail', 2);
  }
  return mods;
}
