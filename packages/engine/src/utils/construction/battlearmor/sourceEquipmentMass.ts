/**
 * Pinned Battle Armor BLK equipment identity and tonnage resolution.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `BLKBattleArmorFile.java:203-209,255-260` (tech-base lookup and prefix fallback)
 * - `Mounted.java:729-747` (`:DWP` 0.75x, `:SSWM` Clan 0.4x / IS 0.5x via `RoundWeight.STANDARD`)
 * - `MiscType.java:673-683,844-848,11993-12002,12207-12230`
 * - `TestBattleArmor.java:1188-1215` (excluded structure/armor/heat-sink misc flags)
 */

import {
  roundWeightToNearestKg,
  ceilComponentTons,
} from '@/utils/physical/weightUtils';

import type { EquipmentCatalogEntry } from '../equipmentBV/types';

import { isVariableCatalogWeight } from '../catalogWeight';
import { isAmmunitionEquipmentId } from '../equipmentBV/catalogLoader';
import {
  AMMUNITION_CATALOG_FILES,
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
  techRouteId,
} from '../equipmentBVCatalogData';
import { getAmmunitionEntry, getEquipmentEntry } from '../equipmentBVResolver';
import {
  BA_NEURAL_INTERFACE,
  isBattleArmorNeuralInterface,
  baAmmoPool,
  getBAAmmoKgPerShot,
} from './battleArmorMounts';
import {
  type BAMountKind,
  type BAMountResolutionResult,
  type ParsedBAMountLine,
} from './sourceEquipment';

const WEAPON_CATALOG_IDS = new Set<string>(
  WEAPON_CATALOG_FILES.flatMap((file) => file.items ?? [])
    .map((item) => item.id)
    .filter((id): id is string => typeof id === 'string'),
);
const MISC_CATALOG_IDS = new Set<string>(
  [...MISCELLANEOUS_CATALOG_FILES, ...ELECTRONICS_CATALOG_FILES]
    .flatMap((file) => file.items ?? [])
    .map((item) => item.id)
    .filter((id): id is string => typeof id === 'string'),
);
const AMMO_CATALOG_IDS = new Set<string>(
  AMMUNITION_CATALOG_FILES.flatMap((file) => file.items ?? [])
    .map((item) => item.id)
    .filter((id): id is string => typeof id === 'string'),
);

// MiscType.java:673-683: BA Mechanical Jump Booster mass (tons) by weight class 0..4.
const MECHANICAL_JUMP_BOOSTER_TONS = [0.05, 0.05, 0.1, 0.25, 0.5] as const;

const BA_MYOMER_BOOSTER_ALIASES = new Set([
  'clbamyomerbooster',
  'clbamb',
  'bamyomerbooster',
]);
const BA_DWP_ALIASES = new Set([
  'isdetachableweaponpack',
  'cldetachableweaponpack',
]);
const BA_MECHANICAL_JUMP_BOOSTER_IDS = new Set([
  'bamechanicaljumpbooster-registry',
  'mechanical-jump-booster-ba',
]);
const BA_CARGO_LIFTER_IDS = new Set([
  'bacargolifter-registry',
  'ba-manipulators-cargo-lifter',
]);
const BA_MISSION_STORAGE_IDS = new Set(['mission-equipment-storage']);

// TestBattleArmor.java:1188-1215 skips heat sinks and armor/structure MiscTypes.
const EXCLUDED_MISC_PATTERN =
  /^(?:is|clan)?-?(?:single|double|prototype-double)?-?heat-?sink|endo-?steel|endo-?composite/i;

// BA rocket launchers, OS launchers, Taser, and Pop-Up Mine Launcher carry F_ONE_SHOT.
const BA_ONE_SHOT_PATTERN =
  /(?:OS|\(OS\))$|^(?:IS|CL)?BA(?:RL[1-5]|RocketLauncher[1-5]|Taser|PopUpMine|MineLauncher)/i;

function classifyCatalogEntry(
  entry: EquipmentCatalogEntry,
  preferAmmo: boolean,
): BAMountKind {
  if (preferAmmo && AMMO_CATALOG_IDS.has(entry.id)) return 'ammo';
  if (WEAPON_CATALOG_IDS.has(entry.id)) return 'weapon';
  if (MISC_CATALOG_IDS.has(entry.id)) return 'misc';
  if (AMMO_CATALOG_IDS.has(entry.id)) return 'ammo';
  if (
    ['Ballistic', 'Energy', 'Missile', 'Physical', 'Artillery'].includes(
      entry.category,
    )
  ) {
    return 'weapon';
  }
  if (entry.category === 'Ammunition') return 'ammo';
  return 'misc';
}

function lookupCatalogCandidate(
  candidate: string,
  isClan: boolean,
  isMixedTech: boolean,
  preferAmmo: boolean,
): { entry: EquipmentCatalogEntry; kind: BAMountKind } | undefined {
  if (!isMixedTech) {
    const routed = techRouteId(candidate, isClan);
    if (routed) {
      const routedEntry = preferAmmo
        ? (getAmmunitionEntry(routed) ?? getEquipmentEntry(routed))
        : getEquipmentEntry(routed);
      if (routedEntry) {
        return {
          entry: routedEntry,
          kind: classifyCatalogEntry(routedEntry, preferAmmo),
        };
      }
    }
  }

  if (preferAmmo) {
    const ammo = getAmmunitionEntry(candidate);
    if (ammo) return { entry: ammo, kind: 'ammo' };
  }

  const entry = getEquipmentEntry(candidate);
  if (entry) {
    return { entry, kind: classifyCatalogEntry(entry, preferAmmo) };
  }

  const ammoFallback = getAmmunitionEntry(candidate);
  if (ammoFallback) return { entry: ammoFallback, kind: 'ammo' };

  return undefined;
}

function applyMountedModifier(
  baseTonnage: number,
  parsed: ParsedBAMountLine,
  isClanChassis: boolean,
): number {
  if (parsed.dwpMounted)
    return ceilComponentTons(baseTonnage * 0.75, 'kilogram');
  if (parsed.sswMounted) {
    return ceilComponentTons(
      baseTonnage * (isClanChassis ? 0.4 : 0.5),
      'kilogram',
    );
  }
  return baseTonnage;
}

/** What a mount line needs to know about its suit. */
export interface BAMountContext {
  readonly weightClass: number;
  readonly isClanChassis: boolean;
  readonly isMixedTech: boolean;
  readonly fallbackPrefix: 'Clan ' | 'IS ';
}

/** Resolve one parsed BLK mount line to its pinned Java kind and tonnage. */
export function resolveBattleArmorMount(
  parsed: ParsedBAMountLine,
  context: BAMountContext,
): BAMountResolutionResult {
  if (parsed.parseError) {
    return { ok: false, reason: parsed.parseError, parsed };
  }

  const lowerName = parsed.equipName.toLowerCase();

  // Pinned Java aliases whose catalog stubs are variable-weight or unmapped.
  if (isBattleArmorNeuralInterface(parsed.equipName)) {
    return {
      ok: true,
      mount: {
        parsed,
        kind: 'misc',
        catalogId: BA_NEURAL_INTERFACE.internalName.toLowerCase(),
        tonnage: applyMountedModifier(
          BA_NEURAL_INTERFACE.massTons,
          parsed,
          context.isClanChassis,
        ),
        excludedMisc: false,
        isOneShotWeapon: false,
      },
    };
  }
  if (BA_MYOMER_BOOSTER_ALIASES.has(lowerName)) {
    return {
      ok: true,
      mount: {
        parsed,
        kind: 'misc',
        catalogId: 'clbamyomerbooster-registry',
        tonnage: applyMountedModifier(0.25 / 3, parsed, context.isClanChassis),
        excludedMisc: false,
        isOneShotWeapon: false,
      },
    };
  }
  if (BA_DWP_ALIASES.has(lowerName)) {
    return {
      ok: true,
      mount: {
        parsed,
        kind: 'misc',
        catalogId: 'detachable-weapon-pack',
        tonnage: 0,
        excludedMisc: false,
        isOneShotWeapon: false,
      },
    };
  }

  const preferAmmo =
    parsed.shots !== undefined || isAmmunitionEquipmentId(parsed.equipName);

  const found =
    lookupCatalogCandidate(
      parsed.equipName,
      context.isClanChassis,
      context.isMixedTech,
      preferAmmo,
    ) ??
    lookupCatalogCandidate(
      `${context.fallbackPrefix}${parsed.equipName}`,
      context.isClanChassis,
      context.isMixedTech,
      preferAmmo,
    );

  if (!found) {
    return {
      ok: false,
      reason: `${parsed.rawLine}: unresolved Battle Armor equipment "${parsed.equipName}"`,
      parsed,
    };
  }

  const { entry, kind } = found;

  if (kind === 'ammo') {
    const kgPerShot = getBAAmmoKgPerShot(entry.id);
    if (kgPerShot === undefined || !Number.isFinite(kgPerShot)) {
      return {
        ok: false,
        reason: `${parsed.rawLine}: missing kgPerShot for BA ammo "${entry.id}"`,
        parsed,
      };
    }
    if (parsed.shots === undefined || parsed.shots < 0) {
      return {
        ok: false,
        reason: `${parsed.rawLine}: missing or invalid :Shots<n># count for BA ammo`,
        parsed,
      };
    }
    const pool = baAmmoPool(parsed.equipName);
    if (parsed.dwpMounted && !pool) {
      return {
        ok: false,
        reason: `${parsed.rawLine}: unresolved ammo pool for :DWP ammo link`,
        parsed,
      };
    }
    return {
      ok: true,
      mount: {
        parsed,
        kind: 'ammo',
        catalogId: entry.id,
        tonnage: (kgPerShot * parsed.shots) / 1000,
        excludedMisc: false,
        isOneShotWeapon: false,
        ammoPool: pool,
      },
    };
  }

  if (kind === 'misc') {
    let baseTonnage: number | undefined;
    if (BA_MECHANICAL_JUMP_BOOSTER_IDS.has(entry.id)) {
      baseTonnage = MECHANICAL_JUMP_BOOSTER_TONS[context.weightClass];
    } else if (BA_CARGO_LIFTER_IDS.has(entry.id)) {
      if (!parsed.hasExplicitSize && /\(\s*\d/.test(parsed.equipName)) {
        return {
          ok: false,
          reason: `${parsed.rawLine}: unsupported legacy parenthesized size on BACargoLifter`,
          parsed,
        };
      }
      baseTonnage = 0.03 * Math.ceil(parsed.size * 2);
    } else if (BA_MISSION_STORAGE_IDS.has(entry.id)) {
      if (!parsed.hasExplicitSize && /\(\s*\d/.test(parsed.equipName)) {
        return {
          ok: false,
          reason: `${parsed.rawLine}: unsupported legacy parenthesized size on Mission Equipment Storage`,
          parsed,
        };
      }
      baseTonnage = roundWeightToNearestKg(parsed.size / 1000);
    } else if (isVariableCatalogWeight(entry)) {
      return {
        ok: false,
        reason: `${parsed.rawLine}: unsupported variable-weight BA misc "${entry.id}"`,
        parsed,
      };
    } else if (
      entry.weight !== undefined &&
      Number.isFinite(entry.weight) &&
      entry.weight >= 0
    ) {
      baseTonnage = entry.weight;
    }

    if (baseTonnage === undefined) {
      return {
        ok: false,
        reason: `${parsed.rawLine}: missing finite weight for BA misc "${entry.id}"`,
        parsed,
      };
    }

    return {
      ok: true,
      mount: {
        parsed,
        kind: 'misc',
        catalogId: entry.id,
        tonnage: applyMountedModifier(
          baseTonnage,
          parsed,
          context.isClanChassis,
        ),
        excludedMisc: EXCLUDED_MISC_PATTERN.test(entry.id),
        isOneShotWeapon: false,
      },
    };
  }

  if (isVariableCatalogWeight(entry)) {
    return {
      ok: false,
      reason: `${parsed.rawLine}: unsupported variable-weight BA weapon "${entry.id}"`,
      parsed,
    };
  }
  if (
    entry.weight === undefined ||
    !Number.isFinite(entry.weight) ||
    entry.weight < 0
  ) {
    return {
      ok: false,
      reason: `${parsed.rawLine}: missing finite weight for BA weapon "${entry.id}"`,
      parsed,
    };
  }

  return {
    ok: true,
    mount: {
      parsed,
      kind: 'weapon',
      catalogId: entry.id,
      tonnage: applyMountedModifier(
        entry.weight,
        parsed,
        context.isClanChassis,
      ),
      excludedMisc: false,
      isOneShotWeapon: BA_ONE_SHOT_PATTERN.test(parsed.equipName),
      ammoPool: baAmmoPool(parsed.equipName),
    },
  };
}
