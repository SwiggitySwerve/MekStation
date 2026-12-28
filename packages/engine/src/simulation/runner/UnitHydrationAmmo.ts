import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IAmmoSlotState } from '@/types/gameplay';
import type { AmmoMunition } from '@/types/gameplay/AmmoTypes';

import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';
import {
  extractWeaponTypeFromAmmoId,
  getNativeAmmoBVGroup,
  resolveNativeAmmoBin,
} from '@/utils/construction/battleValueAmmo';
import { isAmmunitionEquipmentId } from '@/utils/construction/equipmentBV/catalogLoader';
import { nativeOneShotAmmoMounts } from '@/utils/construction/equipmentBV/nativeOneShotAmmoMounts';
import { currentEquipmentId } from '@/utils/construction/equipmentBV/sourceLookupAliases';
import { AMMUNITION_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';
import { atmRound, lbxRoundType } from '@/utils/gameplay/ammoTracking/state';
import { selectedAmmoWeaponType } from '@/utils/gameplay/ammoTracking/weapons';
import { isPopUpMineLauncher } from '@/utils/gameplay/battlearmor/popUpMines';
import { parsePipeSeparatedCritEntry } from '@/utils/physical/criticalSlotUtils';

import type { AmmoLookup, ICatalogAmmoStats } from './UnitHydrationTypes';

import { buildAmmoLookupFromCatalogFiles } from './UnitHydrationCatalogLookup';
import {
  criticalSlotsFromFullUnit,
  equipmentEntriesFromFullUnit,
} from './UnitHydrationEquipment';
import { runnerCriticalLocationFromCatalogLocation } from './UnitHydrationLocations';
import { stripCriticalSlotRearMarker } from './UnitHydrationText';

const UNSUPPORTED_AMMO_RUNTIME_IDS = new Set(['rotaryac10', 'rotaryac20']);

/**
 * The slot's equipment name, without its (OMNIPOD), (ARMORED) and (R) marks.
 * (THB) is part of the name: those rounds are other ammunition than the
 * standard ones (AmmoType.java, createISTHBUltra2Ammo and its siblings).
 */
function slotEquipmentName(slotText: string): string {
  return stripCriticalSlotRearMarker(slotText)
    .replace(/\((?!thb\))[^)]*\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Whether the slot holds ammunition, by its exact name. MegaMek looks the name
 * up as it stands (MtfFile.java:1052, 48fcb2f64), so `CLStreakSRM6` is only
 * ever the launcher and `Clan Streak SRM 6 Ammo` only ever its ammunition.
 * A superheavy slot may name two bins, `X Ammo|X Ammo`.
 */
export function isAmmunitionCriticalSlot(slotText: string): boolean {
  return parsePipeSeparatedCritEntry(slotText).every((name) =>
    isAmmunitionEquipmentId(slotEquipmentName(name)),
  );
}

/**
 * What the bin's rounds are made to do: by their catalog record, or the guidance
 * of missiles by the bin's name.
 */
function binMunition(name: string, ammoId: string): AmmoMunition | undefined {
  if (/^ac-\d+-ap-ammo$/.test(ammoId)) return 'armor-piercing';
  if (/^ac-\d+-precision-ammo$/.test(ammoId)) return 'precision';
  if (/^ammo-(?:srm|mml)-.+-ax$/.test(ammoId)) return 'anti-armor';
  // Loose rounds, `srm-tandem-charge-ammo`, and those of one launcher size.
  const special =
    /^(?:clan-)?ammo-[ls]rm-\d+-(fragmentation|inferno|swarm|tandem-charge|thunder)$/.exec(
      ammoId,
    )?.[1] ?? /^[ls]rm-(fragmentation|tandem-charge)-ammo$/.exec(ammoId)?.[1];
  if (special) return special as AmmoMunition;
  if (/semi-?guided/i.test(name) || /^is-ammo-sg-mortar-/.test(ammoId))
    return 'semi-guided';
  const kind = /(artemis[ -]v|artemis|narc)-capable/i.exec(name)?.[1];
  return kind
    ? (`${kind.toLowerCase().replace(' ', '-')}-capable` as AmmoMunition)
    : undefined;
}

function ammoLookupCandidates(slotText: string): readonly string[] {
  const cleaned = slotEquipmentName(slotText)
    .replace(/\b(?:(?:artemis|narc)-capable|semi-?guided)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const candidates = new Set<string>([cleaned]);

  const addAmmoNameCandidates = (
    techLabel: string | undefined,
    rest: string,
  ) => {
    const restWithSpaces = rest.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    const restVariants = new Set<string>([rest.trim(), restWithSpaces]);
    for (const variant of Array.from(restVariants)) {
      if (!variant) continue;
      candidates.add(`${variant} Ammo`);
      if (techLabel) {
        candidates.add(`${techLabel} ${variant} Ammo`);
      }
    }
  };

  const techMatch = cleaned.match(/^(IS|CL|Clan)\s+Ammo\s+(.+)$/i);
  if (techMatch) {
    const tech = techMatch[1];
    const rest = techMatch[2];
    if (tech === undefined || rest === undefined) return Array.from(candidates);
    const techLabel = tech.toUpperCase() === 'CL' ? 'Clan' : tech;
    addAmmoNameCandidates(techLabel, rest);
  }

  const ammoFirstMatch = cleaned.match(/^Ammo\s+(.+)$/i);
  const ammoFirstRest = ammoFirstMatch?.[1];
  if (ammoFirstRest !== undefined) {
    addAmmoNameCandidates(undefined, ammoFirstRest);
  }

  return Array.from(candidates);
}

function weaponTypeFromAmmoId(ammoId: string): string {
  if (ammoId.startsWith('ammo-')) {
    return ammoId.slice('ammo-'.length);
  }
  if (ammoId.endsWith('-ammo')) {
    return ammoId.slice(0, -'-ammo'.length);
  }
  return ammoId;
}

/** An MML bin feeds one of the launcher's two modes, `mml-5-lrm`. */
function mmlAmmoWeaponType(ammoId: string): string | undefined {
  const mml = /mml-?(\d+)-(lrm|srm)/.exec(ammoId);
  return mml ? `mml-${mml[1]}-${mml[2]}` : undefined;
}

/** LB-X cluster rounds, which a slug is never fired from. */
function lbxClusterAmmoWeaponType(ammoId: string): string | undefined {
  const lbx = /lb-(\d+)-x-cluster(?!.*thb)/.exec(ammoId);
  return lbx ? lbxRoundType(Number(lbx[1]), 'cluster') : undefined;
}

/** An ATM bin that does not hold standard rounds keeps the id that says so. */
function atmAmmoWeaponType(ammoId: string): string | undefined {
  return atmRound({ weaponType: ammoId }) && ammoId;
}

function weaponTypeFromAmmoStats(ammo: ICatalogAmmoStats): string | undefined {
  // This explicit full-bin catalog row feeds both machine guns (IS and Clan),
  // so no single compatible id names its family. Its packaging suffix is not
  // part of the weapon family consumed in combat.
  if (ammo.id === 'ammo-mg-full') return 'machine-gun';
  const chosen =
    mmlAmmoWeaponType(ammo.id) ?? lbxClusterAmmoWeaponType(ammo.id);
  if (chosen) return chosen;
  if (ammo.compatibleWeaponIds.length === 1) {
    return ammo.compatibleWeaponIds[0];
  }
  if (UNSUPPORTED_AMMO_RUNTIME_IDS.has(ammo.id)) return undefined;
  return weaponTypeFromAmmoId(ammo.id);
}

/**
 * The ammunition id in a bin's name. Stored campaigns, repair tickets and battles
 * find a bin by its name, and the Clan light machine gun bins were named after
 * the Inner Sphere record before they had records of their own.
 */
function binNameOf(ammoId: string): string {
  return ammoId.replace(/^clan-(?=light-machine-gun-ammo-(?:full|half)$)/, '');
}

function ammoBinIdForCriticalSlot(
  sourceLocation: string,
  slotIndex: number,
  ammoId: string,
  bin: number,
): string | undefined {
  const runnerLocation =
    runnerCriticalLocationFromCatalogLocation(sourceLocation);
  return runnerLocation !== undefined
    ? `${runnerLocation}-${slotIndex}-${binNameOf(ammoId)}${bin > 0 ? `-${bin + 1}` : ''}`
    : undefined;
}

/** The bins one slot holds: none, one, or both of a superheavy pair, each a
 * full ton of its own (MtfFile.java:1044-1049 and 1130-1150, 48fcb2f64). */
export function ammoBinsForCriticalSlot(
  slotText: string,
  sourceLocation: string,
  slotIndex: number,
  ammoLookup: AmmoLookup,
): readonly {
  readonly binId: string;
  readonly ammo: ICatalogAmmoStats;
  readonly munition?: AmmoMunition;
}[] {
  return parsePipeSeparatedCritEntry(slotText).flatMap((name, bin) => {
    const ammo = ammoStatsForCriticalSlot(name, ammoLookup);
    const binId =
      ammo && ammoBinIdForCriticalSlot(sourceLocation, slotIndex, ammo.id, bin);
    return ammo && binId
      ? [{ binId, ammo, munition: binMunition(name, ammo.id) }]
      : [];
  });
}

export function ammoStatsForCriticalSlot(
  slotText: string,
  ammoLookup: AmmoLookup,
): ICatalogAmmoStats | null {
  if (!isAmmunitionCriticalSlot(slotText)) return null;
  for (const candidate of ammoLookupCandidates(slotText)) {
    const stats = ammoLookup(candidate);
    if (stats) return stats;
  }
  // Munition variants without a record of their own (Artemis V, torpedoes)
  // use the record construction weighs them with.
  const bin = resolveNativeAmmoBin(slotEquipmentName(slotText));
  return bin ? ammoLookup(bin.ammoId) : null;
}

let cachedCatalogAmmoLookup: AmmoLookup | undefined;

export function defaultCatalogAmmoLookup(): AmmoLookup {
  cachedCatalogAmmoLookup ??= buildAmmoLookupFromCatalogFiles(
    AMMUNITION_CATALOG_FILES as readonly { items?: readonly unknown[] }[],
  );
  return cachedCatalogAmmoLookup;
}

export function hydrateAmmoStateFromFullUnit(
  fullUnit: IFullUnit,
  ammoLookup: AmmoLookup = defaultCatalogAmmoLookup(),
): Record<string, IAmmoSlotState> | undefined {
  const nativeTypes: readonly string[] = [
    ...UNIT_DEFINITION_FAMILIES.vehicles.unitTypes,
    ...UNIT_DEFINITION_FAMILIES.aerospace.unitTypes,
    // Field guns.
    ...UNIT_DEFINITION_FAMILIES.infantry.unitTypes,
    ...UNIT_DEFINITION_FAMILIES.protomechs.unitTypes,
  ];
  if (nativeTypes.includes(fullUnit.unitType))
    return hydrateNativeAmmo(fullUnit, ammoLookup);
  const criticalSlots = criticalSlotsFromFullUnit(fullUnit);
  const ammoState: Record<string, IAmmoSlotState> = {};

  for (const [sourceLocation, sourceSlots] of Object.entries(criticalSlots)) {
    const runnerLocation =
      runnerCriticalLocationFromCatalogLocation(sourceLocation);
    if (runnerLocation === undefined) continue;

    for (let slotIndex = 0; slotIndex < sourceSlots.length; slotIndex++) {
      const slotText = sourceSlots[slotIndex];
      if (typeof slotText !== 'string') continue;
      for (const { binId, ammo, munition } of ammoBinsForCriticalSlot(
        slotText,
        sourceLocation,
        slotIndex,
        ammoLookup,
      )) {
        if (!Number.isFinite(ammo.shotsPerTon) || ammo.shotsPerTon <= 0)
          continue;
        const weaponType = weaponTypeFromAmmoStats(ammo);
        if (weaponType === undefined) continue;

        ammoState[binId] = {
          binId,
          weaponType,
          location: runnerLocation,
          remainingRounds: ammo.shotsPerTon,
          maxRounds: ammo.shotsPerTon,
          isExplosive: ammo.isExplosive,
          ...(munition && { munition }),
        };
      }
    }
  }

  return Object.keys(ammoState).length > 0 ? ammoState : undefined;
}

// Stored campaigns, repair tickets and battles find a bin by its name, and these
// launchers' bins were named after the catalog id that is now retired.
const BATTLE_ARMOR_ROCKETS = /-(isbarl\d)-(?:registry-)?\d+$/;

/**
 * The rounds that come with one-shot launchers. MegaMek gives each its own
 * ammunition at no location, one round and two for the Fusillade
 * (Entity.java:5117-5175, 48fcb2f64), so it cannot explode in a critical hit.
 * A squad's mine launcher holds one mine for each of its `troopers`.
 */
export function oneShotAmmoState(
  weapons: readonly {
    readonly id: string;
    readonly ammoWeaponType?: string;
    readonly isOneShot?: boolean;
  }[],
  troopers = 1,
): Record<string, IAmmoSlotState> {
  const state: Record<string, IAmmoSlotState> = {};
  const mounts = new Map<string, number>();
  for (const weapon of weapons) {
    const weaponType = selectedAmmoWeaponType(weapon);
    const listedRounds = Object.hasOwn(nativeOneShotAmmoMounts, weaponType)
      ? nativeOneShotAmmoMounts[weaponType]
      : undefined;
    if (listedRounds === undefined && !weapon.isOneShot) continue;
    const mount = (mounts.get(weaponType) ?? 0) + 1;
    mounts.set(weaponType, mount);
    const rocket = BATTLE_ARMOR_ROCKETS.exec(weapon.id)?.[1];
    const binId = `one-shot-${rocket ? `${rocket}-registry` : weaponType}-${mount}`;
    // An SRM, Streak or Narc one-shot that resolved to its ordinary launcher.
    const rounds = isPopUpMineLauncher(weaponType)
      ? troopers
      : (listedRounds ?? 1);
    state[binId] = {
      binId,
      weaponType,
      location: 'none',
      remainingRounds: rounds,
      maxRounds: rounds,
      isExplosive: false,
      weaponId: weapon.id,
    };
  }
  return state;
}

/**
 * A ProtoMech's ammunition is counted in shots, not tons, and its unit file
 * ends the name with that count, `Clan Ammo SRM-2 (10)`
 * (BLKProtoMekFile.java:198-229, 48fcb2f64).
 */
function countedRounds(mount: {
  readonly id: string;
  readonly name?: string;
}): { readonly id: string; readonly shots?: number } {
  const count = / \((\d+)\)$/.exec(mount.name ?? '')?.[1];
  const ending = `-${count}`;
  return count !== undefined && mount.id.endsWith(ending)
    ? { id: mount.id.slice(0, -ending.length), shots: Number(count) }
    : { id: mount.id };
}

/** One equipment occurrence is one physical bin; retain native location keys.
 */
function hydrateNativeAmmo(
  fullUnit: IFullUnit,
  ammoLookup: AmmoLookup,
): Record<string, IAmmoSlotState> | undefined {
  const state: Record<string, IAmmoSlotState> = {};
  equipmentEntriesFromFullUnit(fullUnit).forEach((mount, index) => {
    const bin = resolveNativeAmmoBin(mount.id, mount.name, mount.isAmmo);
    if (!bin) return;
    const ammo = ammoLookup(bin.ammoId);
    if (!ammo) return;
    const clan =
      /^cl(?!uster)/i.test(mount.id) ||
      (!/^is/i.test(mount.id) && fullUnit.techBase === 'CLAN');
    const { id, shots = bin.shots } = countedRounds(mount);
    const group = getNativeAmmoBVGroup(id);
    const compatible = ammo.compatibleWeaponIds.filter(
      (id) => !group || getNativeAmmoBVGroup(id) === group,
    );
    const fallback = extractWeaponTypeFromAmmoId(ammo.id);
    const weaponType =
      mmlAmmoWeaponType(ammo.id) ??
      lbxClusterAmmoWeaponType(ammo.id) ??
      atmAmmoWeaponType(ammo.id) ??
      (compatible.length === 1
        ? compatible[0]
        : (compatible.find((id) => id.startsWith('clan-') === clan) ??
          (clan ? `clan-${fallback}` : fallback)));
    if (!weaponType) return;
    // `isthumpercannonammo` must not feed the Thumper: keep the bin's own type.
    const ownType =
      group === undefined || getNativeAmmoBVGroup(weaponType) === group
        ? weaponType
        : id;
    const location = mount.location.toLowerCase();
    // A design saved with a retired id keeps the bin name its campaign holds.
    const named = currentEquipmentId(mount.id) === bin.ammoId;
    const binId = `${location}-${index}-${binNameOf(named ? mount.id : bin.ammoId)}`;
    const munition = binMunition(`${mount.id} ${mount.name ?? ''}`, ammo.id);
    state[binId] = {
      binId,
      weaponType: ownType,
      location,
      remainingRounds: shots,
      maxRounds: shots,
      isExplosive: ammo.isExplosive,
      ...(munition && { munition }),
    };
  });
  return Object.keys(state).length ? state : undefined;
}
