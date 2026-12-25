import { EquipmentBehaviorFlag } from '@/types/enums/EquipmentFlag';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getNativeAmmoBVGroup } from '@/utils/construction/battleValueAmmo';

import { isOfTechBase } from './equipmentTechSide';

/** Catalog naming convention, shared with the browser's one-shot filter. */
export function isOneShotEquipment(
  item: Pick<IEquipmentItem, 'name'>,
): boolean {
  return /(?:one[ -]shot|\((?:i-)?os\))/i.test(item.name);
}

/** Weapons with self-contained ammunition do not need a separate bin. */
export function requiresExternalAmmunition(
  weapon: IEquipmentItem,
  catalog: readonly IEquipmentItem[],
): boolean {
  if (
    !isWeaponCategory(weapon.category) ||
    weapon.category === EquipmentCategory.PHYSICAL_WEAPON
  )
    return false;
  if (
    isOneShotEquipment(weapon) ||
    weapon.flags?.includes(EquipmentBehaviorFlag.OneShot) ||
    weapon.flags?.includes('INTERNAL_AMMO') ||
    weapon.special?.some((value) =>
      /one[ -]shot|internal[ -]amm(?:o|unition)/i.test(value),
    )
  )
    return false;
  const matches = createAmmoWeaponMatcher([weapon.id], catalog);
  return (
    (weapon.ammoPerTon ?? 0) > 0 ||
    catalog.some(
      (item) => item.category === EquipmentCategory.AMMUNITION && matches(item),
    )
  );
}

const WEAPON_CATEGORIES: ReadonlySet<EquipmentCategory> = new Set([
  EquipmentCategory.ENERGY_WEAPON,
  EquipmentCategory.BALLISTIC_WEAPON,
  EquipmentCategory.MISSILE_WEAPON,
  EquipmentCategory.ARTILLERY,
  EquipmentCategory.CAPITAL_WEAPON,
  EquipmentCategory.PHYSICAL_WEAPON,
]);

export function isWeaponCategory(category: EquipmentCategory): boolean {
  return WEAPON_CATEGORIES.has(category);
}

/**
 * Weapons that fire: every `isWeaponCategory` category except physical weapons,
 * in both representations the callers hold: the registry enum (editor and
 * combat) and the BV catalog's strings (support payload). The one owner of the
 * vehicle weapon-versus-equipment split.
 */
const FIRE_WEAPON_CATEGORIES: ReadonlySet<string> = new Set<string>([
  ...[...WEAPON_CATEGORIES].filter(
    (category) => category !== EquipmentCategory.PHYSICAL_WEAPON,
  ),
  'Energy',
  'Ballistic',
  'Missile',
  'Artillery',
  'Capital',
]);

export function isFireWeaponCategory(category: string): boolean {
  return FIRE_WEAPON_CATEGORIES.has(category);
}

/**
 * MegaMek `WeaponType.F_INF_SUPPORT` (48fcb2f64): set by the infantry support
 * and grenade weapon classes. The registry records the Java class as `subType`
 * (BV catalog) and in its `special` source reference (`.../Name.java: ...`,
 * the only form the editor's items carry). Equal to the flag on all 104
 * infantry-only registry weapons; plain infantry weapons (rifles, pistols) do
 * not carry it.
 */
export function isInfantrySupportWeapon(item: {
  readonly subType?: string;
  readonly special?: readonly string[];
}): boolean {
  const javaClass =
    item.subType ??
    item.special
      ?.map((reference) => /([A-Za-z0-9]+)\.java\b/.exec(reference)?.[1])
      .find(Boolean);
  return /^Infantry(Support|Grenade)/.test(javaClass ?? '');
}

function normalizeIdentity(identity: string): string {
  return identity.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Exact fallback for imported ammunition whose compatibility list is absent.
 * A trailing bin size ("Machine Gun Ammo [Full]") names the bin, not the weapon.
 */
function ammunitionIdentity(identity: string): string {
  return normalizeIdentity(
    identity
      .replace(/\s*\[(?:full|half)\]$/i, '')
      .replace(/^ammo[-\s]+/i, '')
      .replace(/[-\s]+ammo(?:unition)?$/i, ''),
  );
}

/** A round that only battle armor loads. */
export function isBattleArmorRound(
  item: Pick<IEquipmentItem, 'allowedUnitTypes'>,
): boolean {
  return (
    item.allowedUnitTypes?.length === 1 &&
    item.allowedUnitTypes[0] === UnitType.BATTLE_ARMOR
  );
}

/** Used from the unit itself (Entity.java:6082, 48fcb2f64), so no weapon fires it. */
export function needsNoLauncher(round: Pick<IEquipmentItem, 'id'>): boolean {
  return round.id === 'coolant-pod-registry';
}

/** MegaMek's ammunition type and rack size, the same for launcher and round. */
function rackOf(item: IEquipmentItem): string | undefined {
  return getNativeAmmoBVGroup(item.id) ?? getNativeAmmoBVGroup(item.name);
}

/** The matcher of every weapon in a catalog, made once per catalog. */
const catalogMatchers = new WeakMap<
  readonly IEquipmentItem[],
  (ammunition: IEquipmentItem) => boolean
>();
function hasNamedLauncher(
  ammunition: IEquipmentItem,
  equipment: readonly IEquipmentItem[],
): boolean {
  let matches = catalogMatchers.get(equipment);
  if (!matches) {
    const weapons = equipment.filter((item) => isWeaponCategory(item.category));
    matches = createNamedAmmoMatcher(
      weapons.map((item) => item.id),
      equipment,
    );
    catalogMatchers.set(equipment, matches);
  }
  return matches(ammunition);
}

/**
 * Whether one of the weapons fires a round. The round's own list of launchers
 * and its name decide first. A round without a list whose name finds no
 * launcher in the whole catalog ("Extended-Range ATM/6 Ammo") goes to the
 * launchers of its tech base, ammunition type and rack size
 * (AmmoType.java:17147-17156, 48fcb2f64). Only such a round: the type is read from names, and "Sniper Rifle" is no
 * artillery piece. One-shot launchers take no bin.
 */
export function createAmmoWeaponMatcher(
  weaponIds: readonly string[],
  equipment: readonly IEquipmentItem[],
): (ammunition: IEquipmentItem) => boolean {
  const isNamed = createNamedAmmoMatcher(weaponIds, equipment);
  const mountedIds = new Set(weaponIds);
  const launchers = equipment
    .filter(
      (item) =>
        mountedIds.has(item.id) &&
        isWeaponCategory(item.category) &&
        !isOneShotEquipment(item),
    )
    .map((item) => ({ techBase: item.techBase, rack: rackOf(item) }));
  return (ammunition) => {
    if (isNamed(ammunition)) return true;
    if (ammunition.compatibleWeaponIds?.length) return false;
    const rack = rackOf(ammunition);
    return (
      rack !== undefined &&
      launchers.some(
        (launcher) =>
          launcher.rack === rack && isOfTechBase(ammunition, launcher.techBase),
      ) &&
      !hasNamedLauncher(ammunition, equipment)
    );
  };
}

function createNamedAmmoMatcher(
  weaponIds: readonly string[],
  equipment: readonly IEquipmentItem[],
): (ammunition: IEquipmentItem) => boolean {
  const mountedIds = new Set(weaponIds);
  const identities = new Set(weaponIds.map(normalizeIdentity));
  const presentationAliases = new Set<string>();
  // Battle armor launchers by id without tech base: `basrm2`, `bacompactnarc`.
  const suitIdentities = new Set<string>();
  for (const item of equipment) {
    if (mountedIds.has(item.id) && isWeaponCategory(item.category)) {
      identities.add(normalizeIdentity(item.name));
      const suitWeapon = /^(?:is|cl)?(ba.+?)(?:registry)?$/.exec(
        normalizeIdentity(item.id),
      )?.[1];
      if (suitWeapon) suitIdentities.add(suitWeapon);
      // These catalog display suffixes are not part of the native bin's name.
      // Limit added fallback aliases to the same tech base; declared IDs below
      // remain authoritative, including when their list excludes this weapon.
      const plainName = item.name.replace(/\s+\((?:Clan|ProtoMech)\)$/i, '');
      if (plainName !== item.name) {
        presentationAliases.add(
          `${item.techBase}:${normalizeIdentity(plainName)}`,
        );
      }
    }
  }
  return (ammunition) => {
    if (ammunition.compatibleWeaponIds?.length) {
      return ammunition.compatibleWeaponIds.some((id) => mountedIds.has(id));
    }
    if (
      isBattleArmorRound(ammunition) &&
      suitIdentities.has(
        `ba${ammunitionIdentity(ammunition.name).replace(/^ba/, '')}`,
      )
    )
      return true;
    return [ammunition.id, ammunition.name].some(
      (name) =>
        identities.has(ammunitionIdentity(name)) ||
        presentationAliases.has(
          `${ammunition.techBase}:${ammunitionIdentity(name)}`,
        ),
    );
  };
}
