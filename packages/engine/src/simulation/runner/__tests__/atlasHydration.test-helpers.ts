import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { catalogUnitById } from '@/__tests__/helpers/catalogUnits.test-helpers';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { AttackAI } from '@/simulation/ai/AttackAI';
import {
  CriticalEffectType,
  Facing,
  FiringArc,
  GameSide,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';
import { resolveCriticalHits } from '@/utils/gameplay/criticalHitResolution';
import { calculateCommandConsoleInitiativeBonus } from '@/utils/gameplay/initiativeModifiers';

import { runnerConstruction } from '../SimulationRunner.nativeUnits';
import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import {
  createMinimalUnitState,
  toCatalogAIUnitState,
} from '../SimulationRunnerSupport';
import {
  hydrateArmorFromFullUnit,
  hydrateActiveProbesFromFullUnit,
  hydrateC3EquipmentFromFullUnit,
  hydrateECMSuitesFromFullUnit,
  hydrateEdgePointsFromFullUnit,
  hydrateHasMASCFromFullUnit,
  hydrateHasStealthArmorFromFullUnit,
  hydrateHasSuperchargerFromFullUnit,
  hydrateHasTSMFromFullUnit,
  hydrateHeatSinksFromFullUnit,
  hydrateInitiativeEquipmentFromFullUnit,
  hydratePilotAbilitiesFromFullUnit,
  hydratePartialWingJumpBonusFromFullUnit,
  hydrateTargetingComputerEquipmentFromFullUnit,
  hydrateClawStateFromFullUnit,
  hydrateCriticalSlotManifestFromFullUnit,
  hydrateTalonStateFromFullUnit,
  resolveCatalogDamage,
  type IHydratedUnitData,
} from '../UnitHydration';
import { mechStructureByLocation } from '../UnitHydrationArmor';

const ATLAS_TONNAGE = 100;
const LOCUST_TONNAGE = 20;
// Canonical totals from the Atlas AS7-D / Locust LCT-1V catalog JSONs.
// Atlas: HD=9 + LA=34 + RA=34 + LL=41 + RL=41 + CT=47+14 + LT=32+10 + RT=32+10 = 304
// Locust: HD=8 + LA=4 + RA=4 + LL=8 + RL=8 + CT=10+2 + LT=8+2 + RT=8+2 = 64
const ATLAS_CANONICAL_TOTAL_ARMOR = 304;
const LOCUST_CANONICAL_TOTAL_ARMOR = 64;
const ATLAS_CANONICAL_HEAT_SINKS = 20;

export {
  ATLAS_CANONICAL_HEAT_SINKS,
  ATLAS_CANONICAL_TOTAL_ARMOR,
  ATLAS_TONNAGE,
  AttackAI,
  CriticalEffectType,
  DEFAULT_COMPONENT_DAMAGE,
  Facing,
  FiringArc,
  GameSide,
  GroundMotionType,
  LOCUST_CANONICAL_TOTAL_ARMOR,
  LOCUST_TONNAGE,
  calculateCommandConsoleInitiativeBonus,
  runnerConstruction,
  createMinimalUnitState,
  catalogUnitById,
  hydrateActiveProbesFromFullUnit,
  hydrateArmorFromFullUnit,
  hydrateC3EquipmentFromFullUnit,
  hydrateClawStateFromFullUnit,
  hydrateCriticalSlotManifestFromFullUnit,
  hydrateECMSuitesFromFullUnit,
  hydrateEdgePointsFromFullUnit,
  hydrateHasMASCFromFullUnit,
  hydrateHasStealthArmorFromFullUnit,
  hydrateHasSuperchargerFromFullUnit,
  hydrateHasTSMFromFullUnit,
  hydrateHeatSinksFromFullUnit,
  hydrateInitiativeEquipmentFromFullUnit,
  adaptUnitFromData,
  toMovementCapability,
  hydratePartialWingJumpBonusFromFullUnit,
  hydratePilotAbilitiesFromFullUnit,
  mechStructureByLocation,
  hydrateTalonStateFromFullUnit,
  hydrateTargetingComputerEquipmentFromFullUnit,
  resolveCatalogDamage,
  resolveCriticalHits,
  toCatalogAIUnitState,
};
export type { IFullUnit, IHydratedUnitData };
