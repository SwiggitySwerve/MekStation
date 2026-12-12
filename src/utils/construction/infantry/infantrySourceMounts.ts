import type { IUnitContract } from '@/types/contracts';
import type {
  IFieldGunCatalogEntry,
  IInfantryFieldGun,
} from '@/types/unit/InfantryInterfaces';

import { UnitContract } from '@/types/contracts';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';

import type { InfantryFieldGunMount } from './infantryBV';
import type {
  InfantryStateLike,
  resolveInfantryProtection,
} from './infantryBVAdapter';

import { getNativeAmmoBVGroup } from '../battleValueAmmo';
import {
  getAmmunitionEntry,
  getEquipmentEntry,
  resolveEquipmentBV,
} from '../equipmentBVResolver';
import { FIELD_GUN_CATALOG } from './fieldGuns';
import { resolveInfantryOffenseSource } from './platoonComposition';

type Mount = Pick<
  NonNullable<IUnitContract['equipment']>[number],
  'id' | 'name' | 'location'
>;
const FIELD_GUNS = 'FIELD_GUNS';

/** The editor's field gun for a source mount; undefined when it has none. */
export function fieldGunCatalogEntryFor(
  mount: Pick<Mount, 'id' | 'name'>,
): IFieldGunCatalogEntry | undefined {
  const item = getEquipmentEntry(mount.name ?? mount.id);
  return FIELD_GUN_CATALOG.find(
    (g) =>
      g.name === mount.name ||
      g.id === mount.id ||
      (item && getEquipmentEntry(g.name)?.id === item.id),
  );
}

const isSourceAmmo = (mount: Pick<Mount, 'id' | 'name'>) =>
  getEquipmentEntry((mount.name ?? mount.id).replace(/:Shots\d+#/i, ''))
    ?.shotsPerTon !== undefined;
const ammoGroup = (mount: Pick<Mount, 'id' | 'name'>) =>
  getNativeAmmoBVGroup(mount.name ?? mount.id);

/**
 * The source installations with the editor's field-gun edits applied; the
 * one owner for saved equipment and BV. Untouched rows stay as the source
 * wrote them, in order. A gun type the editor removed loses its gun rows and
 * the bins no remaining gun fires. An added gun appends a bare row with no
 * ammunition, reusing the source spelling of its type when there is one.
 * Mounts the editor cannot represent stay untouched.
 */
export function infantryEditedEquipment(
  source: Pick<IUnitContract, 'equipment'> | undefined,
  fieldGuns: readonly Pick<IInfantryFieldGun, 'weaponId' | 'name'>[],
): Mount[] {
  const rows: readonly Mount[] = source?.equipment ?? [];
  const guns = rows.filter(
    (row) => row.location === FIELD_GUNS && !isSourceAmmo(row),
  );
  const wanted = new Map<string, number>();
  for (const gun of fieldGuns)
    wanted.set(gun.weaponId, (wanted.get(gun.weaponId) ?? 0) + 1);
  const spelling = new Map<string, Mount>();
  const removed = new Set<Mount>();
  for (const row of guns) {
    const type = fieldGunCatalogEntryFor(row)?.id;
    if (type === undefined) continue;
    if (!spelling.has(type)) spelling.set(type, row);
    const left = wanted.get(type) ?? 0;
    if (left > 0) wanted.set(type, left - 1);
    else removed.add(row);
  }
  const fired = new Set(guns.filter((row) => !removed.has(row)).map(ammoGroup));
  const orphaned = new Set(
    guns
      .filter((row) => removed.has(row))
      .map(ammoGroup)
      .filter((group) => group !== undefined && !fired.has(group)),
  );
  const kept = rows.filter(
    (row) =>
      !removed.has(row) &&
      !(
        row.location === FIELD_GUNS &&
        isSourceAmmo(row) &&
        orphaned.has(ammoGroup(row))
      ),
  );
  for (const gun of fieldGuns) {
    const left = wanted.get(gun.weaponId) ?? 0;
    if (left === 0) continue;
    wanted.set(gun.weaponId, left - 1);
    const known = spelling.get(gun.weaponId);
    kept.push({
      id: known?.id ?? getEquipmentEntry(gun.name)?.id ?? gun.weaponId,
      name: known?.name ?? gun.name,
      location: FIELD_GUNS,
    });
  }
  return kept;
}

// BLKInfantryFile.java:229-230; BLKFile.java:252-365 (48fcb2f64).
// @spec establish-all-unit-data-parity: Infantry Field Gun BV Addition
// Bins belong to the platoon: the shared ammo owner matches and caps them.
export function infantrySourceFieldGuns(
  names: readonly string[],
): InfantryFieldGunMount[] {
  const guns: InfantryFieldGunMount[] = [];
  const ammo: NonNullable<InfantryFieldGunMount['ammo']> = [];
  for (const name of names) {
    const id = name.replace(/:Shots\d+#/i, '');
    const entry = getEquipmentEntry(id);
    // Generic lookup preserves weapon precedence for colliding catalog IDs.
    if (entry?.shotsPerTon !== undefined) {
      const bin = getAmmunitionEntry(id);
      if (bin) ammo.push({ id: bin.id });
    } else if (entry) guns.push({ id: entry.id });
    else resolveEquipmentBV(id); // Preserve the resolver's unresolved diagnostic.
  }
  if (guns[0]) guns[0].ammo = ammo;
  return guns;
}

/** Project validated converter records through the same source-fact owners. */
export function infantryCatalogFacts(
  value: unknown,
): ReturnType<typeof catalogFacts> | undefined {
  if (typeof value !== 'object' || value === null || !('platoon' in value))
    return;
  const unit = UnitContract.parse(value);
  if (unit.unitType !== 'Infantry')
    throw new Error('Expected infantry catalog unit');
  return catalogFacts(unit as Extract<IUnitContract, { unitType: 'Infantry' }>);
}
function catalogFacts(unit: Extract<IUnitContract, { unitType: 'Infantry' }>) {
  if (!unit.platoon || !unit.primaryWeapon || !unit.motiveType)
    throw new Error('Missing infantry catalog source facts');
  const tags: Record<string, string | string[]> = {
    motion_type: unit.beastMount ?? unit.motiveType,
    squadn: String(unit.platoon.squadCount),
    Primary:
      typeof unit.primaryWeapon === 'string'
        ? unit.primaryWeapon
        : unit.primaryWeapon.name,
    armordivisor: String(unit.customArmorDamageDivisor ?? 1),
    specialization: String(unit.specializations ?? 0),
    augmentation: unit.augmentations ?? [],
    'Field Guns Equipment': (unit.equipment ?? [])
      .filter((mount) => mount.location === 'FIELD_GUNS')
      .map((mount) => mount.name ?? mount.id),
    ...(unit.armorKit ? { 'Troopers Equipment': [unit.armorKit] } : {}),
    ...(unit.secondaryWeapon
      ? {
          Secondary: unit.secondaryWeapon.name,
          secondn: String(unit.secondaryWeapon.count ?? 0),
        }
      : {}),
  };
  for (const flag of unit.armorFlags ?? []) tags[flag.toLowerCase()] = '';
  for (const [key, name] of Object.entries(unit.prostheticEnhancements ?? {}))
    tags[key] = name;
  for (const [key, count] of Object.entries(
    unit.prostheticEnhancementCounts ?? {},
  ))
    tags[`${key}Count`] = String(count);
  return { unit, tags };
}
export function infantryCatalogState(
  { unit, tags }: ReturnType<typeof catalogFacts>,
  protection: ReturnType<typeof resolveInfantryProtection>,
): InfantryStateLike {
  if (!unit.platoon || !unit.primaryWeapon)
    throw new Error('Missing infantry catalog platoon');
  return {
    ...protection,
    bvOffense: resolveInfantryOffenseSource(
      tags,
      protection.isArmorEncumbering,
    ),
    infantryMotive: InfantryMotive.FOOT,
    platoonComposition: {
      squads: unit.platoon.squadCount,
      troopersPerSquad: unit.platoon.squadSize,
    },
    armorKit: InfantryArmorKit.NONE,
    hasAntiMechTraining: false,
    primaryWeapon:
      typeof unit.primaryWeapon === 'string'
        ? unit.primaryWeapon
        : unit.primaryWeapon.name,
    secondaryWeapon: unit.secondaryWeapon?.name,
    secondaryWeaponCount: unit.secondaryWeapon?.count ?? 0,
    fieldGuns: [],
  };
}
