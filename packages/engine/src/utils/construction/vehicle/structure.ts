/**
 * Vehicle Internal Structure Calculations
 *
 * Computes structure weight and structure points per location for combat vehicles.
 *
 * Rules (TechManual):
 * - Standard structure uses native superheavy and naval rules, rounded to half tons
 * - Endo-Steel or Composite structure: 50% of standard weight
 * - Structure BV uses ceil(tonnage / 10) points per installed non-body location
 */

import { isSuperHeavyTank } from '@/services/conversion/blkVehicleArmorLayout';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import type { VehicleTurretKind } from './vehicleBVTypes';

import { isLargeSupportVehicle } from './engine';

/** Installed layout facts, before fixed-key armor maps add absent locations. */
export interface VehicleBVStructureLayout {
  tonnage: number;
  motionType: GroundMotionType;
  isSupportVehicle?: boolean;
  structureLocations?: readonly string[];
  turretKind?: VehicleTurretKind;
  secondaryTurretKind?: VehicleTurretKind;
}

/** The existing construction owner decides Tank versus six-side native layout. */
export function hasSixSideVehicleHull(
  layout: Pick<
    VehicleBVStructureLayout,
    'tonnage' | 'motionType' | 'isSupportVehicle'
  >,
): boolean {
  return layout.isSupportVehicle
    ? isLargeSupportVehicle(layout.tonnage, layout.motionType)
    : isSuperHeavyTank(layout.motionType, layout.tonnage);
}

/** Tank.autoSetInternal; SuperHeavyTank changes the layout, not points per location. */
export function computeVehicleBVStructurePoints(
  layout: VehicleBVStructureLayout,
): number {
  const locations = layout.structureLocations;
  const installed = (kind?: VehicleTurretKind) =>
    kind !== undefined && kind !== 'sponson';
  const turrets =
    layout.turretKind === 'dual' || installed(layout.secondaryTurretKind)
      ? 2
      : installed(layout.turretKind)
        ? 1
        : 0;
  const sixSideHull = hasSixSideVehicleHull(layout);
  const count = locations
    ? new Set(locations.filter((location) => location.toLowerCase() !== 'body'))
        .size
    : (layout.motionType === GroundMotionType.VTOL ? 5 : sixSideHull ? 6 : 4) +
      turrets;
  return computeVehicleLocationStructurePoints(layout.tonnage) * count;
}

/**
 * Tank.autoSetInternal assigns this to each installed non-body location.
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 Tank.java:1607-1615.
 */
export function computeVehicleLocationStructurePoints(tonnage: number): number {
  return Math.ceil(tonnage / 10);
}

/** Normalize the pinned EquipmentType structure codes for the shared BV table. */
export function vehicleStructureBVType(type?: string | number): string {
  if (typeof type === 'string') return type.toLowerCase();
  switch (type) {
    case 1:
      return 'industrial';
    case 4:
      return 'reinforced';
    case 5:
      return 'composite';
    default:
      return 'standard';
  }
}

// =============================================================================
// Structure Types
// =============================================================================

export enum VehicleStructureType {
  STANDARD = 'Standard',
  ENDO_STEEL = 'Endo-Steel',
  COMPOSITE = 'Composite',
}

/**
 * Weight multiplier per structure type
 */
const STRUCTURE_TYPE_MULTIPLIER: Record<VehicleStructureType, number> = {
  [VehicleStructureType.STANDARD]: 1.0,
  [VehicleStructureType.ENDO_STEEL]: 0.5,
  [VehicleStructureType.COMPOSITE]: 0.5,
};

// =============================================================================
// Structure Weight
// =============================================================================

/**
 * Compute vehicle structure weight
 *
 * weight = ceil(tonnage × 0.10 / 0.5) × 0.5 × structureMultiplier
 */
export function computeVehicleStructureWeight(
  tonnage: number,
  structureType: VehicleStructureType = VehicleStructureType.STANDARD,
  motionType: GroundMotionType = GroundMotionType.TRACKED,
): number {
  const multiplier = STRUCTURE_TYPE_MULTIPLIER[structureType];
  // TestTank.java:87-95 uses VTOL.isSuperHeavy (VTOL.java:729-730),
  // independently of the Tank hull-layout classifier.
  const superHeavy =
    isSuperHeavyTank(motionType, tonnage) ||
    (motionType === GroundMotionType.VTOL && tonnage > 30);
  const doubles =
    superHeavy &&
    structureType !== VehicleStructureType.COMPOSITE &&
    (structureType === VehicleStructureType.ENDO_STEEL ||
      (motionType !== GroundMotionType.NAVAL &&
        motionType !== GroundMotionType.SUBMARINE));
  const baseWeight = tonnage * 0.1;
  return ceilToHalfTon(baseWeight * multiplier * (doubles ? 2 : 1));
}
