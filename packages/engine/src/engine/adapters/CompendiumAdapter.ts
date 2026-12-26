/**
 * Compendium Adapter
 * Converts compendium unit data to IUnitGameState for the game engine.
 */

import type { CustomCombatSnapshot } from '@/types/contracts/CustomCombatSnapshot';
import type { ISerializedStructure } from '@/types/unit/UnitSerialization';

import {
  type IFullUnit,
  getCanonicalUnitService,
} from '@/services/units/CanonicalUnitService';
import {
  parseCustomCombatDefinition,
  isCustomCombatReference,
} from '@/services/units/customCombatDefinition';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { getFamilyForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import {
  hydrateAmmoStateFromFullUnit,
  oneShotAmmoState,
} from '@/simulation/runner/UnitHydrationAmmo';
import {
  hydrateArmorTypeByLocationFromFullUnit,
  mechArmorAllocation,
  mechStructureByLocation,
} from '@/simulation/runner/UnitHydrationArmor';
import { hydratePilotingCockpitFromFullUnit } from '@/simulation/runner/UnitHydrationCockpit';
import { hydrateCriticalSlotManifestFromFullUnit } from '@/simulation/runner/UnitHydrationCriticalSlots';
import { hydrateC3EquipmentFromFullUnit } from '@/simulation/runner/UnitHydrationElectronics';
import { criticalSlotsFromFullUnit } from '@/simulation/runner/UnitHydrationEquipment';
import { hydrateInitiativeEquipmentFromFullUnit } from '@/simulation/runner/UnitHydrationInitiative';
import { hydrateHeatSinksFromFullUnit } from '@/simulation/runner/UnitHydrationMovement';
import { hydrateDNICockpitModFromFullUnit } from '@/simulation/runner/UnitHydrationNeuralInterface';
import { GameSide, LockState } from '@/types/gameplay/GameSessionInterfaces';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import { getMechCrewRoles } from '@/types/pilot/MechCrewType';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { assertCombatFamily } from '@/types/unit/CombatUnitFamily';
import {
  formatUnitReference,
  parseUnitReference,
} from '@/types/unit/UnitIndex';
import { withAddedGunRounds } from '@/utils/construction/infantry/addedGunRounds';
import { ammoFromWeapons } from '@/utils/gameplay/ammoTracking/weapons';
import { mekCrewType } from '@/utils/gameplay/crewFatigue';
import { sharePending } from '@/utils/loadTogether';

import type {
  CustomUnitDefinitionReader,
  IAdaptedUnit,
  IAdaptUnitOptions,
} from '../types';

import { tryAdaptAerospaceUnit } from './CompendiumAdapter.aerospace';
import { airDoom, airSeal } from './CompendiumAdapter.air';
import {
  applyInitialDamageToArmor,
  extractArmor,
  recordedArmorTypes,
} from './CompendiumAdapter.armor';
import { quadVeeConversionModeFromUnitData } from './CompendiumAdapter.conversionModes';
import {
  mekEquipment,
  unitEquipment,
  squadEquipment,
  vehicleOrFighterEquipment,
} from './CompendiumAdapter.equipment';
import { recordField, stringField } from './CompendiumAdapter.fields';
import { mekWeaponKeys, mountMekWeapons } from './CompendiumAdapter.mekMounts';
import {
  type AdaptedMovementState,
  calculateMovement,
} from './CompendiumAdapter.movement';
import {
  adaptProtoMechConstruction,
  isProtoMechDefinition,
} from './CompendiumAdapter.protoMech';
import {
  adaptSmallUnitConstruction,
  squadAmmoState,
} from './CompendiumAdapter.smallUnits';
import {
  isRepresentedUnitType,
  mekChassisIdentityFromUnitData,
} from './CompendiumAdapter.unitIdentity';
import {
  adaptVehicleConstruction,
  isVehicleDefinition,
} from './CompendiumAdapter.vehicle';
import {
  ammoConstructionFromState,
  battleWeapons,
  type AdaptableEquipmentItem,
  extractWeapons,
  vehiclePods,
} from './CompendiumAdapter.weapons';
import { mekWeaponTechnology } from './CompendiumAdapter.weaponTechnology';

function adaptedUnitOptionalState(
  movement: AdaptedMovementState,
  gyroType: string | undefined,
  initiativeEquipment: IAdaptedUnit['initiativeEquipment'],
  c3Equipment: IAdaptedUnit['c3Equipment'],
): Partial<IAdaptedUnit> {
  const {
    landMP,
    landedMP,
    hardenedLegArmor,
    movementMode,
    movementHeatProfile,
    movementTerrainProfile,
    turnsAreFree,
    pavementRoadBonusProfile,
    unitHeight,
    unitHeightProfile,
    waterCapability,
    standUpCapability,
    infantryTraits,
  } = movement;

  return {
    ...(landMP !== undefined ? { landMP } : {}),
    ...(landedMP !== undefined ? { landedMP } : {}),
    ...(hardenedLegArmor ? { hardenedLegArmor } : {}),
    ...(movementMode ? { movementMode } : {}),
    ...(movementHeatProfile ? { movementHeatProfile } : {}),
    ...(movementTerrainProfile ? { movementTerrainProfile } : {}),
    ...(turnsAreFree ? { turnsAreFree } : {}),
    ...(pavementRoadBonusProfile ? { pavementRoadBonusProfile } : {}),
    ...(unitHeight !== undefined ? { unitHeight } : {}),
    ...(unitHeightProfile ? { unitHeightProfile } : {}),
    ...(waterCapability ? { waterCapability } : {}),
    ...(standUpCapability ? { standUpCapability } : {}),
    ...(infantryTraits ? { infantryTraits } : {}),
    ...(gyroType ? { gyroType } : {}),
    ...(initiativeEquipment ? { initiativeEquipment } : {}),
    ...(c3Equipment && c3Equipment.length > 0 ? { c3Equipment } : {}),
  };
}

/**
 * The one builder of a battle unit: every fact the combat rules read from a
 * unit's construction is filled here, for live, hosted, campaign and
 * simulated battles alike.
 */
export function adaptUnitFromData(
  source: IFullUnit,
  options: IAdaptUnitOptions = {},
): IAdaptedUnit {
  const fullUnit = withAddedGunRounds(source);
  return {
    ...adaptConstruction(fullUnit, options),
    ...airDoom(fullUnit),
    ...airSeal(fullUnit),
  };
}

function adaptConstruction(
  fullUnit: IFullUnit,
  options: IAdaptUnitOptions,
): IAdaptedUnit {
  assertCombatFamily(options.family);
  // A missing optional family selector is distinct from an unknown chassis.
  const armorAllocation = recordField(recordField(fullUnit.armor)?.allocation);
  const family = getFamilyForUnitType(fullUnit.unitType);
  if (family) assertCombatFamily(family);
  else if (!armorAllocation || !isRepresentedUnitType(fullUnit.unitType))
    throw new Error(`Unsupported combat unit family: ${fullUnit.unitType}`);
  const aerospace = tryAdaptAerospaceUnit(fullUnit, options);
  const hasDNICockpitMod = hydrateDNICockpitModFromFullUnit(fullUnit);
  const nativeHardware =
    hasDNICockpitMod !== undefined ? { hasDNICockpitMod } : {};
  if (aerospace)
    return {
      ...aerospace,
      ...nativeHardware,
      ...unitEquipment(fullUnit),
      ...vehicleOrFighterEquipment(fullUnit, aerospace.weapons),
    };
  const side = options.side ?? GameSide.Player;
  const position = options.position ?? { q: 0, r: 0 };
  const facing =
    options.facing ?? (side === GameSide.Player ? Facing.North : Facing.South);
  const initialDamage = options.initialDamage ?? {};
  const smallUnit = adaptSmallUnit(
    fullUnit,
    { side, position, facing },
    initialDamage,
    options.secret,
  );
  if (smallUnit) return smallUnit;
  const isVehicle = isVehicleDefinition(fullUnit);
  if (options.family === 'vehicles' && !isVehicle)
    throw new Error(`Unit '${fullUnit.id}' is not a vehicle definition`);
  const vehicle = isVehicle
    ? adaptVehicleConstruction(fullUnit, initialDamage)
    : undefined;

  const unitData = fullUnit as Record<string, unknown>;
  const chassisIdentity = !vehicle
    ? mekChassisIdentityFromUnitData(unitData)
    : undefined;
  const cockpitType = hydratePilotingCockpitFromFullUnit(fullUnit);
  // A QuadVee is a four-legged 'Mech in both modes (BTObject.isQuadMek).
  const isQuad = chassisIdentity === 'quad' || chassisIdentity === 'quadvee';
  const isTripod = chassisIdentity === 'tripod';
  const conversionMode =
    chassisIdentity === 'quadvee'
      ? quadVeeConversionModeFromUnitData(unitData)
      : undefined;
  const tonnage = (unitData.tonnage as number) ?? 50;
  const heatSinks = hydrateHeatSinksFromFullUnit(fullUnit);
  const crewType = mekCrewType(chassisIdentity, tonnage, unitData.cockpit);
  const armor =
    vehicle?.armor ?? extractArmor(mechArmorAllocation(fullUnit) ?? {});
  if (!vehicle) applyInitialDamageToArmor(armor, initialDamage);
  const armorTypes = recordedArmorTypes(
    vehicle?.armorTypeByLocation ??
      hydrateArmorTypeByLocationFromFullUnit(fullUnit, armor),
  );

  const structure =
    vehicle?.structure ??
    mechStructureByLocation(
      tonnage,
      isTripod ? MechConfiguration.TRIPOD : unitData.configuration,
      unitData.structure as ISerializedStructure | undefined,
    );
  const rawEquipment =
    vehicle?.equipment ??
    (unitData.equipment as AdaptableEquipmentItem[] | undefined) ??
    [];
  const criticalSlots = criticalSlotsFromFullUnit(fullUnit);
  const weapons = chassisIdentity
    ? mountMekWeapons(
        extractWeapons(rawEquipment, fullUnit.id, unitData, {
          technologyOf: mekWeaponTechnology(unitData.techBase, criticalSlots),
          secret: options.secret,
        }),
        criticalSlots,
      )
    : extractWeapons(
        rawEquipment,
        fullUnit.id,
        vehicle ? { ...unitData, ...vehicle } : unitData,
        { secret: options.secret },
      );
  const pods = vehicle ? vehiclePods(vehicle.equipment, fullUnit.id) : [];
  const initiativeEquipment = hydrateInitiativeEquipmentFromFullUnit(fullUnit);
  const c3Equipment = hydrateC3EquipmentFromFullUnit(fullUnit);
  const movement = {
    ...calculateMovement(unitData),
    ...(vehicle
      ? { walkMP: vehicle.walkMP, runMP: vehicle.runMP, jumpMP: vehicle.jumpMP }
      : {}),
    ...(vehicle?.unitHeight ? { unitHeight: vehicle.unitHeight } : {}),
  };
  const gyroType = gyroTypeFromUnitData(unitData);
  const ammoState = {
    ...hydrateAmmoStateFromFullUnit(fullUnit),
    ...oneShotAmmoState(weapons),
  };
  const ammo = ammoFromWeapons(weapons, ammoState);
  // Real critical layout (catalog or saved custom unit), not the legacy
  // XL-shaped default manifest (L0-06).
  const criticalSlotManifest = vehicle
    ? undefined
    : hydrateCriticalSlotManifestFromFullUnit(fullUnit, weapons);
  const ammoConstruction = ammoConstructionFromState(ammoState, weapons);

  const adapted: IAdaptedUnit = {
    ...nativeHardware,
    id: fullUnit.id,
    unitType: vehicle?.unitType ?? fullUnit.unitType,
    ...(isQuad ? { isQuad: true } : {}),
    ...(isTripod ? { isTripod: true } : {}),
    ...(cockpitType ? { cockpitType } : {}),
    ...(crewType
      ? { crewType, crewSlots: getMechCrewRoles(crewType).length }
      : {}),
    ...unitEquipment(fullUnit),
    ...(chassisIdentity ? mekEquipment(fullUnit, criticalSlotManifest) : {}),
    ...(vehicle ? vehicleOrFighterEquipment(fullUnit, weapons) : {}),
    ...(conversionMode !== undefined ? { conversionMode } : {}),
    ...(vehicle ? { vehicleInit: vehicle.vehicleInit, bv: vehicle.bv } : {}),
    ...(vehicle?.troopRooms ? { troopRooms: vehicle.troopRooms } : {}),
    ...(pods.length > 0 ? { vehiclePods: pods } : {}),
    side,
    position,
    facing,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    heatSinks: heatSinks.count,
    heatSinkType: heatSinks.kind,
    armor,
    ...armorTypes,
    structure,
    startingInternalStructure: { ...structure },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo,
    ammoState,
    ammoConstruction,
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    hasRetreated: false,
    hasEjected: false,
    lockState: LockState.Pending,
    tonnage,
    weapons: battleWeapons(chassisIdentity ? mekWeaponKeys(weapons) : weapons),
    walkMP: movement.walkMP,
    runMP: movement.runMP,
    jumpMP: movement.jumpMP,
    ...(criticalSlotManifest !== undefined ? { criticalSlotManifest } : {}),
  };
  return {
    ...adapted,
    ...adaptedUnitOptionalState(
      movement,
      gyroType,
      initiativeEquipment,
      c3Equipment,
    ),
  };
}

/**
 * A platoon, a squad or a ProtoMech ready for battle; undefined for any other
 * unit.
 */
function adaptSmallUnit(
  fullUnit: IFullUnit,
  placement: Pick<IAdaptedUnit, 'side' | 'position' | 'facing'>,
  initialDamage: Readonly<Record<string, number>>,
  secret = false,
): IAdaptedUnit | undefined {
  const protoMech = isProtoMechDefinition(fullUnit)
    ? adaptProtoMechConstruction(fullUnit, secret)
    : undefined;
  if (protoMech) applyInitialDamageToArmor(protoMech.armor, initialDamage);
  const construction =
    protoMech ?? adaptSmallUnitConstruction(fullUnit, secret);
  if (!construction) return undefined;
  const { weapons, ...facts } = construction;
  const movement = {
    ...calculateMovement({ ...fullUnit }),
    ...(protoMech && {
      walkMP: protoMech.walkMP,
      runMP: protoMech.runMP,
      jumpMP: protoMech.jumpMP,
    }),
  };
  const ammoState = {
    ...hydrateAmmoStateFromFullUnit(fullUnit),
    ...('battleArmorInit' in facts ? squadAmmoState(fullUnit, weapons) : {}),
    ...oneShotAmmoState(
      weapons,
      'battleArmorInit' in facts ? facts.battleArmorInit.squadSize : undefined,
    ),
  };
  return {
    ...facts,
    ...placement,
    id: fullUnit.id,
    ...unitEquipment(fullUnit),
    ...('battleArmorInit' in facts ? squadEquipment(fullUnit, weapons) : {}),
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    heatSinks: 0,
    startingInternalStructure: { ...facts.structure },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: ammoFromWeapons(weapons, ammoState),
    ammoState,
    ammoConstruction: ammoConstructionFromState(ammoState, weapons),
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    hasRetreated: false,
    hasEjected: false,
    lockState: LockState.Pending,
    weapons: battleWeapons(weapons),
    walkMP: movement.walkMP,
    runMP: movement.runMP,
    jumpMP: movement.jumpMP,
    ...adaptedUnitOptionalState(movement, undefined, undefined, undefined),
  };
}

function gyroTypeFromUnitData(
  unitData: Record<string, unknown>,
): string | undefined {
  const gyro = recordField(unitData.gyro);
  return (
    stringField(unitData, 'gyroType', 'gyro_type') ??
    stringField(gyro, 'type', 'gyroType', 'gyro_type')
  );
}

/**
 * Asynchronously load a unit by ID from the compendium and adapt it.
 * Null means the catalog has no such unit. A catalog that cannot be read
 * throws, so no caller mistakes it for a missing unit. Unsupported custom-*
 * refs throw.
 */
export async function adaptUnit(
  unitId: string,
  options: IAdaptUnitOptions = {},
  readCustom?: CustomUnitDefinitionReader,
): Promise<IAdaptedUnit | null> {
  const reference = parseUnitReference(unitId, options.family);
  assertCombatFamily(reference.family);
  if (isCustomCombatReference(unitId)) {
    const read = readCustom ?? defaultReadCustom;
    return adaptCustomCombatDesign(
      unitId,
      reference,
      await read(reference.id),
      options,
    );
  }
  const service = getCanonicalUnitService();
  const fullUnit = await service.getById(unitId, {
    ...(options.family ? { family: options.family } : {}),
    strict: true,
  });
  if (!fullUnit) return null;
  return adaptUnitFromData(fullUnit, options);
}

/**
 * The single owner of saved custom design validation and adaptation, shared by
 * `adaptUnit` and pinned assigned constructions. Synchronous and client-safe:
 * the caller supplies the design payload. Throws for an unsupported family,
 * then for a design that is missing, invalid or unsupported for combat, naming
 * `unitRef` as given. Results carry the validated snapshot last as
 * `customUnitDefinition`.
 */
export function adaptCustomCombatDesign(
  unitRef: string,
  reference: ReturnType<typeof parseUnitReference>,
  design: unknown,
  options: IAdaptUnitOptions = {},
): IAdaptedUnit {
  assertCombatFamily(reference.family);
  const definition = parseCustomCombatDefinition(
    design,
    formatUnitReference(reference.id, reference.family),
  );
  if (!definition) {
    throw new Error(
      'Saved custom unit ' +
        unitRef +
        ' is missing, invalid or unsupported for combat.',
    );
  }
  return {
    ...adaptUnitFromData(fullUnitFromCustomSnapshot(definition), options),
    customUnitDefinition: definition,
  };
}

/** Units of one design loaded together read the saved design once. */
const defaultReadCustom = sharePending((id: string) =>
  customUnitApiService.getById(id),
);

/**
 * Single custom-boundary conversion into the catalog adapter view.
 * `IFullUnit.armor` is a legacy flat map; nested snapshot armor/movement stay
 * on the object and are read by `adaptUnitFromData` via its record view.
 */
export function fullUnitFromCustomSnapshot(
  definition: CustomCombatSnapshot,
): IFullUnit {
  return definition as unknown as IFullUnit;
}
