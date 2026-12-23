/**
 * Unit Factory Service - Weight Calculation Helper
 *
 * Delegates BattleMech total-weight assembly to the authoritative existing
 * loader, armor, construction, editor, and equipment-accounting owners without
 * duplicate formulas, fabricated half-ton total rounding, or silent zero
 * substitution on missing facts.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `verifier/TestEntity.java:588-615` (uniform & patchwork armor mass)
 *   - `verifier/TestEntity.java:1011-1033` (`calculateWeightExact` raw sum)
 *   - `verifier/TestEntity.java:1083` (`correctWeight` strict 0 t BattleMech limit)
 *   - `verifier/TestMek.java:118-138` (internal structure mass)
 *   - `verifier/TestMek.java:191-201` (LAM/QuadVee conversion mass)
 *   - `verifier/TestMek.java:225-247` (cockpit mass by type)
 *   - `verifier/TestMek.java:249-263` (gyro mass)
 *   - `verifier/TestMek.java:276-291` (heat sink weight-free allowance & compact HS)
 * - mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985`:
 *   - `data/mekfiles/UnitVerifierOptions.xml:34-36,43-45` (`<mek>` strict limit & ignore list)
 *
 * @module services/units/UnitFactoryService.weight
 */

import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type {
  IEngineConfiguration,
  IGyroConfiguration,
  IHeatSinkConfiguration,
} from '@/types/unit/BattleMechInterfaces';
import type {
  ISerializedArmor,
  ISerializedUnit,
} from '@/types/unit/UnitSerialization';

import { decodeNativeArmorType } from '@/services/conversion/BlkArmorCodes';
import {
  armorLocationsForConfiguration,
  getTotalAllocatedArmor,
  type IArmorAllocation,
} from '@/types/construction/ArmorAllocation';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { getEditorMechWeight } from '@/utils/construction/editorMechWeight';
import { validateEngineRating } from '@/utils/construction/engineCalculations';
import { getEquipmentPayloadWeight } from '@/utils/equipment/equipmentWeightAccounting';
import { isValidWeight } from '@/utils/physical/weightUtils';
import { filterUnignoredFailedEquipment } from '@/utils/validation/failedEquipmentPolicy';

import type { IRawSerializedUnit } from './unitLoaderService/types';

import {
  computeUninitializedCriticalSlotWeight,
  resolveEquipmentWeightsOrFail,
} from './UnitFactoryService.weightCatalog';
import { calculateArmorTonnage } from './unitLoaderService/armorCalculations';
import {
  mapMechLocation,
  REAR_ARMOR_FIELD_BY_LOCATION,
} from './unitLoaderService/componentMappers';
import { mapEquipmentWithDiagnostics } from './unitLoaderService/equipmentMapping';
import {
  mapMovementConfiguration,
  UnsupportedUnitConfigurationError,
} from './unitLoaderService/movementConfiguration';
import {
  isNativeMtfWithCriticalSlots,
  resolveMechFailedEquipment,
} from './unitLoaderService/mtfFailedEquipment';
import { normalizeUnitConfiguration } from './unitLoaderService/normalizeUnitConfiguration';

function hasValidArmorAllocation(
  allocation: ISerializedArmor['allocation'],
): boolean {
  for (const value of Object.values(allocation)) {
    if (typeof value === 'number') {
      if (!isValidWeight(value)) return false;
    } else if (
      typeof value === 'object' &&
      value !== null &&
      'front' in value &&
      'rear' in value
    ) {
      if (!isValidWeight(value.front) || !isValidWeight(value.rear)) {
        return false;
      }
    } else {
      return false;
    }
  }
  return true;
}

/**
 * Confirm every armored section has a resolvable non-Patchwork material code
 * so incomplete Patchwork armor fails closed rather than inheriting Standard's
 * 16 pts/ton display fallback from `calculateArmorTonnage`.
 */
function hasCompletePatchworkArmorMap(
  allocation: IArmorAllocation,
  configuration: MechConfiguration,
  armor: ISerializedArmor,
): boolean {
  const typeByLocation = armor.typeByLocation;
  if (!typeByLocation) return false;

  const resolvedLocations = new Set<keyof IArmorAllocation>();
  for (const [key, code] of Object.entries(typeByLocation)) {
    const location = mapMechLocation(key);
    if (!location) continue;
    const side = armor.techBaseByLocation?.[key];
    const material = decodeNativeArmorType(code, side === 'CLAN');
    if (!material || material === ArmorTypeEnum.PATCHWORK) continue;
    resolvedLocations.add(location);
    const rear = REAR_ARMOR_FIELD_BY_LOCATION[location];
    if (rear) resolvedLocations.add(rear);
  }

  for (const location of armorLocationsForConfiguration(configuration)) {
    if (allocation[location] > 0 && !resolvedLocations.has(location)) {
      return false;
    }
  }
  return true;
}

export interface IPreparedSerializedMechFacts {
  readonly raw: IRawSerializedUnit;
  readonly movementConfig: ReturnType<typeof mapMovementConfiguration>;
  readonly normalized: ReturnType<typeof normalizeUnitConfiguration>;
  readonly mapped: ReturnType<typeof mapEquipmentWithDiagnostics>;
  readonly resolvedEquipment: readonly IMountedEquipmentInstance[];
}

/**
 * Validate and normalize serialized BattleMech construction facts needed by
 * authoritative factory mass and Battle Value owners.
 *
 * Returns `null` whenever a required construction fact (tonnage, engine rating,
 * gyro mass, heat sink count, armor allocation/Patchwork map, jump MP/type, or
 * equipment/critical-slot entries) is missing, unknown, or non-finite so
 * downstream owners fail closed without duplicating completeness predicates.
 */
export function prepareSerializedMechFacts(
  data: ISerializedUnit,
  engine: Pick<IEngineConfiguration, 'type' | 'rating'>,
  gyro: Pick<IGyroConfiguration, 'type' | 'weight'>,
  heatSinkTotal: number,
  armorType: ArmorTypeEnum,
): IPreparedSerializedMechFacts | null {
  if (
    !isValidWeight(data.tonnage) ||
    !validateEngineRating(engine.rating).isValid ||
    !isValidWeight(gyro.weight) ||
    !isValidWeight(heatSinkTotal) ||
    !hasValidArmorAllocation(data.armor.allocation)
  ) {
    return null;
  }

  const rawJump = data.movement.jump;
  if (rawJump !== undefined && (!Number.isInteger(rawJump) || rawJump < 0)) {
    return null;
  }

  let movementConfig: ReturnType<typeof mapMovementConfiguration>;
  try {
    movementConfig = mapMovementConfiguration({
      walk: data.movement.walk,
      jump: rawJump ?? 0,
      jumpJetType: data.movement.jumpJetType,
    });
  } catch (error) {
    if (error instanceof UnsupportedUnitConfigurationError) {
      if ((rawJump ?? 0) > 0) return null;
      movementConfig = mapMovementConfiguration({
        walk: data.movement.walk,
        jump: 0,
      });
    } else {
      throw error;
    }
  }

  // Pass sanitized movement (without multi-enhancement list) so
  // normalizeUnitConfiguration does not throw on multi-enhancement units;
  // installed enhancements are weighed via equipment and critical slots.
  const raw: IRawSerializedUnit = {
    ...data,
    movement: {
      walk: data.movement.walk,
      jump: movementConfig.jumpMP,
      ...(data.movement.jumpJetType !== undefined && movementConfig.jumpMP > 0
        ? { jumpJetType: data.movement.jumpJetType }
        : {}),
    },
  };

  const normalized = normalizeUnitConfiguration(raw, []);

  const isPatchwork =
    data.armor.type.trim().toUpperCase() === 'PATCHWORK' ||
    armorType === ArmorTypeEnum.PATCHWORK;
  if (isPatchwork) {
    const allocatedPoints = getTotalAllocatedArmor(
      normalized.armorAllocation,
      normalized.configuration,
    );
    if (
      allocatedPoints > 0 &&
      !hasCompletePatchworkArmorMap(
        normalized.armorAllocation,
        normalized.configuration,
        data.armor,
      )
    ) {
      return null;
    }
  }

  const mapped = mapEquipmentWithDiagnostics(
    data.equipment,
    normalized.techBase,
    normalized.techBaseMode,
    data.criticalSlots,
    data.tonnage,
    data.isOmni === true,
    {
      configuration: normalized.configuration,
      engineType: engine.type,
      gyroType: gyro.type,
      cockpitType: normalized.cockpitType,
      armActuators: normalized.armActuators,
    },
    {
      ignoreUnresolvedSummary: isNativeMtfWithCriticalSlots(raw),
    },
  );

  // Unknown critical-slot or nocrit equipment tokens (after pinned MegaMek
  // UnitVerifierOptions.xml ignoreList filtering) leave unit facts incomplete.
  const failedCritEquipment = filterUnignoredFailedEquipment(
    resolveMechFailedEquipment(raw, []),
    { profile: 'mek' },
  );
  if (failedCritEquipment.length > 0) {
    return null;
  }

  const resolvedEquipment = resolveEquipmentWeightsOrFail(
    mapped.equipment,
    mapped.unresolvedEquipmentIds,
    data.equipment,
    normalized.techBase,
    data.tonnage,
  );
  if (!resolvedEquipment) {
    return null;
  }

  return {
    raw,
    movementConfig,
    normalized,
    mapped,
    resolvedEquipment,
  };
}

/**
 * Compute exact unrounded BattleMech total weight in tons from serialized data
 * and parsed component configurations, preserving raw ingredient precision for
 * downstream `assessUnitWeight` 0.01 t classification.
 *
 * Returns `Number.NaN` whenever any required mass fact is missing, unknown, or
 * non-finite so callers fail closed without forging zero.
 */
export function computeSerializedUnitWeight(
  data: ISerializedUnit,
  engine: IEngineConfiguration,
  gyro: IGyroConfiguration,
  heatSinks: IHeatSinkConfiguration,
  armorType: ArmorTypeEnum,
): number {
  const prepared = prepareSerializedMechFacts(
    data,
    engine,
    gyro,
    heatSinks.total,
    armorType,
  );
  if (!prepared) {
    return Number.NaN;
  }
  const { movementConfig, normalized, mapped, resolvedEquipment } = prepared;

  const armorTonnage = calculateArmorTonnage(
    normalized.armorAllocation,
    armorType,
    normalized.configuration,
    data.armor,
    data.criticalSlots,
  );
  if (!isValidWeight(armorTonnage)) {
    return Number.NaN;
  }

  const sourceOnlySlots = normalized.bvContext
    ? mapped.sourceOnlyCriticalSlots
    : [];

  const uninitializedCritWeight = computeUninitializedCriticalSlotWeight(
    sourceOnlySlots,
    data.tonnage,
  );
  if (!isValidWeight(uninitializedCritWeight)) {
    return Number.NaN;
  }

  const { weights } = getEditorMechWeight(
    data.tonnage,
    {
      engineType: engine.type,
      engineRating: engine.rating,
      gyroType: gyro.type,
      cockpitType: normalized.cockpitType,
      internalStructureType: normalized.internalStructureType,
      frankenStructure: normalized.frankenStructure,
      heatSinkType: heatSinks.type,
      heatSinkCount: heatSinks.total,
      jumpMP: movementConfig.jumpMP,
      jumpJetType: movementConfig.jumpJetType,
      lamType: normalized.lamType,
      techBase: normalized.techBase,
      equipment: resolvedEquipment,
      bvContext: normalized.bvContext
        ? {
            ...normalized.bvContext,
            equipment: resolvedEquipment,
            ...(sourceOnlySlots.length > 0 ? { sourceOnlySlots } : {}),
          }
        : undefined,
    },
    armorTonnage,
    normalized.configuration,
  );

  // Honor explicit gyro.weight if a direct calculateTotalWeight caller
  // supplied a custom override different from the derived gyro weight.
  const gyroDelta = gyro.weight - weights.gyroWeight;
  const equipmentWeight = getEquipmentPayloadWeight(resolvedEquipment);
  const rawTotalWeight =
    weights.totalStructuralWeight +
    gyroDelta +
    equipmentWeight +
    uninitializedCritWeight;

  return Number.isFinite(rawTotalWeight) ? rawTotalWeight : Number.NaN;
}
