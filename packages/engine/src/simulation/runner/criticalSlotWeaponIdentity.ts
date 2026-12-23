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

import { FiringArc } from '@/types/gameplay';
import { WEAPON_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';

import type { IWeapon } from '../ai/types';

import {
  normalizeCriticalSlotText,
  normalizeEquipmentLocation,
  normalizedWithoutTechPrefix,
  runtimeWeaponCatalogId,
  stripCriticalSlotRearMarker,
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

interface ICatalogWeaponSlotIndex {
  readonly exactId: ReadonlyMap<string, number>;
  readonly exactName: ReadonlyMap<string, number>;
  readonly unprefixed: ReadonlyMap<string, number | 'ambiguous'>;
}

const REAR_SLOT_MARKER_REGEX = /\s*\(r\)\s*$/i;
const TRAILING_SLOT_TAG_REGEX = /\s*\((?:omnipod|armored|split)\)\s*$/i;

let cachedCatalogWeaponSlotIndex: ICatalogWeaponSlotIndex | undefined;

function stripSlotTagMarkers(slotText: string): string {
  let cleaned = slotText.trim();
  let previous = '';
  while (cleaned !== previous) {
    previous = cleaned;
    cleaned = stripCriticalSlotRearMarker(
      cleaned.replace(TRAILING_SLOT_TAG_REGEX, '').trim(),
    );
  }
  return cleaned;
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
  return weaponCriticalSlotAliases(weapon).some(
    (alias) => alias === normalized || alias === normalizedWithoutPrefix,
  );
}

function recordUnprefixedSlotCount(
  map: Map<string, number | 'ambiguous'>,
  key: string,
  slots: number,
): void {
  if (key.length === 0) return;
  const existing = map.get(key);
  if (existing === undefined) map.set(key, slots);
  else if (existing !== slots) map.set(key, 'ambiguous');
}

function catalogWeaponSlotIndex(): ICatalogWeaponSlotIndex {
  if (cachedCatalogWeaponSlotIndex) return cachedCatalogWeaponSlotIndex;

  const exactId = new Map<string, number>();
  const exactName = new Map<string, number>();
  const unprefixed = new Map<string, number | 'ambiguous'>();

  for (const file of WEAPON_CATALOG_FILES) {
    for (const raw of file.items ?? []) {
      const { criticalSlots, id, name, techBase } = raw;
      if (
        typeof id !== 'string' ||
        typeof criticalSlots !== 'number' ||
        !Number.isInteger(criticalSlots) ||
        criticalSlots <= 0
      ) {
        continue;
      }

      if (!exactId.has(id)) exactId.set(id, criticalSlots);
      const normId = normalizeCriticalSlotText(id);
      if (normId.length > 0 && !exactId.has(normId)) {
        exactId.set(normId, criticalSlots);
      }
      if (normId.startsWith('clan')) {
        const clAlias = `cl${normId.slice(4)}`;
        if (!exactId.has(clAlias)) exactId.set(clAlias, criticalSlots);
      }
      if (techBase === 'INNER_SPHERE' && !normId.startsWith('is')) {
        const isAlias = `is${normId}`;
        if (!exactId.has(isAlias)) exactId.set(isAlias, criticalSlots);
      }
      recordUnprefixedSlotCount(
        unprefixed,
        normalizedWithoutTechPrefix(normId),
        criticalSlots,
      );

      if (typeof name === 'string' && name.length > 0) {
        if (!exactName.has(name)) exactName.set(name, criticalSlots);
        const normName = normalizeCriticalSlotText(name);
        if (normName.length > 0 && !exactName.has(normName)) {
          exactName.set(normName, criticalSlots);
        }
        recordUnprefixedSlotCount(
          unprefixed,
          normalizedWithoutTechPrefix(normName),
          criticalSlots,
        );
      }
    }
  }

  cachedCatalogWeaponSlotIndex = { exactId, exactName, unprefixed };
  return cachedCatalogWeaponSlotIndex;
}

export function catalogCriticalSlotsForSlotText(
  slotText: string,
): number | undefined {
  const index = catalogWeaponSlotIndex();
  const stripped = stripSlotTagMarkers(slotText);
  const norm = normalizeCriticalSlotText(stripped);
  return (
    index.exactId.get(norm) ??
    index.exactName.get(stripped) ??
    index.exactName.get(norm)
  );
}

/**
 * Resolve catalog critical-slot count for a hydrated weapon mount without
 * guessing when unknown or tech-ambiguous (e.g. IS vs Clan ER PPC).
 */
export function catalogCriticalSlotsForWeapon(
  weapon: Pick<IWeapon, 'id' | 'name'>,
  slotText?: string,
): number | undefined {
  if (slotText !== undefined) {
    const slotMatch = catalogCriticalSlotsForSlotText(slotText);
    if (slotMatch !== undefined) return slotMatch;
  }

  const index = catalogWeaponSlotIndex();
  const baseId = runtimeWeaponCatalogId(weapon.id);
  const normBaseId = normalizeCriticalSlotText(baseId);
  const normName = normalizeCriticalSlotText(weapon.name);
  const exactMatch =
    index.exactId.get(baseId) ??
    index.exactId.get(normBaseId) ??
    index.exactName.get(weapon.name) ??
    index.exactName.get(normName);
  if (exactMatch !== undefined) return exactMatch;

  const unprefixedId = index.unprefixed.get(
    normalizedWithoutTechPrefix(normBaseId),
  );
  if (typeof unprefixedId === 'number') return unprefixedId;
  const unprefixedName = index.unprefixed.get(
    normalizedWithoutTechPrefix(normName),
  );
  return typeof unprefixedName === 'number' ? unprefixedName : undefined;
}

export function matchingWeaponsForCriticalSlot(
  slotText: string,
  sourceLocation: string,
  aiWeapons: readonly IWeapon[],
): readonly IWeapon[] {
  const matches = aiWeapons.filter((weapon) =>
    criticalSlotMatchesWeapon(slotText, weapon, sourceLocation),
  );
  if (matches.length <= 1) return matches;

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
  const catalogSlots = catalogCriticalSlotsForWeapon(weapon, slotText);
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
  const rawCatalogSlots = catalogCriticalSlotsForWeapon(
    weapon,
    representativeSlotText,
  );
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
