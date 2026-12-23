/**
 * Dedicated critical-slot weapon identity helper (CJ-1).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `CriticalSlot.java:216-218` (`getMount()`): each critical slot references
 *   its specific `Mounted<?>` instance.
 * - `MtfFile.java:1001-1003,1132-1134,1145-1148` & `Mek.java:3486-3492,3519-3523,7167-7169`:
 *   repeated identical equipment installs in one location allocate distinct
 *   mounts across their critical slots in slot order (halved rounding up for
 *   SuperHeavy mechs with `weight > 100`).
 * - `TWGameManager.java:20885-20906`: hitting a slot damages only `cs.getMount()`.
 */

import { getWeaponData } from '@/engine/adapters/CompendiumAdapter.weaponData';
import { FiringArc } from '@/types/gameplay';

import type { IWeapon } from '../ai/types';

import {
  catalogCriticalSlotsForSlotText,
  catalogCriticalSlotsForWeapon,
  stripSlotTagMarkers,
  TRAILING_SLOT_TAG_REGEX,
} from './UnitHydrationCatalogSlots';
import { runnerCriticalLocationFromCatalogLocation } from './UnitHydrationLocations';
import {
  normalizeCriticalSlotText,
  normalizeEquipmentLocation,
  normalizedWithoutTechPrefix,
  runtimeWeaponCatalogId,
} from './UnitHydrationText';

export interface IWeaponCriticalSlotBindingOptions {
  /** Explicit zero-based occurrence index among matching slots in `sourceLocation`. */
  readonly occurrenceIndex?: number;
  /** Explicit critical-slot count per install (overrides catalog lookup). */
  readonly slotsPerInstall?: number;
  /** True for SuperHeavy BattleMechs (half crits rounded up, `Mek.java:3490-3492`). */
  readonly isSuperHeavy?: boolean;
}

export interface ICriticalSlotWeaponResolution {
  readonly weapon: IWeapon | undefined;
  readonly ambiguous: boolean;
  readonly candidateIds: readonly string[];
}

export interface ICriticalSlotWeaponBinding extends ICriticalSlotWeaponResolution {
  readonly slotIndex: number;
}

export interface IBindLocationCriticalSlotWeaponsOptions {
  /** True for SuperHeavy BattleMechs (half crits rounded up, `Mek.java:3490-3492`). */
  readonly isSuperHeavy?: boolean;
  /** Optional explicit slot count overrides keyed by weapon id or catalog base id. */
  readonly slotsPerInstallByWeaponId?: Readonly<Record<string, number>>;
  /** Optional predicate excluding non-weapon (ammo/system/special) slots from weapon binding. */
  readonly isExcludedSlot?: (slotText: string, slotIndex: number) => boolean;
}

export {
  catalogCriticalSlotsForSlotText,
  catalogCriticalSlotsForWeapon,
} from './UnitHydrationCatalogSlots';

const REAR_SLOT_MARKER_REGEX = /\s*\(r\)\s*$/i;

const resolvedSlotWeaponIds = new Map<string, string | undefined>();

/** The catalog weapon a slot names, for MTF names such as `ISLBXAC10`. */
function slotCatalogWeaponId(slotText: string): string | undefined {
  if (!resolvedSlotWeaponIds.has(slotText))
    resolvedSlotWeaponIds.set(
      slotText,
      getWeaponData(stripSlotTagMarkers(slotText))?.id,
    );
  return resolvedSlotWeaponIds.get(slotText);
}

export function isCriticalSlotRearMarked(slotText: string): boolean {
  let cleaned = slotText.trim();
  let previous = '';
  while (cleaned !== previous) {
    previous = cleaned;
    cleaned = cleaned.replace(TRAILING_SLOT_TAG_REGEX, '').trim();
  }
  return REAR_SLOT_MARKER_REGEX.test(cleaned);
}

function isWeaponRearMounted(weapon: IWeapon): boolean {
  return (
    weapon.mountingArc === FiringArc.Rear ||
    (Array.isArray(weapon.mountingArcs) &&
      weapon.mountingArcs.length > 0 &&
      weapon.mountingArcs.every((arc) => arc === FiringArc.Rear))
  );
}

export function weaponCriticalSlotAliases(weapon: IWeapon): readonly string[] {
  const aliases = new Set<string>();
  const baseId = normalizeCriticalSlotText(runtimeWeaponCatalogId(weapon.id));
  // A linked machine gun array's name ends in its number of guns.
  const name = normalizeCriticalSlotText(weapon.name.replace(/ \(\d\)$/, ''));
  // The catalog id: a battle's own weapon id carries its unit's name.
  const catalogId = normalizeCriticalSlotText(weapon.ammoWeaponType ?? '');
  for (const alias of [baseId, name, catalogId]) {
    if (alias.length === 0) continue;
    aliases.add(alias);
    aliases.add(normalizedWithoutTechPrefix(alias));
    const acMatch = alias.match(/^ac(\d+)$/);
    if (acMatch) aliases.add(`autocannon${acMatch[1]}`);
  }
  return Array.from(aliases);
}

/**
 * MegaMek builds each mount from the name in its slot (EquipmentType.get,
 * MtfFile.java:1052-1056). These lookup names spell a weapon differently from
 * the unit file's equipment id, keyed as `normalizeCriticalSlotText` reads
 * them. Every other name is that id without its tech prefix and punctuation.
 */
const MOUNT_ID_BY_SLOT_NAME: Readonly<Record<string, string>> = {
  isimprovednarc: 'inarc',
  clheavymg: 'heavy-machine-gun',
  clwerppc: 'enhanced-ppc',
  clermediumlaserprototype: 'prototype-er-medium-laser',
  clersmalllaserprototype: 'prototype-er-small-laser',
  clstreaksrm4prototype: 'prototype-streak-srm-4',
  clstreaksrm6prototype: 'prototype-streak-srm-6',
  clultraac10prototype: 'prototype-ultra-autocannon-10',
  clnarcbeaconios: 'narc-i-os',
  autocannon10primitive: 'ac-10p',
};

/** Whether the slot names exactly the equipment the weapon was mounted from. */
function slotNamesMount(slotText: string, weapon: IWeapon): boolean {
  if (weapon.mountId === undefined) return false;
  const identity = (name: string): string =>
    normalizedWithoutTechPrefix(normalizeCriticalSlotText(name));
  const slot = normalizeCriticalSlotText(stripSlotTagMarkers(slotText));
  return (
    identity(MOUNT_ID_BY_SLOT_NAME[slot] ?? slot) === identity(weapon.mountId)
  );
}

export function criticalSlotMatchesWeapon(
  slotText: string,
  weapon: IWeapon,
  sourceLocation: string,
): boolean {
  const weaponLocation =
    typeof weapon.location === 'string'
      ? normalizeEquipmentLocation(weapon.location)
      : '';
  if (
    weaponLocation.length > 0 &&
    normalizeEquipmentLocation(sourceLocation) !== weaponLocation
  ) {
    return false;
  }
  const normalized = normalizeCriticalSlotText(stripSlotTagMarkers(slotText));
  if (normalized.includes('ammo')) return false;
  const normalizedWithoutPrefix = normalizedWithoutTechPrefix(normalized);
  return (
    slotNamesMount(slotText, weapon) ||
    weaponCriticalSlotAliases(weapon).some(
      (alias) => alias === normalized || alias === normalizedWithoutPrefix,
    ) ||
    (weapon.ammoWeaponType !== undefined &&
      weapon.ammoWeaponType === slotCatalogWeaponId(slotText))
  );
}

/** The location a split weapon is mounted in when its other slots are here. */
const SPLIT_MOUNT_LOCATION: Readonly<Record<string, string>> = {
  head: 'center_torso',
  left_torso: 'center_torso',
  right_torso: 'center_torso',
  left_arm: 'left_torso',
  left_leg: 'left_torso',
  right_arm: 'right_torso',
  right_leg: 'right_torso',
};

/**
 * The split guns whose slots continue into `sourceLocation`. A gun of 8 or more
 * slots may lie in two neighbouring locations and is mounted in the one nearer
 * the centre (MegaMek 48fcb2f64 WeaponType.java:2619-2621,
 * MtfFile.java:1086-1118).
 */
function splitWeaponsForCriticalSlot(
  slotText: string,
  sourceLocation: string,
  aiWeapons: readonly IWeapon[],
): readonly IWeapon[] {
  const inner =
    SPLIT_MOUNT_LOCATION[
      runnerCriticalLocationFromCatalogLocation(sourceLocation) ?? ''
    ];
  return aiWeapons.filter(
    (weapon) =>
      inner !== undefined &&
      runnerCriticalLocationFromCatalogLocation(weapon.location ?? '') ===
        inner &&
      (catalogCriticalSlotsForWeapon(weapon, slotText) ?? 0) >= 8 &&
      criticalSlotMatchesWeapon(
        slotText,
        { ...weapon, location: undefined },
        sourceLocation,
      ),
  );
}

export function matchingWeaponsForCriticalSlot(
  slotText: string,
  sourceLocation: string,
  aiWeapons: readonly IWeapon[],
): readonly IWeapon[] {
  const alike = aiWeapons.filter((weapon) =>
    criticalSlotMatchesWeapon(slotText, weapon, sourceLocation),
  );
  // A plain launcher's slot is never a one-shot's, though their names agree.
  const named = alike.filter((weapon) => slotNamesMount(slotText, weapon));
  const matches = named.length > 0 ? named : alike;
  if (matches.length === 0)
    return splitWeaponsForCriticalSlot(slotText, sourceLocation, aiWeapons);
  if (matches.length === 1) return matches;

  if (isCriticalSlotRearMarked(slotText)) {
    const rearOnly = matches.filter(isWeaponRearMounted);
    return rearOnly.length > 0 ? rearOnly : matches;
  }

  const nonRear = matches.filter((weapon) => !isWeaponRearMounted(weapon));
  return nonRear.length > 0 && nonRear.length < matches.length
    ? nonRear
    : matches;
}

function candidateGroupKey(candidates: readonly IWeapon[]): string {
  return candidates.map((weapon) => weapon.id).join('\0');
}

/**
 * The size of the mounted weapon, read from its own record or the one its slot
 * names. A lookup by name can land on a battle armor record, three slots for an
 * ER Medium Laser or an SRM 6.
 */
function catalogSlotsForMount(
  weapon: IWeapon,
  slotText: string | undefined,
): number | undefined {
  // A torpedo launcher's ammunition type names no launcher of its size.
  const records = [
    weapon.isTorpedo ? undefined : weapon.ammoWeaponType,
    slotCatalogWeaponId(slotText ?? ''),
  ];
  for (const record of records) {
    const slots = record && catalogCriticalSlotsForSlotText(record);
    if (slots) return slots;
  }
  return catalogCriticalSlotsForWeapon(weapon, slotText);
}

function effectiveCatalogSlotsForInstall(
  weapon: IWeapon,
  slotText: string | undefined,
  options?: IBindLocationCriticalSlotWeaponsOptions,
): number | undefined {
  const override =
    options?.slotsPerInstallByWeaponId?.[weapon.id] ??
    options?.slotsPerInstallByWeaponId?.[runtimeWeaponCatalogId(weapon.id)];
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override > 0
  ) {
    return override;
  }
  const catalogSlots = catalogSlotsForMount(weapon, slotText);
  if (catalogSlots === undefined) return undefined;
  return options?.isSuperHeavy ? Math.ceil(catalogSlots / 2) : catalogSlots;
}

function resolveGroupSlotsPerInstall(
  weapon: IWeapon,
  representativeSlotText: string | undefined,
  totalSlots: number,
  installCount: number,
  options?: IBindLocationCriticalSlotWeaponsOptions,
): number | undefined {
  const rawCatalogSlots = catalogSlotsForMount(weapon, representativeSlotText);
  const configuredSlots = effectiveCatalogSlotsForInstall(
    weapon,
    representativeSlotText,
    options,
  );
  if (
    options?.isSuperHeavy === undefined &&
    options?.slotsPerInstallByWeaponId === undefined &&
    rawCatalogSlots !== undefined &&
    totalSlots > 0 &&
    totalSlots % installCount === 0 &&
    totalSlots / installCount === Math.ceil(rawCatalogSlots / 2)
  ) {
    return totalSlots / installCount;
  }
  if (configuredSlots !== undefined) return configuredSlots;
  if (totalSlots >= installCount && totalSlots % installCount === 0) {
    return totalSlots / installCount;
  }
  return undefined;
}

/**
 * Pure, stateless full-location critical-slot weapon binder. Refuses to invent
 * splits when unknown-size synthetic slots do not divide evenly (`ambiguous: true`).
 */
export function bindCriticalSlotWeaponsForLocation(
  sourceSlots: readonly (string | null)[],
  sourceLocation: string,
  aiWeapons: readonly IWeapon[],
  options?: IBindLocationCriticalSlotWeaponsOptions,
): ReadonlyMap<number, ICriticalSlotWeaponBinding> {
  const result = new Map<number, ICriticalSlotWeaponBinding>();
  const groups = new Map<
    string,
    { readonly candidates: readonly IWeapon[]; readonly slotIndices: number[] }
  >();

  for (let slotIndex = 0; slotIndex < sourceSlots.length; slotIndex++) {
    const slotText = sourceSlots[slotIndex];
    if (typeof slotText !== 'string') continue;
    if (options?.isExcludedSlot?.(slotText, slotIndex) === true) continue;
    const candidates = matchingWeaponsForCriticalSlot(
      slotText,
      sourceLocation,
      aiWeapons,
    );
    if (candidates.length === 0) continue;

    const key = candidateGroupKey(candidates);
    const existing = groups.get(key);
    if (existing) existing.slotIndices.push(slotIndex);
    else groups.set(key, { candidates, slotIndices: [slotIndex] });
  }

  for (const { candidates, slotIndices } of groups.values()) {
    const candidateIds = candidates.map((weapon) => weapon.id);
    if (candidates.length === 1) {
      for (const slotIndex of slotIndices) {
        result.set(slotIndex, {
          slotIndex,
          weapon: candidates[0],
          ambiguous: false,
          candidateIds,
        });
      }
      continue;
    }

    const slotsPerInstall = resolveGroupSlotsPerInstall(
      candidates[0],
      sourceSlots[slotIndices[0]] ?? undefined,
      slotIndices.length,
      candidates.length,
      options,
    );

    for (let occ = 0; occ < slotIndices.length; occ++) {
      const slotIndex = slotIndices[occ];
      const installIndex =
        slotsPerInstall !== undefined && slotsPerInstall > 0
          ? Math.floor(occ / slotsPerInstall)
          : candidates.length;
      const weapon =
        installIndex < candidates.length ? candidates[installIndex] : undefined;
      result.set(slotIndex, {
        slotIndex,
        weapon,
        ambiguous: weapon === undefined,
        candidateIds,
      });
    }
  }

  return result;
}

function singularSlotsPerInstall(
  weapon: IWeapon,
  slotText: string,
  options: IWeaponCriticalSlotBindingOptions,
): number | undefined {
  if (options.slotsPerInstall !== undefined) return options.slotsPerInstall;
  const catalogSlots = catalogCriticalSlotsForWeapon(weapon, slotText);
  if (catalogSlots === undefined) return undefined;
  return options.isSuperHeavy === true
    ? Math.ceil(catalogSlots / 2)
    : catalogSlots;
}

/**
 * Pure, deterministic singular critical-slot weapon resolution.
 * Refuses to guess among multiple same-location candidate mounts unless an
 * explicit valid `occurrenceIndex` is supplied.
 */
export function resolveSingularCriticalSlotWeaponBinding(
  slotText: string,
  sourceLocation: string,
  aiWeapons: readonly IWeapon[],
  options?: IWeaponCriticalSlotBindingOptions,
): ICriticalSlotWeaponResolution | undefined {
  const candidates = matchingWeaponsForCriticalSlot(
    slotText,
    sourceLocation,
    aiWeapons,
  );
  if (candidates.length === 0) return undefined;

  const candidateIds = candidates.map((weapon) => weapon.id);
  if (candidates.length === 1) {
    return { weapon: candidates[0], ambiguous: false, candidateIds };
  }

  const occ = options?.occurrenceIndex;
  if (!options || occ === undefined || !Number.isInteger(occ) || occ < 0) {
    return { weapon: undefined, ambiguous: true, candidateIds };
  }

  const slotsPerInstall = singularSlotsPerInstall(
    candidates[0],
    slotText,
    options,
  );
  if (
    slotsPerInstall === undefined ||
    !Number.isInteger(slotsPerInstall) ||
    slotsPerInstall <= 0
  ) {
    return { weapon: undefined, ambiguous: true, candidateIds };
  }

  const installIndex = Math.floor(occ / slotsPerInstall);
  const weapon =
    installIndex < candidates.length ? candidates[installIndex] : undefined;
  return { weapon, ambiguous: weapon === undefined, candidateIds };
}

/**
 * Pure, deterministic singular weapon lookup for
 * `UnitHydrationCriticalSlotSupport.weaponForCriticalSlot`.
 */
export function resolveWeaponForCriticalSlot(
  slotText: string,
  sourceLocation: string,
  aiWeapons: readonly IWeapon[],
  options?: IWeaponCriticalSlotBindingOptions,
): IWeapon | undefined {
  return resolveSingularCriticalSlotWeaponBinding(
    slotText,
    sourceLocation,
    aiWeapons,
    options,
  )?.weapon;
}
