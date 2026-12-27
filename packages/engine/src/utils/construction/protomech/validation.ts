/**
 * ProtoMech Construction Validation Rules (VAL-PROTO-*)
 *
 * Native source checks use getProtoSourceConstructionErrors. Editor rules:
 *   VAL-PROTO-TONNAGE   — tonnage in legal range
 *   VAL-PROTO-MP        — TestProtoMek.correctMovement (movementRules.ts)
 */

import type { IProtoMech } from '@/types/unit/PersonnelInterfaces';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import {
  getProtoArmorSlotErrors,
  type ProtoEquipmentPlacement,
} from './mainGun';
import {
  getProtoMovementErrors,
  summarizeProtoJumpEquipment,
} from './movementRules';
import { protoIntroductionErrors } from './sourceIntroduction';
import {
  computeProtoWeightBreakdown,
  type ProtoWeightBreakdown,
} from './weight';
import { PROTO_MAX_TONNAGE, PROTO_MIN_TONNAGE } from './weightClass';

// Input types

/** Minimal build snapshot fed to each validator */
export interface ProtoMechBuildSnapshot {
  tonnage: number;
  chassisType: ProtoChassis;
  /** Base walk MP (before Myomer Booster) */
  walkMP: number;
  jumpMP: number;
  /** Every mount with its location */
  equipmentPlacements: readonly ProtoEquipmentPlacement[];
}

// VAL-PROTO-TONNAGE

/**
 * Validate that tonnage is in the legal range (2–15 t), the same for every motive.
 */
export function validateProtoTonnage(
  snapshot: Pick<ProtoMechBuildSnapshot, 'tonnage'>,
): string[] {
  const { tonnage } = snapshot;
  if (
    !Number.isInteger(tonnage) ||
    tonnage < PROTO_MIN_TONNAGE ||
    tonnage > PROTO_MAX_TONNAGE
  ) {
    return [
      `Tonnage ${tonnage} is out of the legal range (${PROTO_MIN_TONNAGE}–${PROTO_MAX_TONNAGE} t).`,
    ];
  }
  return [];
}

const PROTO_WEIGHT_UNAVAILABLE_PREFIX = 'Construction weight unavailable:';

function getProtoUnavailableWeightError(
  breakdown: Pick<ProtoWeightBreakdown, 'total' | 'missingEquipment'>,
): string | undefined {
  if (
    breakdown.total !== null &&
    Number.isFinite(breakdown.total) &&
    breakdown.missingEquipment.length === 0
  ) {
    return undefined;
  }
  const reasons = [
    ...new Set(breakdown.missingEquipment.filter((item) => item.length > 0)),
  ];
  return `${PROTO_WEIGHT_UNAVAILABLE_PREFIX} ${
    reasons.length > 0 ? reasons.join('; ') : 'unresolved ProtoMech mass'
  }`;
}

/**
 * MegaMek 48fcb2f64, RoundWeight.java:84-88, TestEntity.java:1063-1064,1083,2069-2074,
 * TestProtoMek.java:170-173,253, UnitVerifierOptions.xml:81-86.
 * Compare one kilogram-standard ProtoMech via assessUnitWeight, report in kg.
 */
export function getProtoOverweightError(
  minimumWeight: number | undefined,
  weightPerUnit: number,
): string | undefined {
  if (minimumWeight === undefined) return undefined;
  const { allocated, design, overweight } = assessUnitWeight(
    minimumWeight,
    weightPerUnit,
    { unitType: UnitType.PROTOMECH },
  );
  if (!Number.isFinite(allocated) || !Number.isFinite(design))
    return `${PROTO_WEIGHT_UNAVAILABLE_PREFIX} invalid ProtoMech mass`;
  return overweight
    ? `Weight: ${(minimumWeight * 1000).toFixed(1)} kg is greater than ${(weightPerUnit * 1000).toFixed(1)} kg`
    : undefined;
}

/** Native source rules from TestProtoMek.java:246-294,445-464. Movement comes from
 * `movementRules.ts`, the one owner shared with the editor rules below.
 */
export function getProtoSourceConstructionErrors(
  unit: IProtoMech,
  validationYear?: number,
): string[] {
  const errors = validateProtoTonnage({ tonnage: unit.weightPerUnit });
  errors.push(
    ...getProtoArmorSlotErrors(
      unit.weightPerUnit,
      unit.chassisType === ProtoChassis.QUAD,
      unit.armorType,
      unit.equipment,
    ),
  );
  // The minimum is the rounded total when complete, otherwise the known subtotal.
  const breakdown = computeProtoWeightBreakdown(unit);
  const overweight = getProtoOverweightError(
    breakdown.minimum,
    unit.weightPerUnit,
  );
  if (overweight) errors.push(overweight);
  const unavailable = getProtoUnavailableWeightError(breakdown);
  if (
    unavailable &&
    (breakdown.missingEquipment.length > 0 ||
      !overweight?.startsWith(PROTO_WEIGHT_UNAVAILABLE_PREFIX))
  ) {
    errors.push(unavailable);
  }
  errors.push(
    ...getProtoMovementErrors({
      walk: unit.cruiseMP,
      jump: unit.jumpMP,
      quad: unit.chassisType === ProtoChassis.QUAD,
      glider: unit.chassisType === ProtoChassis.GLIDER,
      ...summarizeProtoJumpEquipment(unit.equipment),
    }),
  );
  errors.push(...protoIntroductionErrors(unit, validationYear));
  return errors;
}

// VAL-PROTO-MP

/**
 * Validate movement with the pinned verifier's rules (`movementRules.ts`, from
 * TestProtoMek.correctMovement): glider flank and quad run minimums, and the jump
 * and UMU cap of maxJumpMP. This checks the BASE walk MP (before booster). There is
 * no weight-class cap on walk or jump in the pinned verifier. Without
 * `equipmentPlacements` no improved jump jet or UMU is assumed.
 */
export function validateProtoMP(
  snapshot: Pick<ProtoMechBuildSnapshot, 'walkMP' | 'jumpMP' | 'chassisType'> &
    Partial<Pick<ProtoMechBuildSnapshot, 'equipmentPlacements'>>,
): string[] {
  const { walkMP, jumpMP, chassisType, equipmentPlacements = [] } = snapshot;
  const errors = getProtoMovementErrors({
    walk: walkMP,
    jump: jumpMP,
    quad: chassisType === ProtoChassis.QUAD,
    glider: chassisType === ProtoChassis.GLIDER,
    ...summarizeProtoJumpEquipment(equipmentPlacements),
  });
  return walkMP < 1
    ? [`Walk MP must be at least 1 (got ${walkMP}).`, ...errors]
    : errors;
}
