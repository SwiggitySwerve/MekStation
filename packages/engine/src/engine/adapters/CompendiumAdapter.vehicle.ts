import { z } from 'zod';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { ITroopRoom } from '@/types/gameplay/GameSessionStateTypes';

import { decodeNativeArmorType } from '@/services/conversion/BlkArmorCodes';
import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import {
  contractVehicleToBVUnit,
  vehicleContractTurretType,
} from '@/utils/construction/contractBVUnitAdapter';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import { computeFlankMP } from '@/utils/construction/vehicle/engine';
import { computeVehicleLocationStructurePoints } from '@/utils/construction/vehicle/structure';
import { computeSupportTransportWeights } from '@/utils/construction/vehicle/supportTransport';
import { ARMORED_MOTIVE_SYSTEM_IDS } from '@/utils/construction/vehicle/variableEquipmentMass';
import { getEditorVehicleJumpMP } from '@/utils/construction/vehicle/vehicleBVMovement';
import { vehicleSixSideClass } from '@/utils/gameplay/vehicleSixSides';

import type { IAdaptedUnit } from '../types';
import type { AdaptableEquipmentItem } from './CompendiumAdapter.weapons';

import { applyInitialDamageToArmor } from './CompendiumAdapter.armor';

type VehicleCombatConstruction = Pick<
  IAdaptedUnit,
  | 'unitType'
  | 'armor'
  | 'armorTypeByLocation'
  | 'structure'
  | 'bv'
  | 'walkMP'
  | 'runMP'
  | 'jumpMP'
  | 'unitHeight'
  | 'troopRooms'
> & {
  vehicleInit: NonNullable<IAdaptedUnit['vehicleInit']>;
  equipment: readonly AdaptableEquipmentItem[];
  turret: { type: TurretType };
  secondaryTurret: { type: TurretType } | undefined;
};

export function isVehicleDefinition(unit: IFullUnit): boolean {
  const types: readonly string[] = UNIT_DEFINITION_FAMILIES.vehicles.unitTypes;
  return types.includes(unit.unitType);
}

const required = z.object({
  tonnage: z.number().positive(),
  movement: z.object({ cruiseMP: z.number().int().nonnegative() }),
});

/** One type per armored location: its patchwork code, or the vehicle's type. */
function vehicleArmorTypes(
  vehicle: ReturnType<typeof contractVehicleToBVUnit>,
): Record<string, string> {
  return Object.fromEntries(
    Object.keys(vehicle.armorByLocation).map((location) => {
      const code = vehicle.armorTypeByLocation[location];
      const patch =
        code === undefined ? undefined : decodeNativeArmorType(code, false);
      return [location, patch ?? vehicle.armorType];
    }),
  );
}

/**
 * The rooms infantry can ride in, from the vehicle's `transporters` lines. An
 * infantry bay counts its tons (InfantryBay.java:72-76).
 */
function troopRooms(
  transporters: readonly string[] | undefined,
): readonly ITroopRoom[] {
  return (transporters ?? []).flatMap((line): readonly ITroopRoom[] => {
    const [type, amount] = line.toLowerCase().split(':');
    switch (type) {
      case 'troopspace':
        return [{ kind: 'compartment', space: Number(amount) }];
      case 'infantrybay':
        return [
          {
            kind: 'infantryBay',
            space: computeSupportTransportWeights([line], false).carryingSpace,
          },
        ];
      case 'battlearmorbay':
        return [{ kind: 'battleArmorBay', space: Number(amount) }];
      default:
        return [];
    }
  });
}

/** Armor that flechettes pierce (AreaEffectHelper.java:617-622); no patchwork. */
function hasThinArmor(
  vehicle: ReturnType<typeof contractVehicleToBVUnit>,
): boolean {
  return (
    vehicle.unitType === UnitType.SUPPORT_VEHICLE &&
    (vehicle.barRating ?? 10) < 5 &&
    !Object.keys(vehicle.armorTypeByLocation).length
  );
}

/** Transport catalog construction through the existing vehicle owners. */
export function adaptVehicleConstruction(
  fullUnit: IFullUnit | IUnitContract,
  initialDamage: Record<string, number>,
): VehicleCombatConstruction {
  const definition = UnitContract.parse(fullUnit);
  const { tonnage, movement } = required.parse(definition);
  if (!definition.armor)
    throw new Error(`Vehicle '${fullUnit.id}' requires armor`);
  const source = {
    id: definition.id,
    year: definition.year,
    vehicleEditor: definition.vehicleEditor,
    motionType: definition.motionType,
    equipment: definition.equipment,
    internalType: definition.internalType,
    tonnage,
    unitType:
      definition.unitType === 'SupportVehicle'
        ? UnitType.SUPPORT_VEHICLE
        : definition.unitType,
    armor: definition.armor,
    movement: {
      ...definition.movement,
      cruiseMP: movement.cruiseMP,
      flankMP: computeFlankMP(movement.cruiseMP),
    },
  };
  const vehicle = contractVehicleToBVUnit(source);
  const armor = { ...vehicle.armorByLocation };
  applyInitialDamageToArmor(armor, initialDamage);
  const structure = Object.fromEntries(
    vehicle.structureLocations.map((location) => [
      location,
      computeVehicleLocationStructurePoints(tonnage),
    ]),
  );
  const installedTurret = vehicleContractTurretType(source);
  const turretType =
    installedTurret === undefined
      ? TurretType.NONE
      : vehicle.motionType === GroundMotionType.VTOL
        ? TurretType.CHIN
        : installedTurret;
  const vehicleInit: NonNullable<IAdaptedUnit['vehicleInit']> = {
    motionType: vehicle.motionType,
    turretType,
    engineType: definition.engine?.type,
    originalCruiseMP: vehicle.movement.cruiseMP,
    armor,
    structure,
    ...(vehicle.equipment.some(({ equipmentId }) =>
      ARMORED_MOTIVE_SYSTEM_IDS.has(
        getEquipmentEntry(equipmentId)?.id ?? equipmentId,
      ),
    )
      ? { armoredMotiveSystem: true as const }
      : {}),
    ...(hasThinArmor(vehicle) ? { thinArmor: true as const } : {}),
    ...(vehicle.equipment.some(({ equipmentId }) =>
      /^(is|cl)case\b/i.test(equipmentId),
    )
      ? { hasCase: true as const }
      : {}),
  };
  const rooms = troopRooms(definition.transporters);
  const bv = calculateBattleValueForUnit(vehicle);
  if (bv?.kind !== 'vehicle' || !Number.isFinite(bv.breakdown.final))
    throw new Error(`Vehicle '${fullUnit.id}' has no finite vehicle BV`);
  return {
    // Six-sided vehicles stand a level high (SuperHeavyTank.java:341-343,
    // LargeSupportTank.java:292-294).
    ...(vehicleSixSideClass(armor, vehicle.unitType) && { unitHeight: 1 }),
    unitType: vehicle.unitType,
    armor,
    armorTypeByLocation: vehicleArmorTypes(vehicle),
    structure,
    vehicleInit,
    ...(rooms.length > 0 && { troopRooms: rooms }),
    bv: bv.breakdown.final,
    walkMP: vehicle.movement.cruiseMP,
    runMP: vehicle.movement.flankMP,
    jumpMP: getEditorVehicleJumpMP({
      jumpMP: vehicle.movement.jumpMP,
      equipment: vehicle.equipment,
    }),
    equipment: vehicle.equipment.map((mount) => ({
      ...mount,
      id: mount.equipmentId,
    })),
    turret: { type: turretType },
    secondaryTurret:
      turretType === TurretType.DUAL ? { type: TurretType.SINGLE } : undefined,
  };
}
