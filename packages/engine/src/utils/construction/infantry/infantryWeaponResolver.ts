/**
 * Infantry Weapon Resolver
 *
 * The one owner that turns an infantry weapon reference into its stats, for
 * the record sheet and the BV adapter.
 *
 * Every fact comes from the catalog (`catalogInfantryWeapon.ts`, checked
 * against pinned MegaMek 48fcb2f64). Editor weapons (`inf-*` ids and their
 * display names, from `getInfantryWeaponTable()`) are views over one catalog
 * weapon each; they add only the editor-scale fields.
 *
 * Lookup order: editor id, catalog id, editor name (case-insensitive), catalog
 * name. Because an editor weapon carries its catalog weapon's facts, the order
 * decides only whether the editor fields come along, never a number.
 *
 * A reference that resolves nowhere is an `UnresolvedInfantryWeaponError`,
 * never a zero and never a rifle.
 */

import type { IInfantryWeaponEntry } from '@/types/unit/InfantryInterfaces';

import {
  findCatalogInfantryWeapon,
  type ICatalogInfantryWeapon,
} from './catalogInfantryWeapon';
import { findWeaponById, getInfantryWeaponTable } from './weaponTable';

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
  /** `getBV()`: BV per shooter. */
  readonly battleValue: number;
  readonly support: boolean;
  readonly archaic: boolean;
  /** The editor table entry; absent for catalog weapons. */
  readonly editor?: IInfantryWeaponEntry;
}

export class UnresolvedInfantryWeaponError extends Error {
  readonly reference: InfantryWeaponReference;

  constructor(reference: InfantryWeaponReference) {
    const label = [reference.id, reference.name]
      .filter((part) => part !== undefined && part !== '')
      .map((part) => `'${part}'`)
      .join(' / ');
    super(
      `Infantry weapon ${label || '(none)'} is not an editor or catalog infantry weapon`,
    );
    this.name = 'UnresolvedInfantryWeaponError';
    this.reference = reference;
  }
}

function facts(weapon: ICatalogInfantryWeapon) {
  return {
    infantryDamage: weapon.infantryDamage,
    minimumRange: weapon.minimumRange,
    shortRange: weapon.shortRange,
    mediumRange: weapon.mediumRange,
    longRange: weapon.longRange,
    battleValue: weapon.battleValue,
    support: weapon.support,
    archaic: weapon.archaic,
  };
}

function fromEditor(entry: IInfantryWeaponEntry): IResolvedInfantryWeapon {
  const weapon = findCatalogInfantryWeapon(entry.catalogId);
  if (!weapon) throw new UnresolvedInfantryWeaponError(entry);
  return { id: entry.id, name: entry.name, ...facts(weapon), editor: entry };
}

function editorByName(name: string | undefined) {
  const key = name?.trim().toLowerCase();
  return key
    ? getInfantryWeaponTable().find(
        (weapon) => weapon.name.toLowerCase() === key,
      )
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
  const byId = findCatalogInfantryWeapon(reference.id);
  const editorName = byId ? undefined : editorByName(reference.name);
  if (editorName) return fromEditor(editorName);
  const catalog = byId ?? findCatalogInfantryWeapon(reference.name);
  if (!catalog) return undefined;
  return {
    id: catalog.id,
    name: reference.name ?? catalog.name,
    ...facts(catalog),
  };
}

/** BV per shooter and BV flags of a trooper weapon, by its BLK, catalog or editor name. */
export function getInfantryBVWeapon(name: string): {
  readonly bv: number;
  readonly support: boolean;
  readonly archaic: boolean;
} {
  const { battleValue, support, archaic } = resolveInfantryWeapon({ name });
  return { bv: battleValue, support, archaic };
}
