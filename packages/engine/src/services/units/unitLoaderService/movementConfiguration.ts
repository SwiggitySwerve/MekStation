import type { TechBase } from '@/types/enums/TechBase';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { JumpJetType } from '@/utils/construction/movementCalculations';
import { getEnhancementEquipmentId } from '@/utils/equipment/enhancementEquipmentUtils';
import { itemAt } from '@/utils/indexed';

import type { IRawSerializedUnit } from './types';

export class UnsupportedUnitConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedUnitConfigurationError';
  }
}

const jumpTypes: Readonly<Record<string, JumpJetType>> = {
  STANDARD: JumpJetType.STANDARD,
  IMPROVED: JumpJetType.IMPROVED,
  PROTOTYPE_IMPROVED: JumpJetType.PROTOTYPE_IMPROVED,
  MECHANICAL: JumpJetType.MECHANICAL,
  'MECHANICAL JUMP BOOSTERS': JumpJetType.MECHANICAL,
};
const enhancements: Readonly<Record<string, MovementEnhancementType>> = {
  MASC: MovementEnhancementType.MASC,
  SUPERCHARGER: MovementEnhancementType.SUPERCHARGER,
  TSM: MovementEnhancementType.TSM,
  'TRIPLE-STRENGTH MYOMER': MovementEnhancementType.TSM,
  PARTIAL_WING: MovementEnhancementType.PARTIAL_WING,
  'PARTIAL WING': MovementEnhancementType.PARTIAL_WING,
};

export function mapMovementConfiguration(
  movement: IRawSerializedUnit['movement'],
): {
  jumpMP: number;
  jumpJetType: JumpJetType;
  enhancement: MovementEnhancementType | null;
} {
  const jumpJetType =
    jumpTypes[(movement?.jumpJetType ?? 'STANDARD').toUpperCase()];
  if (!jumpJetType) {
    throw new UnsupportedUnitConfigurationError(
      `Jump equipment "${movement?.jumpJetType}" is not supported by this editor.`,
    );
  }
  const requested = movement?.enhancements ?? [];
  if (requested.length > 1) {
    throw new UnsupportedUnitConfigurationError(
      'This definition uses multiple movement enhancements; this editor supports one at a time.',
    );
  }
  const enhancement = requested.length
    ? enhancements[itemAt(requested, 0).toUpperCase()]
    : null;
  if (enhancement === undefined) {
    throw new UnsupportedUnitConfigurationError(
      `Movement enhancement "${requested[0]}" is not supported by this editor.`,
    );
  }
  return { jumpMP: movement?.jump ?? 0, jumpJetType, enhancement };
}

/**
 * The summary's enhancement, else the distributed system the critical cells
 * installed: Triple Strength Myomer is listed in critical slots only, so a
 * mount of its id means it is installed (MtfFile.java:1053-1066, 48fcb2f64).
 */
export function installedMovementEnhancement(
  summary: MovementEnhancementType | null,
  equipment: readonly Pick<IMountedEquipmentInstance, 'equipmentId'>[],
  techBase: TechBase,
): MovementEnhancementType | null {
  if (summary) return summary;
  const tsm = getEnhancementEquipmentId(MovementEnhancementType.TSM, techBase);
  return equipment.some((item) => item.equipmentId === tsm)
    ? MovementEnhancementType.TSM
    : null;
}
