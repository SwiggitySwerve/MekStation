import { blkEngineName } from '@/services/conversion/blkEngineIdentity';
import {
  getMechDiagnosticAmmoBVGroup,
  getNativeAmmoBVGroup,
} from '@/utils/construction/battleValueAmmo';
import {
  getAmmunitionEntry,
  getEquipmentEntry,
} from '@/utils/construction/equipmentBV';
import {
  AMMUNITION_CATALOG_FILES,
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBV/catalogData';
import { isAmmunitionEquipmentId } from '@/utils/construction/equipmentBV/catalogLoader';
import { itemAt } from '@/utils/indexed';

import { isNativeMegaMekArmorTypeId } from '../catalogWeight';
import { resolveVehicleClanArmor } from './armor';
import { isSmallSupportVehicle } from './engine';
import { isClanCaseSourceId } from './equipmentMounts';

/**
 * Vehicle item slots: MegaMek 48fcb2f6 Tank.getFreeSlots (Tank.java:2581-2726,
 * checked by TestTank.java:331-337) and TestSupportVehicle.occupiedSlotCount
 * (:1032-1037, :1577-1660, :1722-1757). Per-item costs are the generated
 * catalog `vehicleSlots`. A report must hold in Java too, so every term is
 * exact or a lower bound, so the reported count can be below Java's: support
 * vehicle crew seats/quarters and patchwork armor count 0, seat and quarters bays and
 * cross-tech mounts are not counted, and ammo bins sharing a Java
 * ammoType:rackSize group or compatible weapon (or with no known ammo group)
 * count once. A mount that is unresolved or whose Java cost needs the unit
 * (null) makes the check abstain.
 */
export interface VehicleSlotUnit {
  readonly tonnage: number;
  readonly equipment: readonly {
    readonly equipmentId: string;
    readonly location: string;
    readonly isAmmo?: boolean;
  }[];
  readonly movement: { readonly jumpMP: number };
  /** BLK engine_type and armor_type codes. */
  readonly engineType: number;
  readonly engineRating: number;
  readonly clanEngine?: boolean;
  readonly armorType: number;
  /** BLK `armor_tech_level`; absent means the unit's side (BLKTankFile.java:291-298). */
  readonly armorTechLevel?: number;
  /** Support armor TechRating index A=0..F=5; only BAR 10 slots depend on it. */
  readonly armorTechRating?: number;
  readonly techBase?: unknown;
  readonly transporters?: readonly string[];
  /** Combat vehicles: one slot each (Tank.java:2676). */
  readonly extraCrewSeats?: number;
}

interface SlotRecord {
  readonly id: string;
  readonly name?: string;
  readonly techBase?: string;
  readonly vehicleSlots?: {
    readonly tank: number | null;
    readonly supportVehicle: number | null;
  };
  readonly compatibleWeaponIds?: readonly string[];
  readonly special?: readonly string[];
}

// Catalog records of the Java types with F_JUMP_JET, F_FUEL and F_CARGO
// (same alias owner as scripts/equipment-catalog/vehicle-slots.mjs).
const JUMP_JETS = new Set(
  'jump-jet improved-jump-jet vehiclejumpjet protomechjumpjet-registry extended-jump-jet-system jump-jet-ba primitive-prototype-jump-jet prototype-improved-jump-jet'.split(
    ' ',
  ),
);
const FUEL = new Set(['extended-fuel-tank']);
const CARGO = new Set(['cargo', 'cargo-registry', 'cargo-container-10-tons']);
/** Shared identity of Java ArmorType records, which do not enter mechanism mass. */
export function isVehicleArmorEquipment(id: string): boolean {
  return isNativeMegaMekArmorTypeId(id);
}
let catalog: { items: Map<string, SlotRecord>; ammo: Map<string, SlotRecord> };
function records() {
  const index = (files: readonly { items?: unknown[] }[]) => {
    const map = new Map<string, SlotRecord>();
    for (const item of files.flatMap(
      (file) => file.items ?? [],
    ) as SlotRecord[])
      if (!map.has(item.id)) map.set(item.id, item);
    return map;
  };
  catalog ??= {
    items: index([
      ...WEAPON_CATALOG_FILES,
      ...ELECTRONICS_CATALOG_FILES,
      ...MISCELLANEOUS_CATALOG_FILES,
    ]),
    ammo: index(AMMUNITION_CATALOG_FILES),
  };
  return catalog;
}

interface AmmoMount {
  readonly name: string;
  readonly record?: SlotRecord;
}

interface Mounts {
  readonly items: {
    readonly record: SlotRecord;
    readonly location: string;
    /** The record is the other tech base's type (CLCASE -> IS `case`): cost unknown, 0. */
    readonly crossTech: boolean;
  }[];
  readonly ammo: AmmoMount[];
}
function resolve(source: VehicleSlotUnit): Mounts | undefined {
  const items: Mounts['items'] = [],
    ammo: Mounts['ammo'] = [];
  for (const {
    equipmentId,
    location,
    isAmmo: explicitAmmo,
  } of source.equipment) {
    const name = equipmentId.replace(/:OMNI$/i, '').trim();
    if (explicitAmmo === true) {
      const ammoId = getAmmunitionEntry(name)?.id;
      ammo.push({
        name,
        record: ammoId ? records().ammo.get(ammoId) : undefined,
      });
      continue;
    }
    const id = getEquipmentEntry(name)?.id;
    const isAmmo =
      explicitAmmo !== false &&
      isAmmunitionEquipmentId(name) &&
      !(id && records().items.has(id) && !records().ammo.has(id));
    if (isAmmo) {
      ammo.push({ name, record: id ? records().ammo.get(id) : undefined });
      continue;
    }
    const record = id ? records().items.get(id) : undefined;
    if (!record?.vehicleSlots) return undefined;
    const crossTech =
      ((/^(CL|Clan\b)/.test(name) || isClanCaseSourceId(name)) &&
        record.techBase === 'INNER_SPHERE') ||
      (/^IS/.test(name) && record.techBase === 'CLAN');
    items.push({ record, location, crossTech });
  }
  return { items, ammo };
}

const JAVA_AMMO_GROUP_PREFIX = 'Java ammoType:rackSize ';

function javaRegistryAmmoGroup(record?: SlotRecord): string | undefined {
  const line = record?.special?.find((value) =>
    value.startsWith(JAVA_AMMO_GROUP_PREFIX),
  );
  const group = line?.slice(JAVA_AMMO_GROUP_PREFIX.length).trim();
  return group || undefined;
}

function sharedAmmoGroup(token: string): string | undefined {
  return getNativeAmmoBVGroup(token) ?? getMechDiagnosticAmmoBVGroup(token);
}

/**
 * Shared Java `ammoType:rackSize` keys for an ammo bin: pinned `java-registry.json`
 * metadata first, then `battleValueAmmo.ts` shared group owners, then compatible
 * weapons projected into that same key space so rack-agnostic editor bins merge
 * with rack-specific bins rather than over-counting.
 */
function ammoGroupKeys({ name, record }: AmmoMount): string[] {
  const direct =
    javaRegistryAmmoGroup(record) ??
    sharedAmmoGroup(name) ??
    (record ? sharedAmmoGroup(record.id) : undefined) ??
    (record?.name ? sharedAmmoGroup(record.name) : undefined);
  if (direct) return [direct];
  return (record?.compatibleWeaponIds ?? []).map(
    (id) => sharedAmmoGroup(id) ?? id.replace(/^clan-/, ''),
  );
}

/** One slot per Java ammoType:rackSize; bins sharing a weapon count once. */
function ammoSlots(ammo: Mounts['ammo']): number {
  const groups: Set<string>[] = [];
  for (const mount of ammo) {
    const own = new Set(ammoGroupKeys(mount));
    if (!own.size) continue;
    for (const group of groups.filter((g) => [...own].some((k) => g.has(k)))) {
      group.forEach((key) => own.add(key));
      groups.splice(groups.indexOf(group), 1);
    }
    groups.push(own);
  }
  return groups.length || (ammo.length ? 1 : 0);
}

/** Troop space once, plus one per non-seat, non-quarters bay. */
function transportSlots(transporters: readonly string[] = []): number {
  const kinds = transporters.map((line) =>
    itemAt(line.split(':'), 0).trim().toLowerCase(),
  );
  return (
    (kinds.includes('troopspace') ? 1 : 0) +
    kinds.filter((kind) => kind.endsWith('bay')).length
  );
}

/** Tank.java:2617-2642. */
function engineSlots(source: VehicleSlotUnit, clan: boolean): number {
  const name = blkEngineName(source.engineType);
  let slots = { LIGHT: 1, XL: clan ? 1 : 2, XXL: clan ? 2 : 4 }[name] ?? 0;
  if (source.engineRating > 400) slots++;
  if (name === 'COMPACT') slots--;
  return slots;
}

/** Tank.java:2677-2704 (non-patchwork; patchwork counts 0 here). */
function armorSlots(source: VehicleSlotUnit, unitClan: boolean): number {
  const clan = resolveVehicleClanArmor(source.armorTechLevel, unitClan);
  const code = source.armorType;
  if (code === 1 || code === 2) return clan ? 1 : 2;
  if (code === 6) return 3;
  if (code === 22) return 2;
  return [3, 4, 5, 16, 23, 26].includes(code) ? 1 : 0;
}

function overrun(used: number, available: number): string[] {
  return used > available
    ? [
        `Not enough item slots available! Using ${used - available} slot(s) too many.`,
      ]
    : [];
}

/** Tank.getTotalSlots (Tank.java:2581-2583). */
export function combatVehicleItemSlots(tonnage: number): number {
  return 5 + Math.floor(tonnage / 5);
}

/**
 * `sideUnknown`: the unit carries neither clan_engine nor armor_tech_level
 * (IVTOL), so both take the Clan side, the smaller cost.
 */
export function combatVehicleSlotErrors(
  source: VehicleSlotUnit,
  sideUnknown = false,
): string[] {
  const mounts = resolve(source);
  if (!mounts) return [];
  let used = 0,
    cargo = false;
  for (const { record, crossTech } of mounts.items) {
    if (crossTech || isNativeMegaMekArmorTypeId(record.id)) continue;
    const tank = record.vehicleSlots?.tank;
    if (tank === null || tank === undefined) return [];
    if (JUMP_JETS.has(record.id) || FUEL.has(record.id)) continue;
    if (CARGO.has(record.id) && cargo) continue;
    cargo ||= CARGO.has(record.id);
    used += tank;
  }
  used += source.movement.jumpMP > 0 ? 1 : 0;
  used += mounts.items.some(({ record }) => FUEL.has(record.id)) ? 1 : 0;
  // Mixed may be a Clan chassis (Java isClan): the Clan side is the lower cost.
  const clan = sideUnknown || /clan|mixed/i.test(String(source.techBase));
  used += engineSlots(source, sideUnknown || source.clanEngine === true);
  used += ammoSlots(mounts.ammo) + transportSlots(source.transporters);
  used += armorSlots(source, clan) + (source.extraCrewSeats ?? 0);
  return overrun(used, combatVehicleItemSlots(source.tonnage));
}

/**
 * ArmorType.getSupportVeeSlots (ArmorType.java:283-293) for a BLK armor_type
 * code; BAR 10 (51) at tech rating E or F takes IS or Clan ferro-fibrous slots.
 * Patchwork counts 0 here.
 */
export function supportArmorSlots(
  code: number,
  clan: boolean,
  techRating?: number,
): number {
  if (code === 51) return techRating === 4 ? 2 : techRating === 5 ? 1 : 0;
  if (code === 1 || code === 2) return clan ? 1 : 2;
  if (code === 6 || code === 9) return 3;
  if (code === 22) return 2;
  return [3, 5, 16, 23, 26].includes(code) ? 1 : 0;
}

export function supportVehicleSlotErrors(source: VehicleSlotUnit): string[] {
  const mounts = resolve(source);
  if (!mounts) return [];
  let used = 0;
  for (const { record, crossTech } of mounts.items) {
    if (crossTech || isNativeMegaMekArmorTypeId(record.id)) continue;
    const slots = record.vehicleSlots?.supportVehicle;
    if (slots === null || slots === undefined) return [];
    // getMiscEquipSlots:1646-1660: jump jets take one slot together.
    if (!JUMP_JETS.has(record.id)) used += slots;
  }
  used += mounts.items.some(({ record }) => JUMP_JETS.has(record.id)) ? 1 : 0;
  // getAmmoSlots:1618-1622: only small SVs (< 5 t) share their weapons' slots.
  used += !isSmallSupportVehicle(source.tonnage) ? ammoSlots(mounts.ammo) : 0;
  used += transportSlots(source.transporters);
  // Mixed may be a Clan chassis (Java isClan): the Clan side is the lower cost.
  const clan = resolveVehicleClanArmor(
    source.armorTechLevel,
    /clan|mixed/i.test(String(source.techBase)),
  );
  used += supportArmorSlots(source.armorType, clan, source.armorTechRating);
  return overrun(used, 5 + Math.floor(source.tonnage / 10));
}
