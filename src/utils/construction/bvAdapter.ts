import {
  isDefinitionForFamily,
  getFamilyForUnitType,
} from '@/services/units/unitLoaderService/definitionTypes';
import {
  mapBattleArmorDefinitionToState,
  mapProtoMechDefinitionToState,
} from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createDefaultInfantryState } from '@/stores/infantryState';
import { UnitContract } from '@/types/contracts';
import { isMechUnit } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

/** Runtime BV entry point. Rules: openspec/specs/battle-value-system/spec.md. */
import type { UnitData as MechBVInput } from '../../../scripts/validate-bv-types';

import { calculateBattleValueForUnit } from './battleValueCalculations';
import {
  contractUnitToBVUnit,
  type IContractBVSource,
} from './contractBVUnitAdapter';
import { mapInfantryDefinition } from './infantry/libraryMapping';
import { calculateUnitBV as calculateMechBV } from './mechBV/calculator';

export type UnitJsonArmorAllocation = MechBVInput['armor']['allocation'];
export type UnitJsonEquipment = MechBVInput['equipment'][number] & {
  readonly rear?: boolean;
};
type OptionalLegacyFacts =
  | 'id'
  | 'chassis'
  | 'model'
  | 'configuration'
  | 'techBase'
  | 'gyro'
  | 'cockpit'
  | 'structure';
/** Historical saved designs may omit these standard/default construction fields. */
export type UnitData = Omit<
  MechBVInput,
  OptionalLegacyFacts | 'movement' | 'equipment'
> &
  Partial<Pick<MechBVInput, OptionalLegacyFacts>> & {
    readonly movement: { readonly walk: number; readonly jump?: number };
    readonly equipment: readonly UnitJsonEquipment[];
  };

export function calculateUnitBV(source: unknown): number {
  if (!hasUnitType(source)) {
    throw new Error('Missing required BV fact: unitType');
  }
  if (
    !isMechUnit(source) &&
    source.unitType !== 'Biped' &&
    source.unitType !== 'Quad'
  ) {
    const result = calculateBattleValueForUnit(projectNonMechSource(source));
    if (!result) throw new Error(`Unsupported BV unitType: ${source.unitType}`);
    if (
      (result.kind === 'dropship' || result.kind === 'capital-ship') &&
      result.breakdown.calculationScope === 'defensive-only'
    ) {
      throw new Error(
        `Incomplete ${source.unitType} BV: ${result.breakdown.incompleteReasons.join('; ')}`,
      );
    }
    return requirePositiveBV(result.breakdown.final, source.unitType);
  }
  // Legacy JSON is checked here before entering the shared mech owner.
  const unitData = source as UnitData;
  if (!Array.isArray(unitData.equipment))
    throw new Error('Missing required BV fact: equipment');
  for (const field of [
    'engine',
    'armor',
    'heatSinks',
    'movement',
    'equipment',
  ] as const) {
    if (!unitData[field]) throw new Error(`Missing required BV fact: ${field}`);
  }
  for (const [field, value] of Object.entries({
    tonnage: unitData.tonnage,
    'engine.rating': unitData.engine.rating,
    'movement.walk': unitData.movement.walk,
    'movement.jump': unitData.movement.jump ?? 0,
    'heatSinks.count': unitData.heatSinks.count,
  })) {
    if (
      field === 'tonnage'
        ? !Number.isFinite(value) || value <= 0
        : !Number.isSafeInteger(value) || value < 0
    )
      throw new Error(`Invalid BattleMech BV input: ${field}`);
  }
  for (const [field, value] of Object.entries({
    'engine.type': unitData.engine.type,
    'armor.type': unitData.armor.type,
    'heatSinks.type': unitData.heatSinks.type,
    'gyro.type': unitData.gyro == null ? 'STANDARD' : unitData.gyro.type,
    'structure.type':
      unitData.structure == null ? 'STANDARD' : unitData.structure.type,
  })) {
    if (typeof value !== 'string' || !value)
      throw new Error(`Missing required BV fact: ${field}`);
  }
  if (!unitData.armor.allocation)
    throw new Error('Missing required BV fact: armor.allocation');
  assertMechArmorAllocation(unitData.armor.allocation);
  const input: MechBVInput = {
    ...unitData,
    id: unitData.id ?? 'bv-adapter-unit',
    chassis: unitData.chassis ?? 'Unknown',
    model: unitData.model ?? 'Unknown',
    configuration:
      unitData.configuration ??
      (unitData.unitType === 'Quad' ? 'Quad' : 'Biped'),
    techBase: unitData.techBase ?? 'INNER_SPHERE',
    gyro: unitData.gyro ?? { type: 'STANDARD' },
    cockpit: unitData.cockpit ?? 'STANDARD',
    structure: unitData.structure ?? { type: 'STANDARD' },
    armor: { ...unitData.armor, allocation: { ...unitData.armor.allocation } },
    movement: { ...unitData.movement, jump: unitData.movement.jump ?? 0 },
    equipment: [...unitData.equipment],
  };
  const bv = calculateMechBV(input, input.id).bv;
  return requirePositiveBV(bv, 'BattleMech', input.id);
}

/** Reject corrupt location values before the armor sum can ignore them. */
function assertMechArmorAllocation(allocation: UnitJsonArmorAllocation) {
  const invalid = 'Invalid BattleMech BV input: armor.allocation';
  if (
    typeof allocation !== 'object' ||
    Array.isArray(allocation) ||
    !Object.keys(allocation).length
  )
    throw new Error(invalid);
  const validPoints = (points: number) =>
    Number.isSafeInteger(points) && points >= 0;
  for (const [location, value] of Object.entries(allocation)) {
    const valid =
      typeof value === 'number'
        ? validPoints(value)
        : value &&
          typeof value === 'object' &&
          validPoints(value.front) &&
          validPoints(value.rear);
    if (!valid) throw new Error(`${invalid}.${location}`);
  }
}

function hasUnitType(source: unknown): source is { readonly unitType: string } {
  return (
    typeof source === 'object' &&
    source !== null &&
    'unitType' in source &&
    typeof source.unitType === 'string'
  );
}

function requirePositiveBV(bv: unknown, unitType: string, id?: string): number {
  if (typeof bv !== 'number' || !Number.isFinite(bv) || bv <= 0)
    throw new Error(`Invalid ${unitType} BV${id ? ` for ${id}` : ''}: ${bv}`);
  return bv;
}

/** BLKTankFile.java:200-233; BVCalculator.java:103-139 (48fcb2f64).
 * Serialized construction facts must reach their existing family projection.
 */
function projectNonMechSource(source: { readonly unitType: string }) {
  const family = getFamilyForUnitType(source.unitType);
  // A projected domain unit carries its armor total. A damaged serialized
  // definition missing the whole armor object must not take that path.
  const armoredFamily =
    family === 'vehicles' || family === 'aerospace' || family === 'capital';
  if (
    armoredFamily &&
    (!('armor' in source) || source.armor == null) &&
    ('schemaVersion' in source || !('totalArmorPoints' in source))
  ) {
    throw new Error('Missing required BV fact: armor');
  }
  const serialized =
    'platoon' in source ||
    ('armor' in source &&
      source.armor !== null &&
      typeof source.armor === 'object' &&
      !Array.isArray(source.armor));
  if (family === undefined || !serialized) return source;
  const unit = UnitContract.parse(source);
  if (isDefinitionForFamily('battlearmor', unit))
    return {
      unitType: UnitType.BATTLE_ARMOR,
      editorState: mapBattleArmorDefinitionToState(unit),
    };
  if (isDefinitionForFamily('protomechs', unit))
    return {
      unitType: UnitType.PROTOMECH,
      editorState: mapProtoMechDefinitionToState(unit),
    };
  if (isDefinitionForFamily('infantry', unit)) {
    const config = mapInfantryDefinition(unit);
    return {
      unitType: UnitType.INFANTRY,
      editorState: { ...createDefaultInfantryState(config), ...config },
    };
  }
  const { tonnage, movement, armor } = unit;
  if (tonnage === undefined)
    throw new Error('Missing required BV fact: tonnage');
  if (!movement) throw new Error('Missing required BV fact: movement');
  if (!armor) throw new Error('Missing required BV fact: armor');
  if (family === 'capital' || family === 'aerospace') {
    if (!armor.byArc || !Object.keys(armor.byArc).length)
      throw new Error('Missing required BV fact: armor.byArc');
    if (family === 'capital') {
      if (!Number.isFinite(tonnage) || tonnage <= 0)
        throw new Error('Invalid capital BV input: tonnage');
      if (
        unit.structuralIntegrity === undefined ||
        unit.structuralIntegrity < 1
      )
        throw new Error('Invalid capital BV input: structuralIntegrity');
    }
  }
  return contractUnitToBVUnit({
    ...unit,
    tonnage,
    armor,
    movement: movement as IContractBVSource['movement'],
  });
}
