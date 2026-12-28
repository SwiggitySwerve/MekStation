import type { IUnitContract } from '@/types/contracts';
import type { IInfantryFieldGun } from '@/types/unit/InfantryInterfaces';

import { UnitContract } from '@/types/contracts';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';

import type { InfantryFieldGunMount } from './infantryBV';
import type {
  InfantryStateLike,
  resolveInfantryProtection,
} from './infantryBVAdapter';

import {
  getAmmunitionEntry,
  getEquipmentEntry,
  resolveEquipmentBV,
} from '../equipmentBVResolver';
import {
  fieldGunAmmoLines,
  resolveFieldGunAssignmentIdentity,
  resolveFieldGunIdentity,
  ammoGroup,
} from './fieldGuns';
import { buildProtectionAndOffenseTags } from './infantrySourceTags';
import { resolveInfantryOffenseSource } from './platoonComposition';

export type InfantryMountLocation = 'TROOPERS' | 'FIELD_GUNS';

export interface IInfantryMountedInstallation {
  /** Exact assignment identity for this mounted row (distinct across duplicates). */
  readonly id: string;
  /** Equipment identifier as installed. */
  readonly equipmentId: string;
  /** Equipment name as installed. */
  readonly name: string;
  /** Infantry mount location (`TROOPERS` or `FIELD_GUNS`). */
  readonly location: InfantryMountLocation;
  /** Preserve a source's explicit facing, including false. */
  readonly isRearMounted?: boolean;
  /** 0-based source row index when loaded from a definition, or `null` when added in the editor. */
  readonly sourceRow?: number | null;
}

export type InfantryFieldGunAssignmentInput = Pick<
  IInfantryFieldGun,
  'weaponId' | 'name'
> & {
  /** Rounds shown on the gun; 0 on a loaded one, whose bins are rows. */
  readonly ammoRounds?: number;
  readonly assignmentId?: string;
  readonly sourceRow?: number | null;
};

export interface InfantryEquipmentSourceInput {
  readonly equipment?: IUnitContract['equipment'];
  readonly mountedInstallations?: readonly IInfantryMountedInstallation[];
}

export type InfantryEquipmentRow = Pick<
  NonNullable<IUnitContract['equipment']>[number],
  'id' | 'name' | 'location' | 'isRearMounted'
>;

const FIELD_GUNS: InfantryMountLocation = 'FIELD_GUNS';
const TROOPERS: InfantryMountLocation = 'TROOPERS';

// The display and internal names, in any letter case: AntiMekGear.java:48-49,
// EquipmentTypeLookup.java:245, EquipmentType.java:873-897 (MegaMek 48fcb2f64).
const ANTI_MEK_GEAR_RE = /^(?:anti-mek gear|antimekgear)$/i;

export const isAntiMekGearName = (name: string | undefined): boolean =>
  typeof name === 'string' && ANTI_MEK_GEAR_RE.test(name.trim());

export function hasTroopersAntiMekGear(
  equipment:
    | ReadonlyArray<{
        readonly id?: string;
        readonly equipmentId?: string;
        readonly name?: string;
        readonly location?: string;
      }>
    | undefined,
): boolean {
  return (equipment ?? []).some(
    (mount) =>
      mount.location === TROOPERS &&
      (isAntiMekGearName(mount.name) ||
        isAntiMekGearName(mount.id) ||
        isAntiMekGearName(mount.equipmentId)),
  );
}

function isInfantryMountLocation(
  value: string | undefined,
): value is InfantryMountLocation {
  return value === TROOPERS || value === FIELD_GUNS;
}

/**
 * Project contract `equipment` rows into explicit typed infantry installations
 * with distinct per-row assignment identities (`id`, `sourceRow`).
 *
 * Pinned MegaMek 48fcb2f64: `BLKInfantryFile.java:229-230`.
 */
export function mapInfantryMountedInstallations(
  equipment: IUnitContract['equipment'] | undefined,
): IInfantryMountedInstallation[] {
  return (equipment ?? []).map((row, index) => {
    if (!isInfantryMountLocation(row.location)) {
      throw new TypeError(
        `Unknown infantry equipment location "${String(row.location)}" at row ${index}`,
      );
    }
    return {
      id: `inf-mount-${index}`,
      equipmentId: row.id,
      name: row.name ?? row.id,
      location: row.location,
      ...(row.isRearMounted !== undefined
        ? { isRearMounted: row.isRearMounted }
        : {}),
      sourceRow: index,
    };
  });
}

/**
 * Whether a platoon's line is a bin: the catalog's record of that name says so,
 * or, for a name the catalog lacks, the name itself does.
 */
export const isInfantrySourceAmmo = (
  mount: Pick<InfantryEquipmentRow, 'id' | 'name'>,
): boolean => {
  const line = mount.name ?? mount.id;
  const entry = getEquipmentEntry(line.replace(/:Shots\d+#/i, ''));
  return entry
    ? entry.shotsPerTon !== undefined
    : /ammo|pods$|rounds$|:Shots\d+#/i.test(line);
};

/**
 * A platoon's field gun lines by name, guns apart from bins: its `FIELD_GUNS`
 * equipment rows, or the `fieldGuns` list of a unit that has no such row
 * (BLKInfantryFile.java:229-230).
 */
export function platoonFieldGunLines(unit: {
  readonly equipment?: readonly {
    readonly id?: string;
    readonly name?: string;
    readonly location?: string;
  }[];
  readonly fieldGuns?: readonly {
    readonly id?: string;
    readonly name?: string;
  }[];
}): { readonly guns: string[]; readonly bins: string[] } {
  const rows = (unit.equipment ?? []).filter(
    ({ location }) => location === FIELD_GUNS,
  );
  const names = (rows.length > 0 ? rows : (unit.fieldGuns ?? [])).flatMap(
    ({ id, name }) => name ?? id ?? [],
  );
  const isBin = (name: string) => isInfantrySourceAmmo({ id: name, name });
  return {
    guns: names.filter((name) => !isBin(name)),
    bins: names.filter(isBin),
  };
}

interface InternalMountRow {
  readonly assignmentId?: string;
  readonly sourceRow?: number | null;
  readonly row: InfantryEquipmentRow;
}

function normalizeBaseRows(
  source: InfantryEquipmentSourceInput | undefined,
): InternalMountRow[] {
  if (source?.mountedInstallations !== undefined) {
    const seenIds = new Set<string>();
    const seenSourceRows = new Set<number>();
    return source.mountedInstallations.map((inst) => {
      if (!isInfantryMountLocation(inst.location))
        throw new TypeError(
          `Unknown infantry equipment location "${String(inst.location)}" on installation "${inst.id}"`,
        );
      if (!inst.id)
        throw new TypeError('Infantry installation is missing assignment id');
      if (seenIds.has(inst.id))
        throw new TypeError(
          `Duplicate infantry installation assignment id "${inst.id}"`,
        );
      seenIds.add(inst.id);
      if (inst.sourceRow !== undefined && inst.sourceRow !== null) {
        if (!Number.isInteger(inst.sourceRow) || inst.sourceRow < 0)
          throw new TypeError(
            `Invalid infantry source equipment row ${String(inst.sourceRow)}`,
          );
        if (seenSourceRows.has(inst.sourceRow))
          throw new TypeError(
            `Duplicate infantry source equipment row ${inst.sourceRow}`,
          );
        seenSourceRows.add(inst.sourceRow);
      }
      return {
        assignmentId: inst.id,
        sourceRow: inst.sourceRow,
        row: {
          id: inst.equipmentId,
          name: inst.name,
          location: inst.location,
          ...(inst.isRearMounted !== undefined
            ? { isRearMounted: inst.isRearMounted }
            : {}),
        },
      };
    });
  }
  return (source?.equipment ?? []).map((row, index) => ({
    assignmentId: `inf-mount-${index}`,
    sourceRow: index,
    row,
  }));
}

/**
 * The mounted installations with the editor's field-gun edits applied; the
 * one owner for saved equipment, carrying weight, and BV. Untouched rows stay
 * in exact order and spelling. Identified assignments (`assignmentId` /
 * `sourceRow`) match exact rows and throw on duplicates or missing rows. Any
 * resolved field gun or artillery type the editor removed loses its gun rows
 * and the bins no remaining gun fires. An added gun (`sourceRow: null` or
 * excess count) appends a bare row, reusing the existing spelling of its type
 * when present, and the rounds the editor shows on a gun append their bins. Unresolved rows, active ammo bins, and
 * trooper installations stay untouched unless explicitly removed from
 * `mountedInstallations`.
 */
export function infantryEditedEquipment(
  source: InfantryEquipmentSourceInput | undefined,
  fieldGuns: readonly InfantryFieldGunAssignmentInput[],
): InfantryEquipmentRow[] {
  const baseRows = normalizeBaseRows(source);
  const gunRows = baseRows.filter(
    (entry) =>
      entry.row.location === FIELD_GUNS && !isInfantrySourceAmmo(entry.row),
  );
  const gunByAssignmentId = new Map<string, InternalMountRow>();
  const gunBySourceRow = new Map<number, InternalMountRow>();
  const spelling = new Map<string, InfantryEquipmentRow>();

  for (const entry of gunRows) {
    if (entry.assignmentId !== undefined)
      gunByAssignmentId.set(entry.assignmentId, entry);
    if (entry.sourceRow !== undefined && entry.sourceRow !== null)
      gunBySourceRow.set(entry.sourceRow, entry);
    const type = resolveFieldGunIdentity(entry.row);
    if (type !== undefined && !spelling.has(type))
      spelling.set(type, entry.row);
  }

  const claimed = new Set<InternalMountRow>();
  const appended: InfantryFieldGunAssignmentInput[] = [];
  const untaggedWanted = new Map<string, number>();
  const untaggedGuns: [InfantryFieldGunAssignmentInput, string][] = [];

  for (const gun of fieldGuns) {
    const gunType = resolveFieldGunAssignmentIdentity(gun);
    const hasId = gun.assignmentId !== undefined;
    const hasRow = gun.sourceRow !== undefined && gun.sourceRow !== null;
    if (hasId || hasRow) {
      const byId = hasId ? gunByAssignmentId.get(gun.assignmentId!) : undefined;
      const byRow = hasRow ? gunBySourceRow.get(gun.sourceRow!) : undefined;
      if (hasId && !byId)
        throw new TypeError(
          `Missing infantry field gun assignment "${gun.assignmentId}"`,
        );
      if (hasRow && !byRow)
        throw new TypeError(
          `Missing infantry field gun source row ${gun.sourceRow}`,
        );
      if (byId && byRow && byId !== byRow)
        throw new TypeError(
          `Mismatched infantry field gun assignment "${gun.assignmentId}" and source row ${gun.sourceRow}`,
        );
      const target = (byId ?? byRow)!;
      if (claimed.has(target))
        throw new TypeError(
          `Duplicate infantry field gun assignment "${gun.assignmentId ?? target.sourceRow}"`,
        );
      claimed.add(target);
      const targetIdentity = resolveFieldGunIdentity(target.row);
      if (targetIdentity !== undefined && targetIdentity !== gunType) {
        claimed.delete(target);
        appended.push(gun);
      }
    } else if (gun.sourceRow === null) {
      appended.push(gun);
    } else {
      untaggedWanted.set(gunType, (untaggedWanted.get(gunType) ?? 0) + 1);
      untaggedGuns.push([gun, gunType]);
    }
  }

  const removed = new Set<InternalMountRow>();
  for (const entry of gunRows) {
    if (claimed.has(entry)) continue;
    const type = resolveFieldGunIdentity(entry.row);
    if (type === undefined) continue;
    const left = untaggedWanted.get(type) ?? 0;
    if (left > 0) {
      untaggedWanted.set(type, left - 1);
      claimed.add(entry);
    } else removed.add(entry);
  }

  const fired = new Set(
    gunRows.filter((e) => !removed.has(e)).map((e) => ammoGroup(e.row)),
  );
  const orphaned = new Set(
    gunRows
      .filter((e) => removed.has(e))
      .map((e) => ammoGroup(e.row))
      .filter((g) => g !== undefined && !fired.has(g)),
  );

  const kept: InfantryEquipmentRow[] = baseRows
    .filter(
      (entry) =>
        !removed.has(entry) &&
        !(
          entry.row.location === FIELD_GUNS &&
          isInfantrySourceAmmo(entry.row) &&
          orphaned.has(ammoGroup(entry.row))
        ),
    )
    .map((entry) => entry.row);

  for (const [gun, gunType] of untaggedGuns) {
    const left = untaggedWanted.get(gunType) ?? 0;
    if (left === 0) continue;
    untaggedWanted.set(gunType, left - 1);
    appended.push(gun);
  }

  for (const gun of appended) {
    const known = spelling.get(resolveFieldGunAssignmentIdentity(gun));
    const fallbackId =
      getEquipmentEntry(gun.name)?.id ?? getEquipmentEntry(gun.weaponId)?.id;
    kept.push({
      id: known?.id ?? fallbackId ?? gun.weaponId,
      name: known?.name ?? gun.name,
      location: FIELD_GUNS,
    });
  }
  for (const line of fieldGunAmmoLines(fieldGuns))
    kept.push({ id: line, name: line, location: FIELD_GUNS });

  return kept;
}

/**
 * Remove one exact installation by assignment id from `mountedInstallations`.
 * Removing a `FIELD_GUNS` weapon that leaves no remaining weapon firing its
 * ammo group also prunes orphaned `FIELD_GUNS` ammo bins for that group. A
 * gun with no known group takes every bin when it was the last gun.
 */
export function removeMountedInstallationRow(
  installations: readonly IInfantryMountedInstallation[],
  id: string,
): IInfantryMountedInstallation[] {
  const target = installations.find((inst) => inst.id === id);
  if (!target) {
    throw new TypeError(`Missing infantry installation assignment "${id}"`);
  }
  const remaining = installations.filter((inst) => inst.id !== id);
  const row = (inst: IInfantryMountedInstallation) => ({
    id: inst.equipmentId,
    name: inst.name,
  });
  const isBin = (inst: IInfantryMountedInstallation) =>
    isInfantrySourceAmmo(row(inst));
  if (target.location !== FIELD_GUNS || isBin(target)) return remaining;
  const guns = remaining.filter(
    (inst) => inst.location === FIELD_GUNS && !isBin(inst),
  );
  const removedGroup = ammoGroup(row(target));
  // Nothing says what an unknown gun fired. Once no unknown gun is left, a bin
  // goes with it unless a gun left behind fires it.
  const isUnknown = (inst: IInfantryMountedInstallation) =>
    unknownFieldGunLines([inst.name]).length > 0;
  if (isUnknown(target) && !guns.some(isUnknown)) {
    const fired = new Set(guns.map((inst) => ammoGroup(row(inst))));
    return remaining.filter(
      (inst) =>
        inst.location !== FIELD_GUNS ||
        guns.includes(inst) ||
        fired.has(ammoGroup(row(inst))),
    );
  }
  if (removedGroup === undefined) {
    return guns.length > 0
      ? remaining
      : remaining.filter((inst) => inst.location !== FIELD_GUNS);
  }
  if (guns.some((inst) => ammoGroup(row(inst)) === removedGroup))
    return remaining;
  return remaining.filter(
    (inst) =>
      inst.location !== FIELD_GUNS ||
      guns.includes(inst) ||
      ammoGroup(row(inst)) !== removedGroup,
  );
}

/**
 * The field gun lines that name nothing in the catalog. What such a gun is
 * worth is unknown, so no total may be given without it.
 */
export const unknownFieldGunLines = (names: readonly string[]): string[] =>
  names.filter((name) => !getEquipmentEntry(name.replace(/:Shots\d+#/i, '')));

/** The mounted `FIELD_GUNS` rows, guns and bins, the catalog lacks. */
export const unknownFieldGunInstallations = (
  installations: readonly IInfantryMountedInstallation[] | undefined,
): IInfantryMountedInstallation[] =>
  (installations ?? []).filter(
    ({ location, name }) =>
      location === FIELD_GUNS && unknownFieldGunLines([name]).length > 0,
  );

// BLKInfantryFile.java:229-230; BLKFile.java:252-365 (48fcb2f64).
// Bins belong to the platoon: the shared ammo owner matches and caps them.
export function infantrySourceFieldGuns(
  names: readonly string[],
): InfantryFieldGunMount[] {
  const guns: InfantryFieldGunMount[] = [];
  const bins: { id: string; name: string }[] = [];
  for (const name of names) {
    const id = name.replace(/:Shots\d+#/i, '');
    const entry = getEquipmentEntry(id);
    // Generic lookup preserves weapon precedence for colliding catalog IDs.
    if (entry?.shotsPerTon !== undefined) {
      const bin = getAmmunitionEntry(id);
      if (bin) bins.push({ id: bin.id, name: id });
    } else if (entry) guns.push({ id: entry.id });
    else resolveEquipmentBV(id); // Preserve the resolver's unresolved diagnostic.
  }
  if (guns[0])
    guns[0].ammo = bins.map((bin) => ({
      id: bin.id,
      weaponTypeOverride: guns.find(
        (gun) => ammoGroup(gun) === ammoGroup({ id: bin.name, name: bin.name }),
      )?.id,
    }));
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
  const tags = buildProtectionAndOffenseTags(
    {
      motionType: unit.beastMount ?? unit.motiveType,
      primaryWeapon:
        typeof unit.primaryWeapon === 'string'
          ? unit.primaryWeapon
          : unit.primaryWeapon.name,
      secondaryWeapon: unit.secondaryWeapon?.name,
      secondaryWeaponCount: unit.secondaryWeapon?.count ?? 0,
      squadCount: unit.platoon.squadCount,
      specializationMask: unit.specializations ?? 0,
      augmentations: unit.augmentations ?? [],
      prostheticEnhancements: unit.prostheticEnhancements,
      prostheticEnhancementCounts: unit.prostheticEnhancementCounts,
      armorKitName: unit.armorKit ?? undefined,
      customArmorDamageDivisor: unit.customArmorDamageDivisor ?? 1,
      customArmorName: undefined,
      armorFlags: unit.armorFlags ?? [],
      equipment: unit.equipment ?? [],
    },
    'catalog',
  );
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
