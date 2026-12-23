/**
 * Sourced aerospace, small craft, fixed-wing support, and capital transport
 * bay mass owner, consolidated with the `aerospaceBays` compatibility facade.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - Carrying space: `TestEntity.java:1995-2003`, `Entity.java:10601-10612,12359-12367`
 * - Quarters / SV controls: `TestAero.java:135-181,1166-1174`, `TestSupportVehicle.java:818-834`
 * - Docking collars (hardpoints): `TestAdvancedAerospace.java:281-291,535-537`,
 *   `Entity.java:10583-10588`, `DockingCollar.java:70-72,186-188`,
 *   `BLKJumpshipFile.java:255-259`, `BLKWarshipFile.java:289-293`
 * - Aerospace/capital bays: `BayData.java:55-109`, `Bay.java:397-409`,
 *   `ASFBay.java:120-127`, `SmallCraftBay.java:114-121`, `MekBay.java:95-102`,
 *   `ProtoMekBay.java:120-127`, `LightVehicleBay.java:91-98`,
 *   `HeavyVehicleBay.java:91-98`, `SuperHeavyVehicleBay.java:91-98`,
 *   `BattleArmorBay.java:135-142`, `InfantryBay.java:74,149-152`,
 *   `PlatoonType.java:43-46`, `DropShuttleBay.java:79-87,104-106,138-140`,
 *   `NavalRepairFacility.java:173-184,228-230`, `ReinforcedRepairFacility.java:90-92`
 * - Rounding & facing checks: `RoundWeight.java:56,119-121`,
 *   `TestAdvancedAerospace.java:937-956`, `Warship.java:65` (`LOC_LBS = 7`)
 *
 * Family additive composition (no double-charge):
 * - `TestAero` (ASF / CF): `carryingSpace` only (`TestAero.java:1117`).
 *   Note: `BLKAeroSpaceFighterFile.java:310-317` + `TestAero.java:1132-1142`
 *   treat `F_CARGO` equipment as a `CargoBay` and deduct it from `getWeightMiscEquip`
 *   when quirk `internal_bomb` is present.
 * - `TestSupportVehicle` (FWS): `carryingSpace` + `quarters` as `getWeightControls`
 *   (`TestSupportVehicle.java:818-834`); never also add `quarters` separately.
 * - `TestSmallCraft` (SmallCraft / DropShip): `carryingSpace` + `quarters`
 *   (`TestSmallCraft.java:851-852`).
 * - `TestAdvancedAerospace` (JumpShip / WarShip / SpaceStation):
 *   `carryingSpace` + `quarters` + `dockingCollars` (`TestAdvancedAerospace.java:999-1001`).
 */

import { ceilComponentTons } from '@/utils/physical/weightUtils';

import { computeSupportTransportWeights } from '../vehicle/supportTransport';
import {
  parseAerospaceTransporter,
  readLegacyDockingCollars,
  type AerospaceOwnedBayKind,
  type InfantryPlatoonKind,
} from './sourceBayParser';

export { readLegacyDockingCollars };

export interface IAerospaceTransportInput {
  /** Raw `<transporters>` BLK lines (`BLKFile.java:1547-1743`). */
  readonly transporters: readonly string[];
  /** Chassis Clan tech base (`Entity.isClan()`). */
  readonly clan: boolean;
  /**
   * Optional legacy `<docking_collar>` integer count (`BLKJumpshipFile.java:255-259`,
   * `BLKWarshipFile.java:289-293`), additive with `dockingcollar` lines.
   */
  readonly legacyDockingCollars?: number;
}

/**
 * Strictly disjoint partition of `carryingSpace` (`TestEntity.getWeightCarryingSpace`).
 * The sum of all six fields equals `carryingSpace`. Never add these on top of
 * `carryingSpace` or double-charge will occur.
 */
export interface IAerospaceCarryingSpaceBreakdown {
  /** Support-shared bays delegated to `computeSupportTransportWeights`. */
  readonly supportShared: number;
  /** Standard non-ARTS unit/generic bays (`bay`, `asfbay`, `smallcraftbay`, `mekbay`/`mechbay`, `protomekbay`, `heavyvehiclebay`, `superheavyvehiclebay`). */
  readonly standardUnitBays: number;
  /** Non-ARTS naval repair facilities (`navalrepairpressurized`, `navalrepairunpressurized`, `reinforcedrepairfacility`). */
  readonly navalRepair: number;
  /** Drop shuttle bays (`dropshuttlebay`: fixed 11,000 t per bay). */
  readonly shuttle: number;
  /** ARTS fighter and small craft bays (`artsasfbay`: 187.5 t, `artssmallcraftbay`: 250 t). */
  readonly artsUnitBays: number;
  /** ARTS naval repair facilities (`artsnavalrepairpressurized`, `artsnavalrepairunpressurized`). */
  readonly artsNavalRepair: number;
}

export interface IAerospaceTransportMassAvailable {
  readonly available: true;
  /** `TestEntity.getWeightCarryingSpace()` (includes `carryingSpaceBreakdown` terms). */
  readonly carryingSpace: number;
  /** `TestAero.getWeightQuarters()` / `TestSupportVehicle.getWeightControls()` (never in `carryingSpace`). */
  readonly quarters: number;
  /** `TestAdvancedAerospace.getWeightHardpoints()` (`1000 * dockingCollarCount`; never in `carryingSpace`). */
  readonly dockingCollars: number;
  /** `Entity.getDockingCollars().size()` (transporter `dockingcollar` entries + `legacyDockingCollars`). */
  readonly dockingCollarCount: number;
  /** Disjoint sub-breakdown of `carryingSpace`. */
  readonly carryingSpaceBreakdown: IAerospaceCarryingSpaceBreakdown;
  /** `Entity.getBayPersonnel()` for `correctCrew` calculations. */
  readonly personnel: number;
  /** Total quarters berth count (`TestSmallCraft:796-802`, `TestAdvancedAerospace:884-890`). */
  readonly berths: number;
  /** Total bay doors across transport bays (`TestSmallCraft:750`, `TestAdvancedAerospace:844`). */
  readonly bayDoors: number;
  /** Sum of `bay.hardpointCost()` across repair facilities and shuttle bays (`TestAdvancedAerospace:287-289`). */
  readonly bayHardpointCost: number;
  /** Legal/duplicate armor facing diagnostics (`TestAdvancedAerospace.correctBays:937-956`). */
  readonly errors: readonly string[];
  readonly unresolved: readonly [];
}

export interface IAerospaceTransportMassUnavailable {
  readonly available: false;
  readonly reason: string;
  readonly unresolved: readonly string[];
  readonly personnel: number;
  readonly berths: number;
  readonly bayDoors: number;
  readonly bayHardpointCost: number;
  readonly errors: readonly string[];
}

export type AerospaceTransportMassResult =
  | IAerospaceTransportMassAvailable
  | IAerospaceTransportMassUnavailable;

export interface IAerospaceBaysSummary {
  readonly available: boolean;
  /**
   * Combined transport weight (`carryingSpace + quarters + dockingCollars`)
   * for legacy scalar callers (`sourceWeight.ts:338`). `NaN` when unsupported
   * bays are present (never an invented `0`).
   */
  readonly weight: number;
  readonly carryingSpace?: number;
  readonly quarters?: number;
  readonly dockingCollars?: number;
  readonly dockingCollarCount?: number;
  readonly carryingSpaceBreakdown?: IAerospaceCarryingSpaceBreakdown;
  readonly personnel: number;
  readonly berths: number;
  readonly bayDoors: number;
  readonly bayHardpointCost: number;
  readonly errors: readonly string[];
  readonly unresolved: readonly string[];
}

// Warship.LOC_LBS = 7 (Warship.java:65; TestAdvancedAerospace.java:943).
const FIRST_BROADSIDE_FACING = 7;
// TestAdvancedAerospace.java:536.
const TONS_PER_DOCKING_COLLAR = 1000;
// DropShuttleBay.java:105,139; NavalRepairFacility.java:229.
const DROP_SHUTTLE_BAY_TONS = 11000;
const FACILITY_HARDPOINT_COST = 2;

// TestAero.Quarters (TestAero.java:135-140): tons per berth, floored per bay.
const QUARTERS_TONS_PER_BERTH: Readonly<Record<string, number>> = {
  crewquarters: 7,
  '1stclassquarters': 10,
  '2ndclassquarters': 7,
  steeragequarters: 5,
};

// PlatoonType.java:43-46: [IS personnel, Clan personnel] per platoon/squad cubicle.
const INFANTRY_PERSONNEL: Readonly<
  Record<InfantryPlatoonKind, readonly [number, number]>
> = {
  foot: [28, 25],
  jump: [21, 20],
  motorized: [28, 25],
  mechanized: [7, 5],
};

// Standard non-ARTS aerospace/capital unit bays: [tonsPerCubicle, personnelPerCubicle].
const STANDARD_UNIT_BAY_SPECS: Readonly<
  Partial<Record<AerospaceOwnedBayKind, readonly [number, number]>>
> = {
  bay: [1, 0],
  asfbay: [150, 2],
  smallcraftbay: [200, 5],
  mekbay: [150, 2],
  mechbay: [150, 2],
  protomekbay: [50, 6],
  heavyvehiclebay: [100, 8],
  superheavyvehiclebay: [200, 15],
};

// ARTS unit bays: ASFBay.java:121,126; SmallCraftBay.java:115,120 (0 personnel).
const ARTS_UNIT_BAY_TONS: Readonly<
  Partial<Record<AerospaceOwnedBayKind, number>>
> = {
  artsasfbay: 187.5,
  artssmallcraftbay: 250,
};

// NavalRepairFacility.java:173-184; ReinforcedRepairFacility.java:90-92.
const REPAIR_FACILITY_SPECS: Readonly<
  Partial<
    Record<
      AerospaceOwnedBayKind,
      { readonly factor: number; readonly arts: boolean }
    >
  >
> = {
  navalrepairpressurized: { factor: 0.075, arts: false },
  navalrepairunpressurized: { factor: 0.025, arts: false },
  reinforcedrepairfacility: { factor: 0.1, arts: false },
  artsnavalrepairpressurized: { factor: 0.075 * 1.25, arts: true },
  artsnavalrepairunpressurized: { factor: 0.025 * 1.25, arts: true },
};

function recordFacilityFacing(
  kind: string,
  facing: number,
  facings: Set<number>,
  errors: string[],
): void {
  if (facing < 0 || facing >= FIRST_BROADSIDE_FACING) {
    errors.push(`${kind} is not assigned a legal armor facing.`);
  } else if (facings.has(facing)) {
    errors.push(
      'Exceeds maximum of one repair facility or drop shuttle bay per armor facing.',
    );
  }
  facings.add(facing);
}

/**
 * Authoritative aerospace/small-craft/capital transport mass calculator.
 * Reuses `computeSupportTransportWeights` for support-shared bays/quarters/seats,
 * keeps carrying space, quarters, and docking collars strictly disjoint, and
 * refuses unsupported/malformed entries instead of inventing `0`.
 */
export function computeAerospaceTransportMass(
  input: IAerospaceTransportInput,
): AerospaceTransportMassResult {
  const { transporters, clan, legacyDockingCollars } = input;
  const supportLines: string[] = [];
  const unresolved: string[] = [];
  const errors: string[] = [];
  const facings = new Set<number>();

  let standardUnitBays = 0;
  let navalRepair = 0;
  let shuttle = 0;
  let artsUnitBays = 0;
  let artsNavalRepair = 0;
  let dockingCollarCount = 0;
  let personnel = 0;
  let berths = 0;
  let bayDoors = 0;
  let bayHardpointCost = 0;

  if (legacyDockingCollars !== undefined) {
    if (
      !Number.isSafeInteger(legacyDockingCollars) ||
      legacyDockingCollars < 0
    ) {
      unresolved.push(`docking_collar:${String(legacyDockingCollars)}`);
    } else {
      dockingCollarCount += legacyDockingCollars;
    }
  }

  for (const raw of transporters) {
    const parsed = parseAerospaceTransporter(raw, clan);
    if (parsed.category === 'unresolved') {
      unresolved.push(parsed.raw);
      continue;
    }
    if (parsed.category === 'dockingCollar') {
      dockingCollarCount += 1;
      continue;
    }
    if (parsed.category === 'support') {
      supportLines.push(parsed.normalizedLine);
      bayDoors += parsed.doors;
      const berthSize = QUARTERS_TONS_PER_BERTH[parsed.kind];
      if (berthSize !== undefined) {
        berths += Math.floor(parsed.capacity / berthSize);
      } else if (parsed.kind === 'lightvehiclebay') {
        personnel += Math.trunc(parsed.capacity) * 5;
      } else if (parsed.kind === 'battlearmorbay') {
        personnel += Math.trunc(parsed.capacity) * 6;
      } else if (parsed.kind === 'infantrybay') {
        const perPlatoon = INFANTRY_PERSONNEL[parsed.platoonType][clan ? 1 : 0];
        personnel += Math.trunc(parsed.capacity) * perPlatoon;
      }
      continue;
    }

    bayDoors += parsed.doors;
    const standardSpec = STANDARD_UNIT_BAY_SPECS[parsed.kind];
    if (standardSpec) {
      standardUnitBays += parsed.capacity * standardSpec[0];
      const count =
        parsed.kind === 'protomekbay'
          ? Math.ceil(parsed.capacity)
          : Math.trunc(parsed.capacity);
      personnel += count * standardSpec[1];
      continue;
    }

    const artsTons = ARTS_UNIT_BAY_TONS[parsed.kind];
    if (artsTons !== undefined) {
      artsUnitBays += parsed.capacity * artsTons;
      continue;
    }

    if (parsed.kind === 'dropshuttlebay') {
      shuttle += DROP_SHUTTLE_BAY_TONS;
      bayHardpointCost += FACILITY_HARDPOINT_COST;
      recordFacilityFacing(parsed.kind, parsed.facing, facings, errors);
      continue;
    }

    const repairSpec = REPAIR_FACILITY_SPECS[parsed.kind];
    if (repairSpec) {
      const mass = ceilComponentTons(
        parsed.capacity * repairSpec.factor,
        'half-ton',
      );
      if (repairSpec.arts) artsNavalRepair += mass;
      else navalRepair += mass;
      bayHardpointCost += FACILITY_HARDPOINT_COST;
      recordFacilityFacing(parsed.kind, parsed.facing, facings, errors);
      continue;
    }

    unresolved.push(parsed.raw);
  }

  const support = computeSupportTransportWeights(supportLines, clan);
  if (support.unresolved.length > 0) {
    unresolved.push(...support.unresolved);
  }

  if (unresolved.length > 0) {
    return {
      available: false,
      reason: `Unsupported or malformed aerospace transporter entries (${unresolved.length})`,
      unresolved,
      personnel,
      berths,
      bayDoors,
      bayHardpointCost,
      errors,
    };
  }

  const supportShared = support.carryingSpace;
  const carryingSpace =
    supportShared +
    standardUnitBays +
    navalRepair +
    shuttle +
    artsUnitBays +
    artsNavalRepair;
  const quarters = support.controls;
  const dockingCollars = dockingCollarCount * TONS_PER_DOCKING_COLLAR;

  return {
    available: true,
    carryingSpace,
    quarters,
    dockingCollars,
    dockingCollarCount,
    carryingSpaceBreakdown: {
      supportShared,
      standardUnitBays,
      navalRepair,
      shuttle,
      artsUnitBays,
      artsNavalRepair,
    },
    personnel,
    berths,
    bayDoors,
    bayHardpointCost,
    errors,
    unresolved: [],
  };
}

/**
 * Consolidated compatibility facade for existing callers (`sourceWeight.ts`,
 * `sourceValidation.ts`, `AerospaceSourceValidity.test.ts`).
 * Delegates all mass and validation logic to `computeAerospaceTransportMass`.
 */
export function aerospaceBays(
  bays: readonly string[],
  clan: boolean,
  legacyDockingCollars?: number,
): IAerospaceBaysSummary {
  const result = computeAerospaceTransportMass({
    transporters: bays,
    clan,
    legacyDockingCollars,
  });
  if (!result.available) {
    return {
      available: false,
      weight: Number.NaN,
      personnel: result.personnel,
      berths: result.berths,
      bayDoors: result.bayDoors,
      bayHardpointCost: result.bayHardpointCost,
      errors: result.errors,
      unresolved: result.unresolved,
    };
  }
  return {
    available: true,
    weight: result.carryingSpace + result.quarters + result.dockingCollars,
    carryingSpace: result.carryingSpace,
    quarters: result.quarters,
    dockingCollars: result.dockingCollars,
    dockingCollarCount: result.dockingCollarCount,
    carryingSpaceBreakdown: result.carryingSpaceBreakdown,
    personnel: result.personnel,
    berths: result.berths,
    bayDoors: result.bayDoors,
    bayHardpointCost: result.bayHardpointCost,
    errors: result.errors,
    unresolved: result.unresolved,
  };
}
