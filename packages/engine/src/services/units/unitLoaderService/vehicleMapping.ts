import { z } from 'zod';

import type { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import type { TechBase } from '@/types/enums/TechBase';

import {
  blkEngineCode,
  decodeBlkVehicleEngine,
} from '@/services/conversion/blkEngineIdentity';
import { resolveVehicleContractLocation } from '@/services/conversion/vehicleContractLocations';
import { mapVehicleTurretContext } from '@/services/conversion/vehicleTurretContext';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { resolveBarMaterialRating } from '@/types/construction/SupportArmorCodes';
import { UnitContract } from '@/types/contracts';
import { EquipmentCategory } from '@/types/equipment';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  TurretType,
  type IVehicleMountedEquipment,
} from '@/types/unit/VehicleInterfaces';
import { parseVehicleEditor } from '@/types/unit/VehicleSerialization';
import { setTurretTypeLogic } from '@/unit-editor/vehicleActions';
import { withDerivedVehicleCrew } from '@/unit-editor/vehicleCrewDerivation';
import {
  createDefaultVehicleState,
  createVehicleMountedEquipment,
  type VehicleState,
} from '@/unit-editor/vehicleState';
import {
  computeAllocatedVehicleArmorWeight,
  resolveSupportVehicleArmorTechRating,
} from '@/utils/construction/vehicle/armor';
import { isTrailerModification } from '@/utils/construction/vehicle/crew';
import {
  computeFlankMP,
  computeStoredVehicleEngineRating,
} from '@/utils/construction/vehicle/engine';
import {
  getPrimaryVehicleTurretType,
  getVehicleMountFlags,
} from '@/utils/construction/vehicle/equipmentMounts';
import { infantryLightMGEquipmentId } from '@/utils/construction/vehicle/smallSupportWeapons';
import { isSealingModification } from '@/utils/construction/vehicle/vehicleBVTypeModifier';
import {
  mapVehicleInternalType,
  resolveSavedVehicleEquipmentId,
} from '@/utils/construction/vehicle/vehicleContractProjection';
import { itemAt } from '@/utils/indexed';
import { carriedQuirkFacts } from '@/utils/serialization/designQuirks';
import { generateUUID } from '@/utils/uuid';

import {
  resolveBlkArmorIdentity,
  mapUnitPublication,
  mapTechBase,
  mapTechBaseMode,
  mapUnitTechBaseIdentity,
  isSideDependentArmorTag,
  resolveDefinitionComponentTechBase,
} from './componentMappers';
import { createVehicleSession } from './createVehicleSession';
import { isDefinitionForFamily } from './definitionTypes';
import { resolveEquipmentId } from './equipmentResolution';
import { UnsupportedUnitConfigurationError } from './movementConfiguration';

type UnsupportedVehicleField =
  | 'unitType'
  | 'motionType'
  | 'engine.type'
  | 'armor.type'
  | 'armor.techBase';

/** Contract value in plain words: "FERRO_LAMELLOR" becomes "ferro lamellor". */
const plain = (value: string) => value.toLowerCase().replace(/_/g, ' ');

const UNSUPPORTED_VEHICLE_COPY: Readonly<
  Record<UnsupportedVehicleField, (value: string) => string>
> = {
  unitType: (value) => `The vehicle editor cannot open ${value} units.`,
  motionType: (value) =>
    `The vehicle editor cannot open vehicles with ${plain(value)} motion yet.`,
  'engine.type': (value) =>
    `The vehicle editor cannot open vehicles with ${plain(value)} engines yet.`,
  'armor.type': (value) =>
    `The vehicle editor cannot open vehicles with ${plain(value)} armor yet.`,
  'armor.techBase': (value) =>
    `The vehicle editor cannot open this Mixed Tech vehicle: its ${plain(value)} armor technology is unknown (Inner Sphere or Clan).`,
};

export class UnsupportedVehicleConfigurationError extends UnsupportedUnitConfigurationError {
  constructor(
    readonly field: UnsupportedVehicleField,
    readonly value: string,
  ) {
    super(UNSUPPORTED_VEHICLE_COPY[field](value));
  }
}

export type NormalizedVehicleConfiguration = Omit<
  VehicleState,
  'id' | 'createdAt' | 'lastModifiedAt' | 'isModified'
>;

// The generic contract permits absent family-specific facts and untyped movement
// extensions. Require and validate the facts this mapper consumes at this edge.
const requiredFields = z.object({
  chassis: z.string().min(1),
  tonnage: z.number().positive(),
  motionType: z.string(),
  movement: z.object({
    cruiseMP: z.number().int().nonnegative(),
    jumpMP: z.number().int().nonnegative().optional(),
  }),
});

/**
 * Armor side for the editor (row 2.1.5). The stated side wins
 * (ArmorType.forEntity:96-101 at MegaMek 48fcb2f64 weighs the source's armor
 * level, not the chassis). With no stated side, a saved editor document keeps
 * its own armor tag, which the save writer makes side-explicit
 * (CustomUnitSerializer.tags.ts: FERRO_FIBROUS is IS, FERRO_FIBROUS_CLAN Clan).
 * Any other Mixed definition has an unknown side: armor whose weight depends on
 * the side is refused rather than assumed Inner Sphere.
 */
function resolveVehicleArmorTechBase(
  definition: z.infer<typeof UnitContract>,
  armorType: string,
  unitTechBase: TechBase,
): TechBase {
  const stated = resolveDefinitionComponentTechBase(definition, 'armor');
  if (stated !== undefined) return stated;
  if (definition.vehicleEditor !== undefined) return unitTechBase;
  if (isSideDependentArmorTag(armorType))
    throw new UnsupportedVehicleConfigurationError('armor.techBase', armorType);
  return unitTechBase;
}

export function normalizeVehicleConfiguration(
  input: unknown,
): NormalizedVehicleConfiguration {
  const definition = UnitContract.parse(input);
  if (!isDefinitionForFamily('vehicles', definition)) {
    throw new UnsupportedVehicleConfigurationError(
      'unitType',
      definition.unitType,
    );
  }
  const {
    chassis,
    tonnage,
    motionType: requestedMotion,
    movement,
  } = requiredFields.parse(definition);
  const motionType = Object.values(GroundMotionType).find(
    (type) => type === requestedMotion,
  );
  if (!motionType)
    throw new UnsupportedVehicleConfigurationError(
      'motionType',
      requestedMotion,
    );
  const unitType =
    definition.unitType === 'SupportVehicle' ||
    definition.unitType === 'Support Vehicle'
      ? UnitType.SUPPORT_VEHICLE
      : definition.unitType === 'VTOL'
        ? UnitType.VTOL
        : UnitType.VEHICLE;
  const engine = definition.engine;
  const armor = definition.armor;
  if (!engine || !armor?.byLocation)
    throw new TypeError('Vehicle requires engine and armor.byLocation');
  const techBase = mapTechBase(definition.techBase ?? 'INNER_SPHERE');
  let engineType: VehicleState['engineType'];
  try {
    engineType = decodeBlkVehicleEngine(
      blkEngineCode(engine.type === 'CLAN_XL' ? 'XL' : engine.type),
      engine.type === 'CLAN_XL' ||
        (definition.clanEngine ?? definition.techBase === 'CLAN'),
    );
  } catch {
    throw new UnsupportedVehicleConfigurationError('engine.type', engine.type);
  }
  const model = definition.model ?? definition.variant ?? '';
  const defaults = createDefaultVehicleState({
    id: 'definition',
    name: `${chassis} ${model}`.trim(),
    tonnage,
    techBase,
    motionType,
    unitType,
  });
  const armorAllocation = { ...defaults.armorAllocation };
  const stated = new Set<string>();
  for (const [tag, points] of Object.entries(armor.byLocation)) {
    const location = resolveVehicleContractLocation(tag, 'armor location');
    armorAllocation[location] = points;
    stated.add(location);
  }
  // Allocation order, which a save writes, so a reopen records the same list.
  const sourceArmorLocations = Object.keys(armorAllocation).filter((location) =>
    stated.has(location),
  );
  const armorType =
    resolveBlkArmorIdentity(
      armor.type,
      resolveVehicleArmorTechBase(definition, armor.type, techBase),
    ) ?? ArmorTypeEnum.STANDARD;
  if (
    armorType === ArmorTypeEnum.STANDARD &&
    !['STANDARD', 'BAR'].includes(armor.type)
  ) {
    throw new UnsupportedVehicleConfigurationError('armor.type', armor.type);
  }
  const armorTechRating = resolveSupportVehicleArmorTechRating(
    definition.armorTechRating,
    definition.structuralTechRating,
  );
  const barRating =
    unitType === UnitType.SUPPORT_VEHICLE ? (armor.barRating ?? null) : null;
  const usesBarArmor =
    unitType === UnitType.SUPPORT_VEHICLE && armor.type === 'BAR';
  const materialBar = usesBarArmor
    ? resolveBarMaterialRating(armor)
    : undefined;
  if (usesBarArmor && materialBar === undefined) {
    throw new TypeError('Support vehicle BAR material is missing its rating');
  }
  const occupiedTurrets = (definition.equipment ?? [])
    .filter((item) => getVehicleMountFlags(item.location).isTurretMounted)
    .map((item) => resolveVehicleContractLocation(item.location));
  const hasTurret = armor.byLocation.TURRET !== undefined;
  const type = getPrimaryVehicleTurretType(
    occupiedTurrets,
    motionType === GroundMotionType.VTOL &&
      (hasTurret || occupiedTurrets.length > 0)
      ? 'chin'
      : undefined,
    { hasTurret, hasSecondTurret: armor.byLocation.TURRET_2 !== undefined },
  );
  const turret =
    type === undefined
      ? null
      : (setTurretTypeLogic(defaults, type).turret ?? null);
  const secondaryTurret =
    type === TurretType.DUAL
      ? (setTurretTypeLogic(defaults, TurretType.SINGLE).turret ?? null)
      : null;
  // The store's legacy action uses 360 degrees even for chin turrets; preserve
  // the source arc (there is no turret capacity cap, owner ruling 5).
  const configuredTurret =
    turret && type === TurretType.CHIN
      ? { ...turret, rotationArc: 180 }
      : turret;
  const {
    id: _id,
    createdAt: _created,
    lastModifiedAt: _modified,
    isModified: _dirty,
    hasNoControlSystems: _defaultControls,
    ...configuration
  } = defaults;
  const equipment = mapVehicleEquipment(
    definition.equipment,
    techBase,
    mapTechBaseMode(definition.techBase ?? 'INNER_SPHERE'),
    motionType === GroundMotionType.VTOL,
  );
  return {
    ...configuration,
    structureType: mapVehicleInternalType(definition.internalType),
    chassis,
    model,
    mulId: String(definition.mulId ?? -1),
    ...mapUnitPublication(definition, defaults.year),
    engineType,
    // Entity.getEngineTechRating falls back to structure (Entity.java:17870-17875).
    engineTechRating:
      unitType === UnitType.SUPPORT_VEHICLE
        ? (definition.engineTechRating ?? definition.structuralTechRating)
        : undefined,
    structuralTechRating:
      unitType === UnitType.SUPPORT_VEHICLE
        ? definition.structuralTechRating
        : undefined,
    engineRating:
      engine.rating ??
      computeStoredVehicleEngineRating(
        tonnage,
        movement.cruiseMP,
        motionType,
        unitType === UnitType.SUPPORT_VEHICLE,
      ),
    cruiseMP: movement.cruiseMP,
    flankMP: computeFlankMP(movement.cruiseMP),
    ...(movement.jumpMP === undefined ? {} : { jumpMP: movement.jumpMP }),
    armorAllocation,
    sourceArmorLocations,
    armorType,
    armorTonnage:
      computeAllocatedVehicleArmorWeight({
        unitType,
        tonnage,
        armorType,
        usesBarArmor,
        barRating,
        barMaterialRating: usesBarArmor ? armor.barMaterialRating : undefined,
        armorTechRating,
        structuralTechRating: definition.structuralTechRating,
        armorAllocation,
        turret: configuredTurret,
        secondaryTurret,
      }) ?? 0,
    barRating,
    ...(usesBarArmor && armor.barMaterialRating !== undefined
      ? { barMaterialRating: armor.barMaterialRating }
      : {}),
    usesBarArmor:
      unitType === UnitType.SUPPORT_VEHICLE ? usesBarArmor : undefined,
    armorTechRating:
      unitType === UnitType.SUPPORT_VEHICLE ? armorTechRating : undefined,
    turret: configuredTurret,
    secondaryTurret,
    // The records state these two only as installed equipment.
    hasEnvironmentalSealing: equipment.some(({ equipmentId }) =>
      isSealingModification(equipmentId),
    ),
    isTrailer:
      definition.isTrailer ??
      equipment.some(({ equipmentId }) => isTrailerModification(equipmentId)),
    extraCrewSeats:
      unitType === UnitType.SUPPORT_VEHICLE
        ? 0
        : (definition.extraCrewSeats ?? 0),
    // BLKTankFile.java:268-270, BLKLargeSupportTankFile.java:188-190,
    // BLKSupportVTOLFile.java:189-191 (MegaMek 48fcb2f64a1b); BLKVTOLFile never
    // reads hasNoControlSystems. Preserve explicit true/false and leave absence
    // undefined without guessing from isTrailer.
    ...(unitType !== UnitType.VTOL &&
    definition.hasNoControlSystems !== undefined
      ? { hasNoControlSystems: definition.hasNoControlSystems }
      : {}),
    // BLKSupportTankFile/BLKSupportVTOLFile/BLKLargeSupportTankFile.java:96-98
    // (MegaMek 48fcb2f64a1b): only support vehicles load authored <fuel>.
    ...(unitType === UnitType.SUPPORT_VEHICLE && definition.fuel !== undefined
      ? { fuelTonnage: definition.fuel }
      : {}),
    // Any vehicle states it: BLKTankFile, BLKVTOLFile and the support loaders.
    ...(definition.fuelType === undefined
      ? {}
      : { fuelType: definition.fuelType }),
    ...(definition.transporters === undefined
      ? {}
      : { transporters: [...definition.transporters] }),
    ...mapVehicleTurretContext(
      definition.isOmni,
      unitType === UnitType.VTOL || motionType === GroundMotionType.VTOL,
      (tag) => definition[tag],
      unitType === UnitType.SUPPORT_VEHICLE,
    ),
    equipment,
    ...mapUnitTechBaseIdentity('vehicles', definition),
    ...carriedQuirkFacts(definition),
  };
}

/** Contract JSON or a definition returned by loadUnitDefinition('vehicles', id). */
export function mapToVehicleState(input: unknown): VehicleState {
  const definition = UnitContract.parse(input);
  const configuration = normalizeVehicleConfiguration(definition);
  const savedEditor = parseVehicleEditor(
    definition.vehicleEditor,
    configuration.equipment.length,
  );
  if (savedEditor) {
    // Defaults already carry the hull derived from the canonical chassis.
    const {
      mounts,
      weightClass: _weightClass,
      isSuperheavy: _hull,
      ...editor
    } = savedEditor;
    if (configuration.unitType === UnitType.VTOL) {
      delete editor.hasNoControlSystems;
    }
    Object.assign(configuration, editor);
    configuration.equipment = configuration.equipment.map((item, index) => ({
      ...item,
      // Saved canonical identities are already resolved; resolving them again
      // can change technology or ammunition identity in mixed-tech designs.
      equipmentId: resolveSavedVehicleEquipmentId(
        definition.equipment && itemAt(definition.equipment, index).id,
        mounts[index],
        item.equipmentId,
      ),
      isRearMounted:
        (definition.equipment &&
          itemAt(definition.equipment, index).isRearMounted) ??
        false,
      isOmniPodMounted:
        definition.equipment &&
        itemAt(definition.equipment, index).isOmniPodMounted,
      resolutionWarning: undefined,
      ...mounts[index],
    }));
  }
  const state = createVehicleSession(configuration, {
    id: generateUUID(),
    createdAt: Date.now(),
  });
  // Crew is derived from the design by the one owner, never read from the source.
  return withDerivedVehicleCrew({
    ...state,
    equipment: state.equipment.map((item) => ({
      ...item,
      linkedAmmoId: configuration.equipment.some(
        (mount) => mount.id === item.linkedAmmoId,
      )
        ? `${state.id}-${item.linkedAmmoId}`
        : item.linkedAmmoId,
    })),
  });
}

type VehicleEquipmentSource = NonNullable<
  z.input<typeof UnitContract>['equipment']
>[number];

/** Definition equipment to deterministic mounts; session creation assigns IDs. */
export function mapVehicleEquipment(
  equipment: readonly VehicleEquipmentSource[] | undefined,
  techBase: TechBase,
  techBaseMode: TechBaseMode,
  chinTurret: boolean,
): IVehicleMountedEquipment[] {
  return (equipment ?? []).map((item, index) => {
    const location = resolveVehicleContractLocation(item.location);
    const flags = getVehicleMountFlags(
      item.location === 'SPONSON' ? 'Sponson Turret' : item.location,
      item.name ?? item.id,
      chinTurret,
    );
    const explicitCategoryDef =
      item.isAmmo !== undefined
        ? (() => {
            const candidate = getEquipmentLookupService().getMountedById(
              item.id,
              item.isAmmo,
            );
            return candidate &&
              (candidate.category === EquipmentCategory.AMMUNITION) ===
                item.isAmmo
              ? candidate
              : undefined;
          })()
        : undefined;
    const { equipmentDef, resolvedId } = explicitCategoryDef
      ? {
          equipmentDef: explicitCategoryDef,
          resolvedId: explicitCategoryDef.id,
        }
      : resolveEquipmentId(
          infantryLightMGEquipmentId(item.id),
          techBase,
          techBaseMode,
          undefined,
          item.name,
        );
    const identity = equipmentDef
      ? createVehicleMountedEquipment(equipmentDef, `mount-${index}`)
      : {
          id: `mount-${index}`,
          equipmentId: item.id,
          name: item.name ?? item.id,
        };
    return {
      ...identity,
      ...(identity.equipmentId === item.id
        ? {}
        : {
            sourceIdentity: {
              sourceId: item.id,
              resolvedId: identity.equipmentId,
            },
          }),
      location,
      ...flags,
      isRearMounted: item.isRearMounted ?? flags.isRearMounted,
      isOmniPodMounted: item.isOmniPodMounted ?? flags.isOmniPodMounted,
      linkedAmmoId: item.linkedAmmo,
      ...(equipmentDef
        ? {}
        : {
            resolutionWarning: {
              code: 'unresolved-equipment' as const,
              sourceId: item.id,
              attemptedId: resolvedId,
            },
          }),
    };
  });
}
