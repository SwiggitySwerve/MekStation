import { isRiscPulseModuleName } from '@/utils/gameplay/riscPulseModule';

import type { IWeapon } from '../ai/types';
import type { IUnitEquipmentEntry } from './UnitHydrationTypes';

import {
  resolveWeaponForCriticalSlot,
  weaponCriticalSlotAliases,
  type IWeaponCriticalSlotBindingOptions,
} from './criticalSlotWeaponIdentity';
import {
  normalizeCriticalSlotText,
  normalizeEquipmentSignalKey,
  normalizeEquipmentLocation,
  normalizedWithoutTechPrefix,
  stripCriticalSlotRearMarker,
} from './UnitHydrationText';

export function isPrototypeImprovedJumpJetCriticalSlot(
  normalized: string,
): boolean {
  return normalizedWithoutTechPrefix(normalized) === 'prototypeimprovedjumpjet';
}

export function isExtendedFuelTankCriticalSlot(normalized: string): boolean {
  return /^extendedfueltank(?:\d+tons?)?$/.test(
    normalizedWithoutTechPrefix(normalized),
  );
}

export function isEmergencyCoolantSystemCriticalSlot(
  normalized: string,
): boolean {
  const withoutTechPrefix = normalizedWithoutTechPrefix(normalized);
  return (
    withoutTechPrefix === 'riscemergencycoolantsystem' ||
    withoutTechPrefix === 'emergencycoolantsystem'
  );
}

/** `ISBPod`, `ISMPod:OMNI`, `ISBPod (OMNIPOD)`. */
export function isDefensivePodCriticalSlot(
  normalized: string,
  kind: 'b' | 'm',
): boolean {
  return (
    /^([bm])pod(?:omni(?:pod)?)?$/.exec(
      normalizedWithoutTechPrefix(normalized),
    )?.[1] === kind
  );
}

export function isBlueShieldParticleFieldDamperCriticalSlot(
  normalized: string,
): boolean {
  return (
    normalizedWithoutTechPrefix(normalized) === 'blueshieldparticlefielddamper'
  );
}

export function isRiscLaserPulseModuleCriticalSlot(
  normalized: string,
): boolean {
  return isRiscPulseModuleName(normalized);
}

export function weaponForCriticalSlot(
  slotText: string,
  sourceLocation: string,
  aiWeapons: readonly IWeapon[],
  options?: IWeaponCriticalSlotBindingOptions,
): IWeapon | undefined {
  return resolveWeaponForCriticalSlot(
    slotText,
    sourceLocation,
    aiWeapons,
    options,
  );
}

export function blueShieldExplosionDamageForCriticalSlot(
  sourceLocation: string,
  equipmentEntries: readonly IUnitEquipmentEntry[],
): number | undefined {
  const mode = blueShieldModeForCriticalSlot(sourceLocation, equipmentEntries);
  // It starts switched off and only explodes while on (MiscType.java:8235,
  // EquipmentType.java:505).
  return mode !== undefined && normalizeCriticalSlotText(mode) === 'on'
    ? 5
    : undefined;
}

export function equipmentEntryForCriticalSlotWeapon(
  slotText: string,
  sourceLocation: string,
  weapon: IWeapon,
  equipmentEntries: readonly IUnitEquipmentEntry[],
): IUnitEquipmentEntry | undefined {
  const source = normalizeEquipmentLocation(sourceLocation);
  const aliases = new Set(weaponCriticalSlotAliases(weapon));
  const normalizedSlot = normalizeCriticalSlotText(
    stripCriticalSlotRearMarker(slotText),
  );
  const normalizedSlotWithoutPrefix =
    normalizedWithoutTechPrefix(normalizedSlot);

  const matches = equipmentEntries.filter((entry) => {
    if (normalizeEquipmentLocation(entry.location) !== source) return false;

    const normalizedEntryId = normalizeEquipmentSignalKey(entry.id);
    const normalizedEntryIdWithoutPrefix =
      normalizedWithoutTechPrefix(normalizedEntryId);
    return (
      aliases.has(normalizedEntryId) ||
      aliases.has(normalizedEntryIdWithoutPrefix) ||
      normalizedEntryId === normalizedSlot ||
      normalizedEntryIdWithoutPrefix === normalizedSlotWithoutPrefix
    );
  });

  return matches.length === 1 ? matches[0] : undefined;
}

export function hotLoadedCriticalMetadataFromEquipmentEntry(
  entry: IUnitEquipmentEntry | undefined,
  equipmentEntries: readonly IUnitEquipmentEntry[],
): { readonly hotLoaded: true; readonly explosionDamage: number } | undefined {
  if (entry === undefined) return undefined;
  if (!isHotLoadMode(entry.currentMode)) return undefined;

  const explosionDamage =
    entry.explosionDamage ??
    linkedAmmoExplosionDamageFromEquipmentEntry(entry, equipmentEntries);
  if (explosionDamage === undefined) return undefined;

  return {
    hotLoaded: true,
    explosionDamage,
  };
}

export function equipmentExplosionMetadataForCriticalSlot(
  normalizedSlot: string,
  sourceLocation: string,
  equipmentEntries: readonly IUnitEquipmentEntry[],
): { readonly explosionDamage: number } | undefined {
  const source = normalizedEquipmentLocationKey(sourceLocation);
  const normalizedSlotWithoutPrefix =
    normalizedWithoutTechPrefix(normalizedSlot);
  const matches = equipmentEntries.filter((entry) => {
    if (entry.explosionDamage === undefined) return false;
    if (normalizedEquipmentLocationKey(entry.location) !== source) return false;

    const normalizedEntryId = normalizeEquipmentSignalKey(entry.id);
    const normalizedEntryIdWithoutPrefix =
      normalizedWithoutTechPrefix(normalizedEntryId);
    return (
      normalizedEntryId === normalizedSlot ||
      normalizedEntryIdWithoutPrefix === normalizedSlotWithoutPrefix
    );
  });

  const [match, ...others] = matches;
  if (!match || others.length > 0) return undefined;
  return match.explosionDamage === undefined
    ? undefined
    : { explosionDamage: match.explosionDamage };
}

function isBlueShieldEquipmentEntry(entry: IUnitEquipmentEntry): boolean {
  return (
    normalizedWithoutTechPrefix(normalizeEquipmentSignalKey(entry.id)) ===
    'blueshieldparticlefielddamper'
  );
}

function normalizedEquipmentLocationKey(location: string): string {
  return normalizeCriticalSlotText(normalizeEquipmentLocation(location));
}

function blueShieldModeForCriticalSlot(
  sourceLocation: string,
  equipmentEntries: readonly IUnitEquipmentEntry[],
): string | undefined {
  const source = normalizedEquipmentLocationKey(sourceLocation);
  return equipmentEntries.find(
    (entry) =>
      isBlueShieldEquipmentEntry(entry) &&
      normalizedEquipmentLocationKey(entry.location) === source,
  )?.currentMode;
}

function linkedAmmoExplosionDamageFromEquipmentEntry(
  entry: IUnitEquipmentEntry,
  equipmentEntries: readonly IUnitEquipmentEntry[],
): number | undefined {
  if (
    !Array.isArray(entry.linkedEquipment) ||
    entry.linkedEquipment.length === 0
  ) {
    return undefined;
  }

  const sourceLocation = normalizeEquipmentLocation(entry.location);
  const linkedIds = new Set(
    entry.linkedEquipment.map((id) => normalizeEquipmentSignalKey(id)),
  );
  const matches = equipmentEntries.filter((candidate) => {
    if (candidate.explosionDamage === undefined) return false;
    if (normalizeEquipmentLocation(candidate.location) !== sourceLocation) {
      return false;
    }
    const normalizedId = normalizeEquipmentSignalKey(candidate.id);
    return linkedIds.has(normalizedId) && isLinkedAmmoEquipmentId(normalizedId);
  });

  const [match, ...others] = matches;
  if (!match || others.length > 0) return undefined;
  return match.explosionDamage;
}

function isLinkedAmmoEquipmentId(normalizedId: string): boolean {
  return normalizedId.includes('ammo');
}

function isHotLoadMode(mode: string | undefined): boolean {
  if (mode === undefined) return false;
  const normalized = normalizeCriticalSlotText(mode);
  return normalized === 'hotload' || normalized === 'hotloaded';
}
