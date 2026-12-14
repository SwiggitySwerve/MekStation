/**
 * Infantry Weapon Resolver
 *
 * The one owner that turns an infantry weapon reference into its stats, for
 * the record sheet and the BV adapter.
 *
 * - Editor weapons (`inf-*` ids, and their display names) come from
 *   `INFANTRY_WEAPON_TABLE`, the editor's own option list.
 * - Catalog weapons come from the equipment catalog. Its infantry weapons are
 *   the entries pinned MegaMek allows only on infantry; their facts are
 *   generated from 48fcb2f64 (`EquipmentFacts.java`: damage =
 *   `InfantryWeapon.getInfantryDamage()`, ranges = `getMinimumRange()` /
 *   `getShortRange()` / `getMediumRange()` / `getLongRange()`).
 *
 * Lookup order: editor id, catalog id, editor name (case-insensitive), catalog
 * name. Catalog ids never collide with editor ids; a bare name prefers the
 * editor table, as both earlier lookups did.
 *
 * A reference that resolves nowhere is an `UnresolvedInfantryWeaponError`,
 * never a zero and never a rifle.
 */

import type { IInfantryWeaponEntry } from '@/types/unit/InfantryInterfaces';

import { getEquipmentEntry } from '../equipmentBVResolver';
import { findWeaponById, INFANTRY_WEAPON_TABLE } from './weaponTable';

export interface InfantryWeaponReference {
  readonly id?: string;
  readonly name?: string;
}

export interface IResolvedInfantryWeapon {
  /** Editor table id or catalog entry id. */
  readonly id: string;
  /** Editor display name; for a catalog weapon, the reference's own name. */
  readonly name: string;
  /** `InfantryWeapon.getInfantryDamage()`: outgoing damage per trooper. */
  readonly infantryDamage: number;
  readonly minimumRange: number;
  readonly shortRange: number;
  readonly mediumRange: number;
  readonly longRange: number;
  /** The editor table entry; absent for catalog weapons. */
  readonly editor?: IInfantryWeaponEntry;
}

export class UnresolvedInfantryWeaponError extends Error {
  readonly reference: InfantryWeaponReference;

  constructor(
    reference: InfantryWeaponReference,
    reason = 'is not an editor or catalog infantry weapon',
  ) {
    const label = [reference.id, reference.name]
      .filter((part) => part !== undefined && part !== '')
      .map((part) => `'${part}'`)
      .join(' / ');
    super(`Infantry weapon ${label || '(none)'} ${reason}`);
    this.name = 'UnresolvedInfantryWeaponError';
    this.reference = reference;
  }
}

function fromEditor(entry: IInfantryWeaponEntry): IResolvedInfantryWeapon {
  return {
    id: entry.id,
    name: entry.name,
    infantryDamage: entry.infantryDamage,
    minimumRange: 0,
    shortRange: entry.rangeShort,
    mediumRange: entry.rangeMedium,
    longRange: entry.rangeLong,
    editor: entry,
  };
}

/**
 * An entry with neither damage nor range carries no weapon facts: the curated
 * placeholders in `weapons/ballistic-other.json` (SMGs, sniper rifles). Every
 * pinned InfantryWeapon has one or the other; the only one at damage 0,
 * InfantryTAG, reaches 9 hexes.
 */
function hasWeaponFacts(
  damage: number,
  ranges: Readonly<Record<string, number>>,
): boolean {
  return damage > 0 || Object.values(ranges).some((range) => range > 0);
}

function catalogWeapon(key: string | undefined) {
  if (!key) return undefined;
  const entry = getEquipmentEntry(key);
  const allowed = entry?.allowedUnitTypes;
  return entry &&
    allowed?.length === 1 &&
    allowed[0] === 'Infantry' &&
    typeof entry.damage === 'number' &&
    entry.ranges &&
    hasWeaponFacts(entry.damage, entry.ranges)
    ? { entry, damage: entry.damage, ranges: entry.ranges }
    : undefined;
}

function editorByName(name: string | undefined) {
  const key = name?.trim().toLowerCase();
  return key
    ? INFANTRY_WEAPON_TABLE.find((weapon) => weapon.name.toLowerCase() === key)
    : undefined;
}

export function resolveInfantryWeapon(
  reference: InfantryWeaponReference,
): IResolvedInfantryWeapon {
  const weapon = findInfantryWeapon(reference);
  if (!weapon) throw new UnresolvedInfantryWeaponError(reference);
  return weapon;
}

/** A mixed roster can contain both infantry weapons and field pieces. */
export function findInfantryWeapon(
  reference: InfantryWeaponReference,
): IResolvedInfantryWeapon | undefined {
  const editorById = reference.id ? findWeaponById(reference.id) : undefined;
  if (editorById) return fromEditor(editorById);
  const byId = catalogWeapon(reference.id);
  const editorName = byId ? undefined : editorByName(reference.name);
  if (editorName) return fromEditor(editorName);
  const catalog = byId ?? catalogWeapon(reference.name);
  if (!catalog) return undefined;
  return {
    id: catalog.entry.id,
    name: reference.name ?? catalog.entry.name,
    infantryDamage: catalog.damage,
    minimumRange: catalog.ranges.minimum,
    shortRange: catalog.ranges.short,
    mediumRange: catalog.ranges.medium,
    longRange: catalog.ranges.long,
  };
}
