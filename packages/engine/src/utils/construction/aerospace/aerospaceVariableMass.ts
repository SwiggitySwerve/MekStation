import { TechBase, parseTechBase } from '@/types/enums/TechBase';
import { entryAt } from '@/utils/indexed';
import {
  ceilToHalfTon,
  isValidWeight,
  ceilComponentTons,
} from '@/utils/physical/weightUtils';

import {
  isNativeMegaMekWeaponMount,
  isVariableCatalogWeight,
} from '../catalogWeight';
import {
  isRoboticControlId,
  resolveRoboticControlWeight,
  type RoboticControlEntityKind,
} from '../roboticControl';
import { targetingComputerTonnage } from '../targetingComputerMass';
import {
  resolveVehicleVariableMass,
  type VehicleVariableMassItem,
} from '../vehicle/variableEquipmentMass';
import {
  isCapitalAerospaceFamily,
  getAerospaceVerifierFamily,
  type AerospaceChassisFamily,
} from './sourceFamily';

/**
 * Detects both legacy (`electronics/other.json`) and Java-registry
 * (`miscellaneous/java-registry.json`) Targeting Computer entries.
 * Matches `hasBVTargetingComputer` (`battleValueWeapons.ts:16-25`).
 */
export function isTargetingComputerEntry(item: {
  readonly id: string;
  readonly category: string;
}): boolean {
  return (
    item.category === 'Targeting' ||
    item.id === 'istargeting-computer-registry' ||
    item.id === 'cltargeting-computer-registry' ||
    /targeting[- ]?computer/i.test(item.id)
  );
}

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, MiscType.java:614-616,12539-12544.
 * Clan Targeting Computers divide direct-fire basis by 5; IS divide by 4; both
 * apply `RoundWeight.nextTon`.
 */
export function resolveTargetingComputerMass(
  item: { readonly id: string; readonly techBase?: string },
  relevantWeaponWeight: number,
): number {
  const isClan =
    parseTechBase(item.techBase) === TechBase.CLAN ||
    /^cl(?:an)?[- ]?targeting/i.test(item.id);
  return targetingComputerTonnage(relevantWeaponWeight, isClan);
}

export interface AerospaceVariableMassContext {
  readonly family: AerospaceChassisFamily;
  readonly tonnage: number;
  readonly size?: number;
  readonly sourceId?: string;
  readonly engineWeight?: number;
  readonly jumpDriveWeight?: number;
}

export type AerospaceVariableMassOutcome =
  | { readonly kind: 'resolved'; readonly weight: number }
  | { readonly kind: 'not-variable' }
  | { readonly kind: 'missing-context'; readonly reason: string }
  | { readonly kind: 'unsupported'; readonly reason: string };

const CASPAR_SPECS: Readonly<
  Record<string, { readonly mkII: boolean; readonly improved: boolean }>
> = {
  caspardronecontrolsystem: { mkII: false, improved: false },
  improvedcaspardronecontrolsystem: { mkII: false, improved: true },
  caspariidronecontrolsystem: { mkII: true, improved: false },
  improvedcaspariidronecontrolsystem: { mkII: true, improved: true },
};

function toRoboticControlEntityKind(
  family: AerospaceChassisFamily,
): RoboticControlEntityKind {
  if (family === 'dropShip') return 'dropShip';
  if (family === 'spaceStation') return 'spaceStation';
  if (family === 'jumpShip' || family === 'warShip') return 'jumpShip';
  return 'standard';
}

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, MiscType.java:769-812.
 * `Jumpship`, `Warship`, and `SpaceStation` all inherit `ETYPE_JUMPSHIP`, so
 * they use `RoundWeight.nextTon`; `SmallCraft` and `Dropship` use `NEXT_HALF_TON`.
 */
function resolveCasparMass(
  id: string,
  family: AerospaceChassisFamily,
  tonnage: number,
): number {
  const spec = entryAt(CASPAR_SPECS, id);
  let pct: number;
  if (!spec.mkII) {
    pct =
      family === 'dropShip'
        ? 0.04
        : family === 'spaceStation'
          ? 0.08
          : family === 'warShip'
            ? 0.06
            : 0.05;
    if (spec.improved) {
      pct = pct === 0.05 ? 0.07 : pct + 0.04;
    }
  } else {
    pct =
      family === 'dropShip'
        ? 0.08
        : family === 'spaceStation'
          ? 0.1
          : family === 'warShip'
            ? 0.12
            : 0.06;
    if (spec.improved) {
      pct = pct === 0.06 ? 0.08 : pct + 0.04;
    }
  }
  return ceilComponentTons(
    tonnage * pct,
    isCapitalAerospaceFamily(family) ? 'ton' : 'half-ton',
  );
}

/**
 * Single variable-mass owner for aerospace/capital miscellaneous equipment
 * (excluding Targeting Computers, which depend on resolved weapon totals and
 * use `resolveTargetingComputerMass`).
 *
 * Delegates SRCS/SASRCS to `roboticControl.ts` and shared unit/size rules
 * (`boobytrap`, `droneoperatingsystem`, `dronecarriercontrolsystem`,
 * `mash-equipment`, `communications-equipment`, `cargo`, `liquid-storage`,
 * `ladder`) to `vehicle/variableEquipmentMass.ts`.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, MiscType.java:724-843.
 */
export function resolveAerospaceVariableMass(
  item: VehicleVariableMassItem,
  context: AerospaceVariableMassContext,
): AerospaceVariableMassOutcome {
  const { family, tonnage } = context;
  if (!isValidWeight(tonnage) || tonnage <= 0) {
    return {
      kind: 'missing-context',
      reason: 'Positive finite unit tonnage is required for variable mass',
    };
  }

  if (isRoboticControlId(item.id)) {
    const entityKind = toRoboticControlEntityKind(family);
    const weight = resolveRoboticControlWeight(item.id, {
      tonnage,
      entityKind,
      jumpDriveWeight: context.jumpDriveWeight,
    });
    if (weight === undefined) {
      return {
        kind: 'missing-context',
        reason: `${item.id} on ${family} requires jumpDriveWeight`,
      };
    }
    return { kind: 'resolved', weight };
  }

  // MiscType.java:743-744: Naval C3 is 1% of chassis tonnage (unrounded).
  if (item.id === 'nc3') {
    return { kind: 'resolved', weight: tonnage * 0.01 };
  }

  // MiscType.java:731-732: Naval Tug Adaptor is 100 + 10% of chassis tonnage.
  if (item.id === 'navaltugadaptor') {
    return { kind: 'resolved', weight: 100 + tonnage * 0.1 };
  }

  // MiscType.java:739-742: Light Sail and LF Storage Battery misc items.
  if (item.id === 'lightsail') {
    return { kind: 'resolved', weight: tonnage / 10 };
  }
  if (item.id === 'lithiumfusion') {
    return { kind: 'resolved', weight: tonnage / 100 };
  }

  // MiscType.java:769-812: Caspar & Caspar II Drone Control Systems.
  if (Object.hasOwn(CASPAR_SPECS, item.id)) {
    return {
      kind: 'resolved',
      weight: resolveCasparMass(item.id, family, tonnage),
    };
  }

  // MiscType.java:813-815: Auto Tactical Analysis Computer (ATAC).
  if (item.id === 'autotacticalanalysiscomputer') {
    const size = context.size ?? 0;
    if (!isValidWeight(size)) {
      return { kind: 'missing-context', reason: 'Invalid ATAC size' };
    }
    const base = Math.min(
      ceilComponentTons(tonnage * 0.02, 'half-ton'),
      50_000,
    );
    return { kind: 'resolved', weight: base + size * 150 };
  }

  // MiscType.java:816-817: Direct Tactical Analysis System (DTAC).
  if (item.id === 'directtacticalanalysissystem') {
    const size = context.size ?? 0;
    if (!isValidWeight(size)) {
      return { kind: 'missing-context', reason: 'Invalid DTAC size' };
    }
    return {
      kind: 'resolved',
      weight: ceilComponentTons(tonnage * 0.03, 'half-ton') + size * 150,
    };
  }

  // MiscType.java:818-819: SDS Self-Destruct System.
  if (item.id === 'sdsselfdestructsystem') {
    return {
      kind: 'resolved',
      weight: Math.min(ceilComponentTons(tonnage * 0.1, 'ton'), 10_000),
    };
  }

  const isMarkedVariable = isVariableCatalogWeight(item);

  // Delegate shared unit/size rules (`boobytrap`, `droneoperatingsystem`,
  // `dronecarriercontrolsystem`, `mash-equipment`, `communications-equipment`,
  // `cargo`, `liquid-storage`, `ladder`, etc.) to the existing owner.
  const sourceToken =
    context.size !== undefined
      ? `${item.id}:SIZE:${context.size}`
      : (context.sourceId ?? item.id);
  const sharedIds = new Set([
    'boobytrap',
    'droneoperatingsystem',
    'dronecarriercontrolsystem',
    'mash-equipment',
    'communications-equipment',
    'cargo',
    'liquid-storage',
    'ladder',
    'armoredmotivesystem',
    'clarmoredmotivesystem-registry',
  ]);
  if (sharedIds.has(item.id) || isMarkedVariable) {
    const delegated = resolveVehicleVariableMass(item, sourceToken, {
      tonnage,
      engineWeight: context.engineWeight,
      isSupportVehicle: false,
    });
    if (delegated !== undefined && isValidWeight(delegated)) {
      return { kind: 'resolved', weight: delegated };
    }
    if (isMarkedVariable) {
      return {
        kind: 'unsupported',
        reason: `Unsupported variable-weight aerospace item "${item.id}"`,
      };
    }
  }

  return { kind: 'not-variable' };
}

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, TestAero.java:353-360.
 * Misc items that consume a weapon slot on ALL aerospace and capital units.
 */
const ALL_AERO_WEAPON_SLOT_MISC_IDS: ReadonlySet<string> = new Set([
  'chaffpod',
  'spaceminedispenser',
  'mobilehpg',
  'groundmobilehpg',
  'reconcamera',
  'highresimager',
  'hypersprectralimager',
  'infraredimager',
  'lookdownradar',
]);

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, TestAero.java:341-351.
 * Additional misc items that consume a weapon slot on fighters and small craft,
 * but NOT on DropShips, JumpShips, WarShips or Space Stations.
 */
const FIGHTER_AND_SMALL_CRAFT_SLOT_CATEGORIES: ReadonlySet<string> = new Set([
  'Active Probe',
  'ECM',
]);

const FIGHTER_AND_SMALL_CRAFT_SLOT_IDS: ReadonlySet<string> = new Set([
  'boobytrap',
  'remotesensordispenser',
  'prototyperemotesensordispenser',
  'isbaremotesensordispenser-registry',
]);

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, TestAero.java:335-363.
 * Whether a non-ammunition equipment entry consumes a firing-arc weapon slot.
 */
export function usesAerospaceWeaponSlot(
  item: { readonly id: string; readonly category: string },
  family: AerospaceChassisFamily,
): boolean {
  if (isNativeMegaMekWeaponMount(item)) {
    return true;
  }
  if (ALL_AERO_WEAPON_SLOT_MISC_IDS.has(item.id)) {
    return true;
  }
  if (family === 'dropShip' || isCapitalAerospaceFamily(family)) {
    return false;
  }
  return (
    FIGHTER_AND_SMALL_CRAFT_SLOT_CATEGORIES.has(item.category) ||
    FIGHTER_AND_SMALL_CRAFT_SLOT_IDS.has(item.id)
  );
}

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, TestAdvancedAerospace.java:187-189.
 * Mass Drivers (`WeaponType.F_MASS_DRIVER`) consume 10 weapon slots per mount.
 */
const MASS_DRIVER_WEAPON_IDS: ReadonlySet<string> = new Set([
  'mass-driver-light-registry',
  'mass-driver-medium-registry',
  'mass-driver-heavy-registry',
]);

export function isMassDriverWeapon(equipmentId: string): boolean {
  return MASS_DRIVER_WEAPON_IDS.has(equipmentId);
}

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, TestAero.java:102-111,
 * TestAdvancedAerospace.java:170-176.
 */
export function getAerospaceSlotsPerArc(
  family: AerospaceChassisFamily,
): number {
  if (family === 'warShip' || family === 'spaceStation') return 20;
  if (family === 'smallCraft' || family === 'dropShip' || family === 'jumpShip')
    return 12;
  return 5;
}

export interface ExtraSlotMountInput {
  readonly arc: string;
  readonly weight: number;
  readonly usesWeaponSlot: boolean;
  readonly weaponSlots: number;
}

export interface AerospaceExtraSlotCostResult {
  readonly total: number;
  readonly byArc: Readonly<Record<string, number>>;
  readonly weaponSlotsByArc: Readonly<Record<string, number>>;
  readonly slotsPerArc: number;
  readonly hasNavalC3: boolean;
}

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `TestSmallCraft.extraSlotCost` (TestSmallCraft.java:153-185)
 * - `TestAdvancedAerospace.extraSlotCost` (TestAdvancedAerospace.java:169-206)
 *
 * Excess weapon slots per arc incur `ceil(excess * arcWeaponTonnage / 10, HALF_TON)`,
 * doubled when the craft mounts Naval C3 (`F_NAVAL_C3`). Fighters (`TestAero`)
 * never pay extra-slot fire-control tonnage.
 */
export function computeAerospaceExtraSlotCost(
  mounts: readonly ExtraSlotMountInput[],
  options: {
    readonly family: AerospaceChassisFamily;
    readonly hasNavalC3: boolean;
  },
): AerospaceExtraSlotCostResult {
  const slotsPerArc = getAerospaceSlotsPerArc(options.family);
  const weaponSlotsByArc: Record<string, number> = {};
  const tonnageByArc: Record<string, number> = {};

  for (const mount of mounts) {
    if (!mount.usesWeaponSlot || mount.weaponSlots <= 0) continue;
    weaponSlotsByArc[mount.arc] =
      (weaponSlotsByArc[mount.arc] ?? 0) + mount.weaponSlots;
    tonnageByArc[mount.arc] = (tonnageByArc[mount.arc] ?? 0) + mount.weight;
  }

  if (getAerospaceVerifierFamily(options.family) === 'TestAero') {
    return {
      total: 0,
      byArc: {},
      weaponSlotsByArc,
      slotsPerArc,
      hasNavalC3: options.hasNavalC3,
    };
  }

  const byArc: Record<string, number> = {};
  let total = 0;
  for (const [arc, count] of Object.entries(weaponSlotsByArc)) {
    const excess = count > 0 ? Math.trunc((count - 1) / slotsPerArc) : 0;
    if (excess <= 0) continue;
    let cost = ceilToHalfTon((excess * (tonnageByArc[arc] ?? 0)) / 10);
    if (options.hasNavalC3) {
      cost *= 2;
    }
    byArc[arc] = cost;
    total += cost;
  }

  return {
    total,
    byArc,
    weaponSlotsByArc,
    slotsPerArc,
    hasNavalC3: options.hasNavalC3,
  };
}
