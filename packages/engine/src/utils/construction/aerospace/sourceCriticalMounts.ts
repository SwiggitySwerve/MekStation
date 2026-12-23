/**
 * Located and `<slotless_equipment>` mount extraction for pinned
 * `TestAero.showCorrectCritical` (`BLKAeroSpaceFighterFile.java:201-215`,
 * `BLKConvFighterFile.java:157-177`, `BLKFile.java:404-482`,
 * `MiscType.java:1071-1312`, pin `48fcb2f64`).
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { parseBlkLineList } from '@/services/conversion/BlkParserService.helpers';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import { stripBlkSlotlessEquipmentLine } from '@/utils/validation/failedEquipmentBlkSyntax';
import { blkLoaderSupportsSlotlessEquipment } from '@/utils/validation/failedEquipmentPolicy';

import type { EquipmentCatalogEntry } from '../equipmentBV/types';
import type { AerospacePayloadMount } from './aerospacePayloadTypes';
import type {
  AeroCriticalAmmoMount,
  AeroCriticalMiscMount,
  AeroCriticalWeaponMount,
} from './sourceCriticalAmmo';
import type { AerospaceFighterChassisFamily } from './sourceFamily';

import {
  isExcludedTestEntityMiscEquip,
  isNativeMegaMekWeaponMount,
} from '../catalogWeight';
import {
  isAmmunitionEquipmentId,
  loadEquipmentCatalog,
} from '../equipmentBV/catalogLoader';
import { nativeOneShotAmmoMounts } from '../equipmentBV/nativeOneShotAmmoMounts';
import { targetingComputerTonnage } from '../targetingComputerMass';
import { isClanCaseSourceId } from '../vehicle/equipmentMounts';
import {
  hasKnownChassisTechBase,
  lookupAerospaceEquipmentEntry,
  resolveAerospaceAmmoMount,
} from './aerospacePayloadLookup';
import {
  canonicalizeAerospaceArc,
  isAerospaceCargoMisc,
  parseAerospaceBlkMountLine,
} from './aerospacePayloadTokens';
import { isTargetingComputerEntry } from './aerospaceVariableMass';
import { resolveAeroAmmoGroup } from './sourceCriticalAmmo';

/** Exact `Aero.java:86-93, 147` location load order in `BLKAeroSpaceFighterFile`/`BLKConvFighterFile`. */
const FIGHTER_CANONICAL_LOCATIONS: readonly string[] = [
  'Nose',
  'Left Wing',
  'Right Wing',
  'Aft',
  'Wings',
  'Fuselage',
];

const BLUE_SHIELD_EQUIPMENT_ID = 'blue-shield-particle-field-damper';

/**
 * `MiscType.java:1090-1097`: Aero armor placeholders that take 0 critical slots
 * even if referenced in `<slotless_equipment>`.
 */
const ZERO_SLOT_AERO_ARMOR_MISC_IDS: ReadonlySet<string> = new Set([
  'reactive-armor',
  'is-reflective-registry',
  'clan-reflective-registry',
  'clan-ferro-lamellor-registry',
]);

const ZERO_SLOT_AERO_ARMOR_PATTERN =
  /^(?:is|clan)-?(?:reactive|reflective|ferro-?lamellor|anti-penetrative|ballistic-reinforced)(?:-registry)?$/i;

function isZeroSlotAeroArmorMisc(id: string): boolean {
  return (
    ZERO_SLOT_AERO_ARMOR_MISC_IDS.has(id) ||
    ZERO_SLOT_AERO_ARMOR_PATTERN.test(id)
  );
}

function getLocationLines(
  equipmentByLocation: Readonly<Record<string, readonly string[]>>,
  canonicalLocation: string,
): readonly string[] {
  const target = canonicalLocation.toLowerCase();
  const lines: string[] = [];
  for (const [key, value] of Object.entries(equipmentByLocation)) {
    const normalized = key
      .trim()
      .replace(/\s+equipment$/i, '')
      .toLowerCase();
    if (normalized === target) {
      lines.push(...value);
    }
  }
  return lines;
}

export interface CollectedLocatedMounts {
  readonly weapons: readonly AeroCriticalWeaponMount[];
  readonly miscMounts: readonly AeroCriticalMiscMount[];
  readonly ammoMounts: readonly AeroCriticalAmmoMount[];
  readonly hasBlueShield: boolean;
  readonly targetingComputerBasisTons: number;
  readonly unresolved: readonly string[];
}

export function collectFromPrecomputedPayload(
  mounts: readonly AerospacePayloadMount[],
  targetingComputerBasisTons: number,
): CollectedLocatedMounts {
  const catalog = loadEquipmentCatalog();
  const byArc = new Map<string, AerospacePayloadMount[]>();
  for (const mount of mounts) {
    const list = byArc.get(mount.arc);
    if (list) list.push(mount);
    else byArc.set(mount.arc, [mount]);
  }

  const weapons: AeroCriticalWeaponMount[] = [];
  const miscMounts: AeroCriticalMiscMount[] = [];
  const ammoMounts: AeroCriticalAmmoMount[] = [];
  let hasBlueShield = false;

  for (const loc of FIGHTER_CANONICAL_LOCATIONS) {
    for (const mount of byArc.get(loc) ?? []) {
      if (mount.kind === 'weapon') {
        weapons.push({
          arc: mount.arc,
          equipmentId: mount.equipmentId,
          lookupToken: mount.lookupToken,
          name: mount.name,
          entry: catalog.get(mount.equipmentId),
        });
      } else if (mount.kind === 'ammo') {
        ammoMounts.push({
          equipmentId: mount.equipmentId,
          lookupToken: mount.lookupToken,
          name: mount.name,
          usable: mount.ammoShots === undefined || mount.ammoShots > 0,
        });
      } else if (mount.kind === 'misc') {
        if (mount.equipmentId === BLUE_SHIELD_EQUIPMENT_ID) {
          hasBlueShield = true;
        }
        miscMounts.push({
          arc: mount.arc,
          equipmentId: mount.equipmentId,
          lookupToken: mount.lookupToken,
        });
      }
    }
  }

  return {
    weapons,
    miscMounts,
    ammoMounts,
    hasBlueShield,
    targetingComputerBasisTons,
    unresolved: [],
  };
}

/**
 * Fallback located-mount collector reusing `aerospacePayloadTokens` /
 * `aerospacePayloadLookup` when `computeAerospacePayload` was unavailable due
 * to an unrelated diagnostic (e.g. an unknown misc item or missing tonnage).
 */
export function collectLocatedMountsFallback(
  document: IBlkDocument,
  family: AerospaceFighterChassisFamily,
): CollectedLocatedMounts {
  const clanChassis = isClanSourceChassis(document.type);
  const chassisTechKnown = hasKnownChassisTechBase(document.type);
  const weapons: AeroCriticalWeaponMount[] = [];
  const miscMounts: AeroCriticalMiscMount[] = [];
  const ammoMounts: AeroCriticalAmmoMount[] = [];
  const unresolved: string[] = [];
  let hasBlueShield = false;

  for (const loc of FIGHTER_CANONICAL_LOCATIONS) {
    const lines = getLocationLines(document.equipmentByLocation, loc);
    for (const rawLine of lines) {
      const parsed = parseAerospaceBlkMountLine(rawLine);
      if (!parsed || !parsed.ok) continue;
      const arc = canonicalizeAerospaceArc(
        loc,
        family,
        false,
        parsed.isRearMounted,
      );
      if (!arc) continue;

      const isAmmo =
        parsed.ammoShots !== undefined ||
        isAmmunitionEquipmentId(parsed.lookupToken);
      if (isAmmo) {
        const ammo = resolveAerospaceAmmoMount(
          parsed.lookupToken,
          parsed.ammoShots,
          'TestAero',
        );
        if (!ammo.ok) {
          unresolved.push(parsed.lookupToken);
          continue;
        }
        if (ammo.kind === 'ammo') {
          ammoMounts.push({
            equipmentId: ammo.entry.id,
            lookupToken: parsed.lookupToken,
            name: ammo.entry.name,
            usable: parsed.ammoShots === undefined || parsed.ammoShots > 0,
          });
        }
        continue;
      }

      const resolved = lookupAerospaceEquipmentEntry(
        parsed.lookupToken,
        clanChassis,
        chassisTechKnown,
      );
      if (!resolved.ok) {
        unresolved.push(parsed.lookupToken);
        continue;
      }
      const entry = resolved.entry;
      if (isExcludedTestEntityMiscEquip(entry)) continue;

      if (isNativeMegaMekWeaponMount(entry)) {
        weapons.push({
          arc,
          equipmentId: entry.id,
          lookupToken: parsed.lookupToken,
          name: entry.name,
          entry,
        });
      } else {
        if (entry.id === BLUE_SHIELD_EQUIPMENT_ID) {
          hasBlueShield = true;
        }
        miscMounts.push({
          arc,
          equipmentId: entry.id,
          lookupToken: parsed.lookupToken,
        });
      }
    }
  }

  return {
    weapons,
    miscMounts,
    ammoMounts,
    hasBlueShield,
    targetingComputerBasisTons: 0,
    unresolved,
  };
}

/**
 * Resolve `Mounted.getNumCriticalSlots()` on `Aero` (`MiscType.java:1071-1312`).
 * Returns `undefined` when local catalog lacks critical-slot metadata.
 */
export function resolveAeroSlotlessCriticalSlots(
  entry: EquipmentCatalogEntry,
  lookupToken: string,
  isAmmo: boolean,
  isClan: boolean,
  targetingComputerBasisTons: number,
): number | undefined {
  if (isAmmo) {
    return entry.criticalSlots ?? 1;
  }
  // MiscType.createCLCASE: Clan CASE has criticalSlots = 0 (IS CASE has 1).
  if (entry.id === 'case' && isClanCaseSourceId(lookupToken)) return 0;
  // MiscType.java:1090-1097: Aero armor placeholders take 0 slots.
  if (isZeroSlotAeroArmorMisc(entry.id)) return 0;
  // MiscType.java:1301-1304: F_CARGO on Aero takes 0 slots.
  if (isAerospaceCargoMisc(entry.id)) return 0;
  // MiscType.java:1276-1278: Blue Shield on Aero takes 4 slots.
  if (entry.id === BLUE_SHIELD_EQUIPMENT_ID) return 4;
  // MiscType.java:614-616,1098-1102; RoundWeight.java:59-60,119-121 (48fcb2f64):
  // Targeting Computer slots match its gram-truncated whole-ton weight.
  // (MiscType.java:1102 uses raw Math.ceil without RoundWeight.truncate; we reuse
  // the shared gram-truncated owner so exact multiples do not overshoot by +1 slot.)
  if (isTargetingComputerEntry(entry)) {
    return targetingComputerTonnage(targetingComputerBasisTons, isClan);
  }
  return entry.criticalSlots;
}

export interface SlotlessEvaluationResult {
  readonly unallocatedNames: readonly string[];
  readonly unallocatedIds: readonly string[];
  readonly slotlessAmmo: readonly AeroCriticalAmmoMount[];
  readonly hasBlueShield: boolean;
  readonly unresolved: readonly string[];
  readonly gaps: readonly string[];
}

/**
 * Evaluate `<slotless_equipment>` per `BLKFile.loadSlotlessEquipment`
 * (`BLKFile.java:404-482`) and `TestAero.checkCriticalSlotsForEquipment`
 * (`TestAero.java:649-657, 671-678`).
 */
export function evaluateSlotlessEquipment(
  document: IBlkDocument,
  locatedWeapons: readonly AeroCriticalWeaponMount[],
  targetingComputerBasisTons: number,
): SlotlessEvaluationResult {
  if (!blkLoaderSupportsSlotlessEquipment(document)) {
    return {
      unallocatedNames: [],
      unallocatedIds: [],
      slotlessAmmo: [],
      hasBlueShield: false,
      unresolved: [],
      gaps: [],
    };
  }
  const slotlessLines = parseBlkLineList(document.rawTags?.slotless_equipment);
  if (!slotlessLines || slotlessLines.length === 0) {
    return {
      unallocatedNames: [],
      unallocatedIds: [],
      slotlessAmmo: [],
      hasBlueShield: false,
      unresolved: [],
      gaps: [],
    };
  }

  // BLKFile.java:414-421: auto-created one-shot ammo budget from located weapons.
  const autoCreatedAmmoBudget = new Map<string, number>();
  for (const weapon of locatedWeapons) {
    const count = nativeOneShotAmmoMounts[weapon.equipmentId];
    if (!count) continue;
    const group = resolveAeroAmmoGroup(
      weapon.equipmentId,
      weapon.lookupToken,
      weapon.entry,
    );
    if (!group) continue;
    autoCreatedAmmoBudget.set(
      group,
      (autoCreatedAmmoBudget.get(group) ?? 0) + count,
    );
  }

  const clanChassis = isClanSourceChassis(document.type);
  const chassisTechKnown = hasKnownChassisTechBase(document.type);
  const unallocatedNames: string[] = [];
  const unallocatedIds: string[] = [];
  const slotlessAmmo: AeroCriticalAmmoMount[] = [];
  const unresolved: string[] = [];
  const gaps: string[] = [];
  let hasBlueShield = false;

  for (const rawLine of slotlessLines) {
    const stripped = stripBlkSlotlessEquipmentLine(rawLine);
    if (stripped.skip || !stripped.equipName.trim()) continue;
    const lookupToken = stripped.equipName.trim();

    const isAmmo =
      stripped.hasAmmoCount || isAmmunitionEquipmentId(lookupToken);
    if (isAmmo) {
      const ammo = resolveAerospaceAmmoMount(
        lookupToken,
        undefined,
        'TestAero',
      );
      if (!ammo.ok) {
        unresolved.push(lookupToken);
        continue;
      }
      // BLKFile.java:460-467: skip ammo already auto-created by a one-shot weapon.
      const group = resolveAeroAmmoGroup(
        ammo.entry.id,
        lookupToken,
        ammo.entry,
      );
      if (group) {
        const remaining = autoCreatedAmmoBudget.get(group) ?? 0;
        if (remaining > 0) {
          autoCreatedAmmoBudget.set(group, remaining - 1);
          continue;
        }
      }
      if (ammo.kind === 'ammo') {
        slotlessAmmo.push({
          equipmentId: ammo.entry.id,
          lookupToken,
          name: ammo.entry.name,
          usable: true,
        });
      }
      const slots = resolveAeroSlotlessCriticalSlots(
        ammo.entry,
        lookupToken,
        true,
        clanChassis,
        targetingComputerBasisTons,
      );
      if (slots === undefined) {
        gaps.push(`Missing criticalSlots for slotless ammo "${lookupToken}"`);
      } else if (slots > 0) {
        unallocatedNames.push(lookupToken);
        unallocatedIds.push(ammo.entry.id);
      }
      continue;
    }

    const resolved = lookupAerospaceEquipmentEntry(
      lookupToken,
      clanChassis,
      chassisTechKnown,
    );
    if (!resolved.ok) {
      unresolved.push(lookupToken);
      continue;
    }
    const entry = resolved.entry;
    if (entry.id === BLUE_SHIELD_EQUIPMENT_ID) {
      hasBlueShield = true;
    }

    const slots = resolveAeroSlotlessCriticalSlots(
      entry,
      lookupToken,
      false,
      clanChassis,
      targetingComputerBasisTons,
    );
    if (slots === undefined) {
      gaps.push(
        `Missing criticalSlots for slotless equipment "${lookupToken}"`,
      );
    } else if (slots > 0) {
      unallocatedNames.push(lookupToken);
      unallocatedIds.push(entry.id);
    }
  }

  return {
    unallocatedNames,
    unallocatedIds,
    slotlessAmmo,
    hasBlueShield,
    unresolved,
    gaps,
  };
}
