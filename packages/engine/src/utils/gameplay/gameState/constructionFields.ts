/**
 * The construction facts a unit carries into battle under one name: the
 * adapted catalog unit has them, `GameCreated` records them and the unit's
 * battle state holds them. The splice onto the recorded unit
 * (`InteractiveSession.setup`) and the fold (`createInitialUnitState`) both
 * walk this list, so a fact named here reaches the rules in every battle.
 */
import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

export const CONSTRUCTION_FIELDS = [
  'activeProbes',
  'apolloWeaponIds',
  'armorTypeByLocation',
  'autoEject',
  'capacitorWeaponIds',
  'c3Equipment',
  'caseProtection',
  'cockpitType',
  'conversionMode',
  'crewType',
  'criticalSlotManifest',
  'ecmSuites',
  'gyroType',
  'hasBlueShield',
  'hasDNICockpitMod',
  'hasIndustrialStructure',
  'hasIndustrialTSM',
  'hasMASC',
  'hasRadicalHeatSinks',
  'hasSearchlight',
  'hasStealthArmor',
  'hasSupercharger',
  'hasTSM',
  'heatSinks',
  'heatSinkType',
  'initiativeEquipment',
  'isQuad',
  'isTripod',
  'leftArmHasClaw',
  'leftArmHasTalons',
  'leftLegHasTalons',
  'mineDispensers',
  'nonFusionEngine',
  'partialWingJumpBonus',
  'rightArmHasClaw',
  'rightArmHasTalons',
  'rightLegHasTalons',
  'smallUnitWeaponsById',
  'terrainGear',
  'standsWithoutHeat',
  'structureTypeByLocation',
  'targetingComputerEquipment',
  'unlikeLegsModifier',
  'tonnage',
  'transportMass',
  'troopRooms',
  'unitQuirks',
  'clanSensors',
  'weaponFirepowerById',
  'weaponLocationById',
  'weaponQuirks',
] as const satisfies readonly (keyof IGameUnit & keyof IUnitGameState)[];

type ConstructionField = (typeof CONSTRUCTION_FIELDS)[number];
export type ConstructionFacts = Pick<IUnitGameState, ConstructionField>;

/** The construction facts `source` has and `recorded` does not. */
export function constructionFacts(
  source: ConstructionFacts,
  recorded: ConstructionFacts = {},
): ConstructionFacts {
  return Object.fromEntries(
    CONSTRUCTION_FIELDS.filter(
      (field) => recorded[field] === undefined && source[field] !== undefined,
    ).map((field) => [field, source[field]]),
  ) as ConstructionFacts;
}
