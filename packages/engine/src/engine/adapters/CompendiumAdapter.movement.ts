import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type {
  IMovementStandUpCapability,
  IMovementWaterCapability,
  IInfantryMovementTraits,
  MovementHeatProfile,
  MovementMotiveMode,
  MovementPavementRoadBonusProfile,
  MovementTerrainProfile,
  MovementUnitHeightProfile,
} from '@/types/gameplay/HexGridInterfaces';

import { hasHardenedLegArmor } from '@/simulation/runner/UnitHydrationArmor';
import { calculateMechRunMP } from '@/utils/construction/mechMovement';

import {
  booleanField,
  normalizedKey,
  numberField,
  recordField,
} from './CompendiumAdapter.fields';
import {
  movementUnitHeightProfileFromUnitData,
  unitHeightFromUnitData,
} from './CompendiumAdapter.movementHeight';
import { infantryMovementFromUnitData } from './CompendiumAdapter.movementInfantry';
import {
  movementHeatProfileFromUnitData,
  movementModeFromUnitData,
  movementTerrainProfileFromUnitData,
  pavementRoadBonusProfileFromUnitData,
  standUpCapabilityFromUnitData,
} from './CompendiumAdapter.movementProfiles';
import { turnsAreFreeFromUnitData } from './CompendiumAdapter.turnRules';
import { waterCapabilityFromUnitData } from './CompendiumAdapter.waterGear';

export interface AdaptedMovementState {
  walkMP: number;
  landMP?: number;
  landedMP?: number;
  runMP: number;
  hardenedLegArmor?: boolean;
  jumpMP: number;
  movementMode?: MovementMotiveMode;
  movementHeatProfile?: MovementHeatProfile;
  movementTerrainProfile?: MovementTerrainProfile;
  turnsAreFree?: boolean;
  pavementRoadBonusProfile?: MovementPavementRoadBonusProfile;
  unitHeight?: number;
  unitHeightProfile?: MovementUnitHeightProfile;
  waterCapability?: IMovementWaterCapability;
  standUpCapability?: IMovementStandUpCapability;
  infantryTraits?: IInfantryMovementTraits;
}

export function calculateMovement(
  unitData: Record<string, unknown>,
): AdaptedMovementState {
  const movement = recordField(unitData.movement);
  const infantry = infantryMovementFromUnitData(unitData);
  const walkMP =
    infantry?.walkMP ??
    numberField(movement, 'walk', 'walkMP', 'groundMP', 'cruiseMP') ??
    numberField(unitData, 'walkMP', 'groundMP', 'cruiseMP') ??
    0;
  const explicitRunMP =
    numberField(movement, 'run', 'runMP', 'flankMP') ??
    numberField(unitData, 'runMP', 'flankMP');
  const jumpMP =
    infantry?.jumpMP ??
    numberField(movement, 'jump', 'jumpMP', 'jumpingMP') ??
    numberField(unitData, 'jumpMP', 'jumpingMP') ??
    0;
  const hardenedLegArmor = hasHardenedLegArmor(
    unitData as unknown as IFullUnit,
  );
  const runMP =
    explicitRunMP ?? deriveRunMP(unitData, walkMP, hardenedLegArmor);
  const movementMode =
    infantry?.movementMode ?? movementModeFromUnitData(unitData);
  const movementHeatProfile = movementHeatProfileFromUnitData(unitData);
  const movementTerrainProfile = movementTerrainProfileFromUnitData(unitData);
  const turnsAreFree = turnsAreFreeFromUnitData(unitData);
  const pavementRoadBonusProfile =
    pavementRoadBonusProfileFromUnitData(unitData);
  const unitHeight = unitHeightFromUnitData(unitData);
  const unitHeightProfile = movementUnitHeightProfileFromUnitData(unitData);
  const waterCapability = waterCapabilityFromUnitData(unitData);
  const standUpCapability = standUpCapabilityFromUnitData(unitData);
  return {
    walkMP,
    ...(infantry?.landMP !== undefined ? { landMP: infantry.landMP } : {}),
    ...(infantry?.landedMP !== undefined
      ? { landedMP: infantry.landedMP }
      : {}),
    runMP,
    jumpMP,
    ...(hardenedLegArmor ? { hardenedLegArmor } : {}),
    ...(movementMode ? { movementMode } : {}),
    ...(movementHeatProfile ? { movementHeatProfile } : {}),
    ...(movementTerrainProfile ? { movementTerrainProfile } : {}),
    ...(infantry?.traits ? { infantryTraits: infantry.traits } : {}),
    ...(turnsAreFree ? { turnsAreFree } : {}),
    ...(pavementRoadBonusProfile ? { pavementRoadBonusProfile } : {}),
    ...(unitHeight !== undefined ? { unitHeight } : {}),
    ...(unitHeightProfile ? { unitHeightProfile } : {}),
    ...(waterCapability ? { waterCapability } : {}),
    ...(standUpCapability ? { standUpCapability } : {}),
  };
}

function deriveRunMP(
  unitData: Record<string, unknown>,
  walkMP: number,
  hardenedLegArmor: boolean,
): number {
  const unitType = normalizedKey(unitData.unitType);
  const fastInfantryMove = tacOpsFastInfantryMoveEnabled(unitData);

  if (unitType === 'infantry') {
    return fastInfantryMove ? (walkMP > 0 ? walkMP + 1 : walkMP + 2) : walkMP;
  }
  if (unitType === 'battlearmor') {
    return fastInfantryMove ? walkMP + 1 : walkMP;
  }

  return calculateMechRunMP(walkMP, { hardenedArmor: hardenedLegArmor });
}

function tacOpsFastInfantryMoveEnabled(
  unitData: Record<string, unknown>,
): boolean {
  const movement = recordField(unitData.movement);
  const fieldNames = [
    'tacOpsFastInfantryMove',
    'tacOpsFastInfantryMovement',
    'fastInfantryMove',
    'fastInfantryMovement',
    'fastInfantry',
  ] as const;
  return (
    booleanField(unitData, ...fieldNames) ||
    (movement !== undefined && booleanField(movement, ...fieldNames))
  );
}
