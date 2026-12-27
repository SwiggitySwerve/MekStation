import {
  type IProtoMechUnit,
  ProtoChassis,
} from '@/types/unit/ProtoMechInterfaces';

import { calculateTMM } from '../battleValueMovement';
import { resolveEquipmentBV } from '../equipmentBVResolver';
import { classifyEquipment } from './protoMechBVEquipment';

/** Proto armor / structure BV coefficients (Standard only — mult 1.0). */
const ARMOR_BV_PER_POINT = 2.5;

const STRUCTURE_BV_PER_POINT = 1.5;

// BV sub-calculations

interface DefensivePieces {
  readonly armorBV: number;
  readonly structureBV: number;
  readonly defensiveEquipmentBV: number;
  readonly explosivePenalty: number;
  readonly defensiveFactor: number;
  readonly defensiveBV: number;
}

/**
 * Adds the numbers of a location record. A reopened draft is not checked, so
 * its record can be missing or hold text, which + would join into a huge total.
 */
function sumNumericRecord(rec: object | undefined): number {
  if (!rec) return 0;
  let sum = 0;
  for (const v of Object.values(rec)) {
    if (typeof v === 'number') sum += v;
  }
  return sum;
}

function calculateProtoDefensive(unit: IProtoMechUnit): DefensivePieces {
  const armorPoints = sumNumericRecord(unit.armorByLocation);
  const structurePoints = sumNumericRecord(unit.structureByLocation);

  const armorBV = armorPoints * ARMOR_BV_PER_POINT;
  const structureBV = structurePoints * STRUCTURE_BV_PER_POINT;

  let defensiveEquipmentBV = 0;

  for (const mount of unit.equipment) {
    const kind = classifyEquipment(mount);
    if (kind === 'defensive') {
      const resolved = resolveEquipmentBV(mount.equipmentId);
      if (resolved.resolved) defensiveEquipmentBV += resolved.battleValue;
    }
  }

  const tmm = calculateTMM(
    unit.runMP,
    unit.jumpMP,
    unit.chassisType === ProtoChassis.GLIDER ? 1 : 0,
  );
  const defensiveFactor = 1 + tmm / 10 + 0.1;

  const defensiveBV =
    (armorBV + structureBV + defensiveEquipmentBV) * defensiveFactor;

  return {
    armorBV,
    structureBV,
    defensiveEquipmentBV,
    // ProtoMek inherits the empty BVCalculator.processExplosiveEquipment stage.
    explosivePenalty: 0,
    defensiveFactor,
    defensiveBV,
  };
}

export { calculateProtoDefensive };
