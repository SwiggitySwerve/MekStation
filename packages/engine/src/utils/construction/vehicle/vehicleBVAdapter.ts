import type {
  IVehicleMountedEquipment,
  IVehicleUnit,
} from '@/types/unit/VehicleInterfaces';
import type {
  IVehicleArmorAllocation,
  VehicleState,
} from '@/unit-editor/vehicleState';

import { JAVA_PATCHWORK_ARMOR_CODE } from '@/types/construction/ArmorType';
/**
 * Vehicle BV adapter — converts the `VehicleState` store shape into the
 * `VehicleBVInput` shape consumed by `calculateVehicleBV`.
 *
 * Keeps the BV calculator free of store/React dependencies so it remains
 * easy to unit test and callable from the parity harness.
 * Editor BV uses the native contract owner. A matching source/resolved ID pair
 * restores the original token and native kind for BV; inventory keeps its
 * canonical ID and physical ammo marker. Replacing the ID expires that pair.
 */
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isVehicleUnitShape, TurretType } from '@/types/unit/VehicleInterfaces';

import {
  getDefensiveEquipmentKind,
  getOffensiveBVRole,
} from '../battleValueEquipment';
import { isAmmunitionEquipmentId as isAmmo } from '../equipmentBV/catalogLoader';
import { techRoute } from '../equipmentBVCatalogData';
import { getInstalledArmorAllocation } from './armor';
import { computeFlankMP } from './engine';
import { getVehicleSourceIdentity } from './equipmentMounts';
import { resolveInstalledVehicleArmor } from './installedVehicleArmor';
import {
  computeVehicleBVStructurePoints,
  vehicleStructureBVType,
} from './structure';
import {
  calculateVehicleBV,
  type IVehicleBVBreakdown,
  type VehicleBVInput,
  type VehicleBVTurret,
  type VehicleTurretKind,
  type VehicleWeaponMount,
} from './vehicleBV';
import { hasVehicleStealth } from './vehicleBVMovement';
import { projectNativeVehiclePatchwork } from './vehiclePatchworkProjection';

// -----------------------------------------------------------------------------
// Turret mapping
// -----------------------------------------------------------------------------

/**
 * Map the enum-based `TurretType` to the BV-side `VehicleBVTurret` kind.
 * Returns undefined when there is no turret.
 */
function toTurretConfig(
  type: TurretType | null | undefined,
): VehicleBVTurret | undefined {
  if (!type || type === TurretType.NONE) return undefined;
  let kind: VehicleTurretKind;
  switch (type) {
    case TurretType.SINGLE:
      kind = 'single';
      break;
    case TurretType.DUAL:
      kind = 'dual';
      break;
    case TurretType.CHIN:
      kind = 'chin';
      break;
    case TurretType.SPONSON_LEFT:
    case TurretType.SPONSON_RIGHT:
      kind = 'sponson';
      break;
    default:
      return undefined;
  }
  return { kind };
}

// -----------------------------------------------------------------------------
// Equipment → weapon / ammo / equipment partitioning
// -----------------------------------------------------------------------------

/** Shared mount classification for editor-state and domain-unit BV paths. */
function isAmmoMount(item: IVehicleMountedEquipment): boolean {
  return item.isAmmo ?? isAmmo(item.equipmentId);
}

/**
 * Heuristic: decide whether an item is a weapon.
 * Anything that is not ammo and not a known "system" item counts as a weapon.
 */
function isLikelyWeapon(equipmentId: string): boolean {
  const n = equipmentId.toLowerCase();
  if (isAmmo(n)) return false;
  if (n.includes('heat-sink') || n.includes('heatsink')) return false;
  if (n.includes('jump-jet')) return false;
  if (n.includes('case')) return false;
  if (n.includes('cargo')) return false;
  if (n.includes('infantry-bay')) return false;
  return true;
}

// -----------------------------------------------------------------------------
// Armor & structure totals
// -----------------------------------------------------------------------------

/**
 * Sum every numeric field in the armor allocation record to produce total
 * armor points. Non-numeric fields (e.g. nested objects) are ignored.
 */
function sumNumericValues(values: readonly unknown[]): number {
  return values.reduce<number>(
    (total, value) => total + (typeof value === 'number' ? value : 0),
    0,
  );
}

function armorAllocationValueTotal(value: unknown): number {
  if (typeof value === 'number') return value;
  if (value && typeof value === 'object') {
    return sumNumericValues(Object.values(value));
  }
  return 0;
}

function projectArmorAllocation(
  allocation: IVehicleArmorAllocation | Record<string, unknown>,
): Record<string, number> {
  if (
    !allocation ||
    typeof allocation !== 'object' ||
    Array.isArray(allocation)
  ) {
    throw new Error('Invalid required BV fact: armorAllocation');
  }
  return Object.fromEntries(
    Object.entries(allocation).map(([location, value]) => [
      location,
      armorAllocationValueTotal(value),
    ]),
  );
}

// -----------------------------------------------------------------------------
// Shared vehicle BV input fact validators (single owner for contract & domain)
// -----------------------------------------------------------------------------

const VALID_GROUND_MOTION_TYPES = new Set<string>(
  Object.values(GroundMotionType),
);

/**
 * Validate a vehicle's motion type against {@link GroundMotionType}.
 * Pinned MegaMek 48fcb2f64: BLKTankFile.java:86-90; CombatVehicleBVCalculator.java:85-91.
 */
export function requireValidVehicleMotionType(
  motionType: unknown,
): GroundMotionType {
  if (
    typeof motionType !== 'string' ||
    !VALID_GROUND_MOTION_TYPES.has(motionType)
  ) {
    throw new Error(`Unknown motionType: ${String(motionType)}`);
  }
  return motionType as GroundMotionType;
}

/**
 * Validate a vehicle's finite positive tonnage.
 * Pinned MegaMek 48fcb2f64: BLKTankFile.java:82-85; Tank.java:1607-1616;
 * CombatVehicleBVCalculator.java:139-144.
 */
export function requireValidVehicleTonnage(tonnage: unknown): number {
  if (
    typeof tonnage !== 'number' ||
    !Number.isFinite(tonnage) ||
    tonnage <= 0
  ) {
    throw new Error(`Invalid required BV fact: tonnage (${String(tonnage)})`);
  }
  return tonnage;
}

/** Validate a finite non-negative numeric vehicle BV fact (MP, total armor). */
export function requireNonNegativeVehicleFact(
  value: unknown,
  name: string,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid required BV fact: ${name} (${String(value)})`);
  }
  return value === 0 ? 0 : value;
}

/**
 * Validate a single location's non-negative integer armor points.
 * Pinned MegaMek 48fcb2f64: Entity.java:4607-4611; BLKTankFile.java:179-201.
 */
export function requireValidVehicleArmorPoints(
  points: unknown,
  location: string,
): number {
  if (
    typeof points !== 'number' ||
    !Number.isSafeInteger(points) ||
    points < 0
  ) {
    throw new Error(`Invalid armor points at ${location}: ${String(points)}`);
  }
  return points === 0 ? 0 : points;
}

function requireValidBarRatingValue(value: unknown, name: string): void {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 10
  ) {
    throw new Error(`Invalid required BV fact: ${name} (${String(value)})`);
  }
}

/**
 * Validate explicit Support Vehicle BAR ratings (0..10 safe integers).
 * Absent/null BAR retains MegaMek's zero-BAR SupportTank default.
 */
export function validateVehicleSupportBarRating(
  unitType: UnitType,
  barRating: unknown,
  barRatingByLocation?: Readonly<Record<string, unknown>>,
): void {
  if (unitType !== UnitType.SUPPORT_VEHICLE) return;
  if (barRating !== undefined && barRating !== null) {
    requireValidBarRatingValue(barRating, 'barRating');
  }
  if (barRatingByLocation !== undefined && barRatingByLocation !== null) {
    if (
      typeof barRatingByLocation !== 'object' ||
      Array.isArray(barRatingByLocation)
    ) {
      throw new Error('Invalid required BV fact: barRatingByLocation');
    }
    for (const [location, rating] of Object.entries(barRatingByLocation)) {
      requireValidBarRatingValue(rating, `barRatingByLocation.${location}`);
    }
  }
}

// -----------------------------------------------------------------------------
// Store-state subset for BV computation
// -----------------------------------------------------------------------------

/**
 * Minimal subset of `VehicleState` needed to compute BV. Keeping this narrow
 * avoids coupling the BV adapter to the full store schema.
 */
export interface VehicleBVStateSubset {
  year?: number;
  unitType?: UnitType;
  hasEnvironmentalSealing?: boolean;
  hasFlotationHull?: boolean;
  motionType: GroundMotionType;
  tonnage: number;
  cruiseMP: number;
  jumpMP?: number;
  armorType: string;
  armorTypeByLocation?: Readonly<Record<string, string | number>>;
  barRatingByLocation?: Readonly<Record<string, number>>;
  armorAllocation: IVehicleArmorAllocation | Record<string, unknown>;
  structureType: string;
  turret: { type: TurretType } | null;
  secondaryTurret: { type: TurretType } | null;
  barRating: number | null;
  equipment: readonly IVehicleMountedEquipment[];
  /** No Battle Value; the status bar weighs and slot-checks these facts. */
  extraCrewSeats?: number;
  gunnery?: number;
  piloting?: number;
}

/** Subscribe to the same design facts in the status bar and the record sheet. */
export function selectVehicleBVState(
  state: VehicleState,
): Pick<VehicleState, keyof VehicleState & keyof VehicleBVStateSubset> {
  return {
    year: state.year,
    unitType: state.unitType,
    hasEnvironmentalSealing: state.hasEnvironmentalSealing,
    hasFlotationHull: state.hasFlotationHull,
    motionType: state.motionType,
    tonnage: state.tonnage,
    cruiseMP: state.cruiseMP,
    jumpMP: state.jumpMP,
    armorType: state.armorType,
    armorAllocation: state.armorAllocation,
    structureType: state.structureType,
    turret: state.turret,
    secondaryTurret: state.secondaryTurret,
    barRating: state.barRating,
    equipment: state.equipment,
    extraCrewSeats: state.extraCrewSeats,
  } satisfies VehicleBVStateSubset &
    Record<keyof VehicleState & keyof VehicleBVStateSubset, unknown>;
}

/**
 * Convert a vehicle store state subset into `VehicleBVInput`.
 */
export function toVehicleBVInput(state: VehicleBVStateSubset): VehicleBVInput {
  return toVehicleBVInputFromUnit(vehicleBVUnitFromState(state), state);
}

function vehicleBVUnitFromState(
  state: VehicleBVStateSubset,
): VehicleBVUnitSubset {
  const armorByLocation = getInstalledArmorAllocation(
    projectArmorAllocation(state.armorAllocation),
    state.turret != null,
    state.secondaryTurret != null,
  );
  return {
    unitType: state.unitType ?? UnitType.VEHICLE,
    motionType: state.motionType,
    year: state.year,
    tonnage: state.tonnage,
    movement: {
      cruiseMP: state.cruiseMP,
      flankMP: computeFlankMP(state.cruiseMP),
      jumpMP: state.jumpMP ?? 0,
    },
    totalArmorPoints: sumNumericValues(Object.values(armorByLocation)),
    armorType: state.armorType,
    armorByLocation,
    armorTypeByLocation: state.armorTypeByLocation,
    barRatingByLocation: state.barRatingByLocation,
    internalStructureType: state.structureType,
    barRating: state.barRating,
    turret: state.turret ?? undefined,
    secondaryTurret: state.secondaryTurret ?? undefined,
    hasEnvironmentalSealing: state.hasEnvironmentalSealing,
    hasFlotationHull: state.hasFlotationHull,
    equipment: state.equipment,
  };
}

/**
 * Compute the full vehicle BV breakdown from a store state subset.
 */
export function computeVehicleBVFromState(
  state: VehicleBVStateSubset,
): IVehicleBVBreakdown {
  return calculateVehicleBVFromUnit(vehicleBVUnitFromState(state), state);
}

// -----------------------------------------------------------------------------
// IVehicleUnit → VehicleBVInput
// -----------------------------------------------------------------------------

/**
 * Per-unit BV options (skill overrides). Mirrors the option bag accepted by
 * `calculateBattleValueForUnit` in the BV barrel.
 */
export interface VehicleBVUnitOptions {
  /** Crew gunnery skill (default 4). */
  gunnery?: number;
  /** Crew piloting skill (default 5). */
  piloting?: number;
}

/**
 * Sum a sparse non-patchwork vehicle's per-location armor map into a single
 * total, falling back to `totalArmorPoints` only when `armorByLocation` is
 * omitted or empty (legacy sparse domain fixtures and empty editor states).
 * Explicit zero-armor maps yield `0` without falling back to stale totals.
 */
function resolveSparseVehicleArmorTotal(
  armorByLocation: Record<string, number> | undefined,
  totalArmorPoints: number,
): number {
  if (armorByLocation === undefined) {
    return requireNonNegativeVehicleFact(totalArmorPoints, 'totalArmorPoints');
  }
  if (
    armorByLocation === null ||
    typeof armorByLocation !== 'object' ||
    Array.isArray(armorByLocation)
  ) {
    throw new Error('Invalid required BV fact: armorByLocation');
  }
  const entries = Object.entries(armorByLocation);
  if (entries.length === 0) {
    return requireNonNegativeVehicleFact(totalArmorPoints, 'totalArmorPoints');
  }
  let sum = 0;
  for (const [location, points] of entries) {
    sum += requireValidVehicleArmorPoints(points, location);
  }
  return sum;
}

/** Facts read by the shared contract/editor BV input owner. */
export interface VehicleBVUnitSubset
  extends
    Pick<
      IVehicleUnit,
      | 'motionType'
      | 'tonnage'
      | 'movement'
      | 'totalArmorPoints'
      | 'equipment'
      | 'structureLocations'
      | 'armorSourceError'
    >,
    Pick<
      VehicleBVInput,
      | 'armorType'
      | 'armorTypeByLocation'
      | 'barRatingByLocation'
      | 'barRating'
      | 'hasEnvironmentalSealing'
      | 'hasFlotationHull'
    > {
  year?: number;
  patchworkArmors?: Extract<
    IVehicleUnit,
    { unitType: UnitType.SUPPORT_VEHICLE }
  >['patchworkArmors'];
  patchworkArmorError?: string;
  metadata?: Pick<IVehicleUnit['metadata'], 'year'>;
  unitType: UnitType;
  armorByLocation?: Record<string, number>;
  internalStructureType?: string | number;
  hasStealth?: boolean;
  turret?: { type: TurretType };
  chinTurret?: { type: TurretType };
  secondaryTurret?: { type: TurretType };
}

/**
 * One BV input owner for contract units and editor snapshots.
 */
export function toVehicleBVInputFromUnit(
  unit: VehicleBVUnitSubset,
  options: VehicleBVUnitOptions = {},
): VehicleBVInput {
  // Preserve source-error precedence before generic structural validation.
  if (unit.armorSourceError) throw new Error(unit.armorSourceError);
  const nativePatchwork = unit.armorType === JAVA_PATCHWORK_ARMOR_CODE;
  if (nativePatchwork && unit.patchworkArmorError) {
    throw new Error(`Invalid patchwork armor: ${unit.patchworkArmorError}`);
  }

  if (!isVehicleUnitShape({ unitType: unit.unitType })) {
    throw new Error(`Unsupported vehicle unitType: ${String(unit.unitType)}`);
  }
  const motionType = requireValidVehicleMotionType(unit.motionType);
  const tonnage = requireValidVehicleTonnage(unit.tonnage);
  const mv = unit.movement;
  if (!mv || typeof mv !== 'object') {
    throw new Error('Missing required BV fact: movement');
  }
  const cruiseMP = requireNonNegativeVehicleFact(
    mv.cruiseMP,
    'movement.cruiseMP',
  );
  const flankMP = requireNonNegativeVehicleFact(mv.flankMP, 'movement.flankMP');
  const jumpMP =
    mv.jumpMP === undefined
      ? undefined
      : requireNonNegativeVehicleFact(mv.jumpMP, 'movement.jumpMP');
  validateVehicleSupportBarRating(
    unit.unitType,
    unit.barRating,
    unit.barRatingByLocation,
  );
  if (unit.equipment !== undefined && !Array.isArray(unit.equipment)) {
    throw new Error('Invalid required BV fact: equipment');
  }

  // Installed hull/armor evidence is validated through the single pinned-Java
  // owner whenever explicit structureLocations are supplied (contracts, BLK
  // handlers, patchwork), while omitting structureLocations preserves sparse
  // legacy domain units and editor snapshots.
  let installedArmor:
    | {
        readonly installedLocations: readonly string[];
        readonly armorByLocation: Record<string, number>;
      }
    | undefined;
  if (nativePatchwork || unit.structureLocations !== undefined) {
    const resolved = resolveInstalledVehicleArmor(unit);
    if (!resolved.ok) {
      throw new Error(
        nativePatchwork
          ? `Invalid patchwork armor: ${resolved.reason}`
          : `Invalid vehicle hull armor: ${resolved.reason}`,
      );
    }
    installedArmor = resolved;
  }
  const patchwork =
    nativePatchwork && installedArmor
      ? projectNativeVehiclePatchwork(unit, installedArmor.installedLocations)
      : undefined;
  const armorByLocation = installedArmor
    ? installedArmor.armorByLocation
    : unit.armorByLocation;
  const totalArmorPoints = installedArmor
    ? Object.values(installedArmor.armorByLocation).reduce(
        (sum, value) => sum + value,
        0,
      )
    : resolveSparseVehicleArmorTotal(armorByLocation, unit.totalArmorPoints);

  // BAR rating is only meaningful for support vehicles. Combat vehicles and
  // VTOLs pass `null` so the calculator skips BAR scaling.
  const barRating =
    unit.unitType === UnitType.SUPPORT_VEHICLE ? unit.barRating : null;

  // Shared defensive identities take precedence over the ammo/weapon fallback.
  // Vehicles without an equipment array (legacy fixtures) get an empty list.
  // Infer an original token's kind just as native contract mounts do.
  const rawEquipment = (unit.equipment ?? []).map((item) => {
    const source = getVehicleSourceIdentity(item);
    if (!source) return item;
    // "LRT 20" names an Inner Sphere and a Clan launcher; the mount has the
    // one its unit loads.
    const route = techRoute(source.sourceId);
    const equipmentId =
      route && route.CLAN !== route.INNER_SPHERE
        ? source.resolvedId
        : source.sourceId;
    return { ...item, equipmentId, isAmmo: undefined };
  });
  const weapons: VehicleWeaponMount[] = [];
  const ammo: VehicleBVInput['ammo'] = [];
  const defensiveEquipment: VehicleBVInput['defensiveEquipment'] = [];
  const offensiveEquipment: VehicleBVInput['offensiveEquipment'] = [];
  for (const item of rawEquipment) {
    if (getDefensiveEquipmentKind(item.equipmentId)) {
      defensiveEquipment.push({
        id: item.equipmentId,
        location: String(item.location),
      });
    } else if (isAmmoMount(item)) {
      ammo.push({
        id: item.equipmentId,
        location: String(item.location),
      });
    } else if (getOffensiveBVRole(item.equipmentId) === 'equipment') {
      offensiveEquipment.push({
        id: item.equipmentId,
        location: String(item.location),
      });
    } else if (isLikelyWeapon(item.equipmentId)) {
      weapons.push({
        id: item.equipmentId,
        location: String(item.location),
        isRearMounted: item.isRearMounted,
        isTurretMounted: item.isTurretMounted,
        isSponsonMounted: item.isSponsonMounted,
      });
    }
  }

  // Turret kind comes from `IVehicle.turret` — VTOLs use `chinTurret`,
  // support vehicles have no turret. We map all of these to the BV-side
  // `VehicleBVTurret` shape with a single helper.
  const primaryTurret = unit.turret;
  const chinTurret = unit.chinTurret;
  const secondary = unit.secondaryTurret;
  const turret =
    toTurretConfig(primaryTurret?.type) ?? toTurretConfig(chinTurret?.type);
  const secondaryTurret = toTurretConfig(secondary?.type);
  const totalStructurePoints = computeVehicleBVStructurePoints({
    tonnage,
    motionType,
    isSupportVehicle: unit.unitType === UnitType.SUPPORT_VEHICLE,
    structureLocations:
      unit.structureLocations !== undefined
        ? installedArmor?.installedLocations
        : undefined,
    turretKind: turret?.kind,
    secondaryTurretKind: secondaryTurret?.kind,
  });
  if (!Number.isFinite(totalStructurePoints) || totalStructurePoints <= 0) {
    throw new Error(
      `Invalid vehicle structure points: ${String(totalStructurePoints)}`,
    );
  }

  return {
    motionType,
    year: unit.year ?? unit.metadata?.year,
    isSupportVehicle: unit.unitType === UnitType.SUPPORT_VEHICLE,
    chassisEquipment: rawEquipment.map((item) => item.equipmentId),
    hasStealth:
      'hasStealth' in unit
        ? unit.hasStealth === true
        : hasVehicleStealth(unit.armorType),
    ...(unit.unitType === UnitType.VEHICLE
      ? {
          hasEnvironmentalSealing: unit.hasEnvironmentalSealing,
          hasFlotationHull: unit.hasFlotationHull,
        }
      : {}),
    cruiseMP,
    flankMP,
    jumpMP,
    tonnage,
    totalArmorPoints,
    totalStructurePoints,
    armorType: unit.armorType,
    armorByLocation:
      armorByLocation && Object.keys(armorByLocation).length > 0
        ? armorByLocation
        : undefined,
    armorTypeByLocation:
      patchwork?.armorTypeByLocation ?? unit.armorTypeByLocation,
    barRatingByLocation:
      unit.unitType === UnitType.SUPPORT_VEHICLE
        ? (patchwork?.barRatingByLocation ?? unit.barRatingByLocation)
        : undefined,
    armorEquipment: rawEquipment.map((item) => ({
      id: item.equipmentId,
      location: String(item.location),
    })),
    structureType: vehicleStructureBVType(unit.internalStructureType),
    barRating,
    weapons,
    ammo,
    defensiveEquipment,
    offensiveEquipment,
    explosivePenalty: 0,
    turret,
    secondaryTurret,
    gunnery: options.gunnery ?? 4,
    piloting: options.piloting ?? 5,
  };
}

/**
 * Compute the full vehicle BV breakdown from an {@link IVehicleUnit}.
 *
 * Used by the per-unit dispatcher in `battleValueCalculations.ts` so that
 * `calculateBattleValueForUnit(vehicle)` returns an `IVehicleBVBreakdown`
 * without callers needing to know about the lower-level `VehicleBVInput`.
 */
export function calculateVehicleBVFromUnit(
  unit: VehicleBVUnitSubset,
  options: VehicleBVUnitOptions = {},
): IVehicleBVBreakdown {
  return calculateVehicleBV(toVehicleBVInputFromUnit(unit, options));
}
