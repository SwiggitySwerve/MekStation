/**
 * Support Vehicle Unit Handler
 *
 * Handler for parsing, validating, and serializing Support Vehicles.
 * Support vehicles are non-combat or lightly-armed vehicles used for logistics,
 * construction, and other support roles.
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md
 */
import { findBlkField } from '@/services/conversion/blkConstructionFields';
import { blkEngineName } from '@/services/conversion/blkEngineIdentity';
import {
  blkEquipmentBlockLocation,
  blkVehicleArmorLengthError,
  placeRejectedBlkVehicleArmor,
  resolveBlkVehicleArmor,
} from '@/services/conversion/blkVehicleArmorLayout';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { JAVA_PATCHWORK_ARMOR_CODE } from '@/types/construction/ArmorType';
import { VehicleOnlyEngineType } from '@/types/construction/EngineType';
import {
  SuperHeavyVehicleLocation,
  VTOLLocation,
  VehicleLocation,
} from '@/types/construction/UnitLocation';
import { IBlkDocument } from '@/types/formats/BlkFormat';
import {
  GroundMotionType,
  IGroundMovement,
} from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ISerializedUnit } from '@/types/unit/UnitSerialization';
import { IUnitParseResult } from '@/types/unit/UnitTypeHandler';
import {
  ISupportVehicle,
  IVehicleMountedEquipment,
} from '@/types/unit/VehicleInterfaces';
import { hasNativeBlkHeader } from '@/utils/construction/blkSourceMass';
import { getSupportVehicleMaxTotalArmor } from '@/utils/construction/vehicle/armor';
import { deriveVehicleCrew } from '@/utils/construction/vehicle/crew';
import {
  computeFlankMP,
  computeStoredVehicleEngineRating,
  getSupportVehicleSizeClass,
} from '@/utils/construction/vehicle/engine';
import {
  getPrimaryVehicleTurretConfiguration,
  getVehicleMountFlags,
} from '@/utils/construction/vehicle/equipmentMounts';
import { resolveSupportBlkFuelTonnage } from '@/utils/construction/vehicle/supportFuelRules';
import {
  extractSupportPatchworkArmor,
  type SupportPatchworkLocationArmor,
} from '@/utils/construction/vehicle/supportPatchworkArmor';
import { validateVehicleSourceRules } from '@/utils/construction/vehicle/vehicleValidation';
import { getVehicleWeightClass } from '@/utils/construction/vehicle/weightClass';

import { mapTechBaseMode } from '../unitLoaderService/componentMappers';
import {
  AbstractUnitTypeHandler,
  createFailureResult,
} from './AbstractUnitTypeHandler';
import {
  supportVehicleCharge,
  supportVehicleWeightErrors,
  withSupportVehicleWeight,
} from './supportRegistryMass';
import {
  UnitFieldParseMessages,
  UnitValidationMessages,
  combineCommonUnitFields,
  createParseMessages,
  getRawTagNumber,
  getRawTagString,
  serializeConfigurationWithRulesLevel,
  withConstructionDiagnostics,
} from './unitHandlerShared';
import {
  calculateGroundVehicleHandlerBV,
  resolveSupportVehicleBarSource,
} from './vehicleHandlerBV';
import {
  resolveNativeVehicleMounts,
  nativeVehicleTechnology,
} from './vehicleHandlerWeight';

// ============================================================================
// Constants
// ============================================================================

/**
 * Motion type string to enum mapping for support vehicles
 */
const MOTION_TYPE_MAP: Record<string, GroundMotionType> = {
  tracked: GroundMotionType.TRACKED,
  wheeled: GroundMotionType.WHEELED,
  hover: GroundMotionType.HOVER,
  vtol: GroundMotionType.VTOL,
  naval: GroundMotionType.NAVAL,
  hydrofoil: GroundMotionType.HYDROFOIL,
  submarine: GroundMotionType.SUBMARINE,
  wige: GroundMotionType.WIGE,
  glider: GroundMotionType.WIGE, // EntityMovementMode.parseFromString alias
  rail: GroundMotionType.RAIL,
  maglev: GroundMotionType.MAGLEV,
  airship: GroundMotionType.HOVER, // Airships use hover movement
  fixed: GroundMotionType.TRACKED, // Fixed-wing uses tracked as placeholder
};

const VEHICLE_LOCATION_MAP: Record<
  string,
  VehicleLocation | SuperHeavyVehicleLocation | VTOLLocation
> = {
  front: VehicleLocation.FRONT,
  'front right': SuperHeavyVehicleLocation.FRONT_RIGHT,
  'front left': SuperHeavyVehicleLocation.FRONT_LEFT,
  'rear right': SuperHeavyVehicleLocation.REAR_RIGHT,
  'rear left': SuperHeavyVehicleLocation.REAR_LEFT,
  left: VehicleLocation.LEFT,
  'left side': VehicleLocation.LEFT,
  right: VehicleLocation.RIGHT,
  'right side': VehicleLocation.RIGHT,
  rear: VehicleLocation.REAR,
  turret: VehicleLocation.TURRET,
  'turret 2': VehicleLocation.TURRET_2,
  rotor: VTOLLocation.ROTOR,
  body: VehicleLocation.BODY,
};

// ============================================================================
// Support Vehicle Unit Handler
// ============================================================================

/**
 * Handler for support vehicle units
 */
export class SupportVehicleUnitHandler extends AbstractUnitTypeHandler<ISupportVehicle> {
  readonly unitType = UnitType.SUPPORT_VEHICLE;
  readonly displayName = 'Support Vehicle';
  protected override readonly isSupportVehicleHandler = true;

  /**
   * Get available locations for support vehicles
   */
  getLocations(): readonly string[] {
    return Object.values(VehicleLocation);
  }

  /**
   * Parse support vehicle-specific fields from BLK document
   */
  protected parseTypeSpecificFields(
    document: IBlkDocument,
  ): Partial<ISupportVehicle> & UnitFieldParseMessages {
    const { errors, warnings } = createParseMessages();

    // Motion type
    const motionTypeStr = document.motionType?.toLowerCase() || 'wheeled';
    const motionType =
      MOTION_TYPE_MAP[motionTypeStr] || GroundMotionType.WHEELED;

    // Movement (support vehicles can have 0 MP for stationary types)
    // Audit 2026-06-09 C-14: flank MP rounds UP — MegaMek Entity.getRunMP is
    // ceil(walk MP * 1.5) (Tank inherits it) and the project's own BLK Python
    // converter (blk_vehicle_converter.py) uses math.ceil.
    const cruiseMP = document.cruiseMP || 0;
    const flankMP = cruiseMP > 0 ? computeFlankMP(cruiseMP) : 0;
    const jumpMP = document.jumpingMP || 0;
    const movement: IGroundMovement = { cruiseMP, flankMP, jumpMP };

    // Engine
    const engineType = document.engineType || 0;
    const engineRating = computeStoredVehicleEngineRating(
      document.tonnage,
      cruiseMP,
      motionType,
      true,
    );

    // Armor & BAR rating (BLKFile.java:484-532; SupportTank.java:61-81)
    const rawTags = document.rawTags || {};
    const { armorType, barRating, armorSourceError } =
      resolveSupportVehicleBarSource(document, rawTags);
    const armor = document.armor || [];
    const layoutArmor = resolveBlkVehicleArmor(
      document.unitType,
      document.motionType,
      document.tonnage,
      armor,
    );
    const placed = layoutArmor
      ? { byLocation: layoutArmor, warning: undefined }
      : placeRejectedBlkVehicleArmor(
          document.unitType,
          document.motionType,
          document.tonnage,
          armor,
        );
    if (placed.warning) warnings.push(placed.warning);
    const armorLayoutError = blkVehicleArmorLengthError(
      document.unitType,
      document.motionType,
      document.tonnage,
      armor,
    );
    const armorByLocation = this.parseArmorByLocation(placed.byLocation);
    const totalArmorPoints = armor.reduce((sum, val) => sum + val, 0);

    // Patchwork armor extraction (BLKFile.java:484-500); fail closed on incomplete/invalid tags.
    let patchworkArmors: readonly SupportPatchworkLocationArmor[] | undefined;
    let patchworkArmorError: string | undefined;
    if (armorType === JAVA_PATCHWORK_ARMOR_CODE) {
      const extracted = extractSupportPatchworkArmor(document);
      if (extracted.ok) {
        patchworkArmors = extracted.locations;
      } else {
        patchworkArmorError = extracted.reason;
        errors.push(extracted.reason);
      }
    }

    // Size class
    const sizeClass = getSupportVehicleSizeClass(document.tonnage, motionType);

    // Equipment
    const equipment = this.parseEquipment(document, errors);

    // Cargo capacity
    const cargoCapacity = this.parseCargoCapacity(document);

    // Crew is derived in combineFields (support BLK files carry no crew the
    // loader reads, STEP-4-ACCEPTANCE A); passengers are a source fact.
    const passengerCapacity = document.passengers || 0;

    // Fuel tonnage (BLKSupportTankFile/BLKSupportVTOLFile/BLKLargeSupportTankFile.java:96-98)
    const fuelTonnage = resolveSupportBlkFuelTonnage(
      rawTags,
      document.fuel,
      hasNativeBlkHeader(document),
    );

    // Tech ratings
    const structuralTechRating =
      this.parseBlkRating(rawTags, 'structural_tech_rating') ??
      this.parseBlkRating(rawTags, 'structuraltechrating') ??
      5;
    const armorTechRating =
      this.parseBlkRating(rawTags, 'armor_tech_rating') ??
      this.parseBlkRating(rawTags, 'structural_tech_rating') ??
      (getRawTagNumber(rawTags, 'armortechrating') || 5);
    // Entity.getEngineTechRating falls back to the structural rating.
    const engineTechRating =
      this.parseBlkRating(rawTags, 'engine_tech_rating') ??
      this.parseBlkRating(rawTags, 'structural_tech_rating') ??
      structuralTechRating;

    return {
      unitType: UnitType.SUPPORT_VEHICLE,
      ...nativeVehicleTechnology(
        document,
        document.unitType === 'LargeSupportTank'
          ? 'LargeSupportTank'
          : motionType === GroundMotionType.VTOL
            ? 'SupportVTOL'
            : 'SupportTank',
      ),
      isOmni: findBlkField(rawTags, 'omni') !== undefined,
      internalStructureType: document.internalType ?? 0,
      structureLocations: Object.keys(placed.byLocation),
      motionType,
      movement,
      engineType,
      engineRating,
      armorType,
      ...(armorSourceError ? { armorSourceError } : {}),
      armor,
      armorByLocation,
      armorLayoutError,
      ...(patchworkArmors !== undefined ? { patchworkArmors } : {}),
      ...(patchworkArmorError !== undefined ? { patchworkArmorError } : {}),
      totalArmorPoints,
      maxArmorPoints: getSupportVehicleMaxTotalArmor(
        motionType,
        document.tonnage,
      ),
      equipment,
      turret: getPrimaryVehicleTurretConfiguration(
        document,
        getRawTagString(rawTags, 'turrettype'),
        layoutArmor,
        motionType === GroundMotionType.VTOL,
      ),
      sizeClass,
      barRating,
      cargoCapacity,
      ...(fuelTonnage !== undefined ? { fuelTonnage } : {}),
      baseChassisFireConWeight: getRawTagNumber(
        rawTags,
        'baseChassisFireConWeight',
      ),
      baseChassisSponsonPintleWeight:
        getRawTagString(rawTags, 'baseChassisSponsonPintleWeight') === undefined
          ? undefined
          : getRawTagNumber(rawTags, 'baseChassisSponsonPintleWeight'),
      transporters: document.transporters ?? [],
      passengerCapacity,
      structuralTechRating,
      armorTechRating,
      engineTechRating,
      errors,
      warnings,
    };
  }

  /**
   * Armor in MegaMek's layout for this chassis (six sides for a
   * LargeSupportTank, Turret 2 for a dual turret, Rotor for a VTOL), over
   * zeroes for the standard locations
   */
  private parseArmorByLocation(
    layoutArmor: Readonly<Record<string, number>>,
  ): ISupportVehicle['armorByLocation'] {
    const result: Record<string, number> = {
      [VehicleLocation.FRONT]: 0,
      [VehicleLocation.LEFT]: 0,
      [VehicleLocation.RIGHT]: 0,
      [VehicleLocation.REAR]: 0,
      [VehicleLocation.TURRET]: 0,
      [VehicleLocation.TURRET_2]: 0,
      [VehicleLocation.BODY]: 0,
    };

    return Object.assign(
      result,
      layoutArmor,
    ) as ISupportVehicle['armorByLocation'];
  }

  /**
   * A tech rating index from its BLK tag, undefined when the source has none
   * (`BLKSupportTankFile.java:144-146`; rating A is 0)
   */
  private parseBlkRating(
    rawTags: Record<string, string | string[]>,
    key: string,
  ): number | undefined {
    const value = parseInt(getRawTagString(rawTags, key) ?? '', 10);
    return Number.isNaN(value) ? undefined : value;
  }

  /**
   * Parse equipment from BLK document
   */
  private parseEquipment(
    document: IBlkDocument,
    errors: string[],
  ): readonly IVehicleMountedEquipment[] {
    const equipment: IVehicleMountedEquipment[] = [];
    let mountId = 0;

    for (const [locationKey, items] of Object.entries(
      document.equipmentByLocation,
    )) {
      if (items.length === 0) continue;
      const location = this.normalizeLocation(locationKey);
      if (location === undefined) {
        errors.push(`Unknown support vehicle equipment block: ${locationKey}`);
        continue;
      }

      for (const item of items) {
        equipment.push({
          id: `mount-${mountId++}`,
          equipmentId: item,
          name: item,
          location,
          ...getVehicleMountFlags(
            locationKey,
            item,
            document.motionType?.toLowerCase() === 'vtol',
          ),
        });
      }
    }

    return equipment;
  }

  /**
   * Parse cargo capacity from document
   */
  private parseCargoCapacity(document: IBlkDocument): number {
    const rawTags = document.rawTags || {};
    const cargoStr = rawTags['cargo'] || rawTags['cargocapacity'];
    if (Array.isArray(cargoStr)) {
      return parseFloat(cargoStr[0]) || 0;
    }
    return parseFloat(String(cargoStr)) || 0;
  }

  /**
   * Normalize location string to VehicleLocation enum
   */
  private normalizeLocation(
    locationKey: string,
  ): VehicleLocation | SuperHeavyVehicleLocation | VTOLLocation | undefined {
    const block = locationKey.replace(/ equipment$/i, '');
    const normalized = blkEquipmentBlockLocation(block).toLowerCase();
    return Object.hasOwn(VEHICLE_LOCATION_MAP, normalized)
      ? VEHICLE_LOCATION_MAP[normalized]
      : undefined;
  }

  /**
   * Combine common and support vehicle-specific fields
   */
  protected combineFields(
    commonFields: ReturnType<typeof this.parseCommonFields>,
    typeSpecificFields: Partial<ISupportVehicle>,
  ): ISupportVehicle {
    const weightClass = getVehicleWeightClass(
      commonFields.tonnage,
      UnitType.SUPPORT_VEHICLE,
      typeSpecificFields.motionType ?? '',
    );

    const combined = combineCommonUnitFields<ISupportVehicle>({
      commonFields,
      typeSpecificFields,
      idPrefix: 'support-vehicle',
      unitType: UnitType.SUPPORT_VEHICLE,
      weightClass,
    });
    const unit = { ...combined, crewSize: this.deriveCrew(combined) };
    const weighted = withSupportVehicleWeight(unit);
    return withConstructionDiagnostics(weighted, this.validate(weighted));
  }

  /**
   * Required crew from the one owner (Compute.getFullCrewSize, crew.ts), over
   * the native mounts resolved as the handlers weigh them.
   */
  private deriveCrew(unit: ISupportVehicle): number | null {
    const lookup = getEquipmentLookupService();
    return deriveVehicleCrew(
      {
        ...unit,
        engineType:
          blkEngineName(unit.engineType) === 'NONE'
            ? VehicleOnlyEngineType.NONE
            : undefined,
        equipment: resolveNativeVehicleMounts(
          unit.equipment,
          unit.techBase,
          mapTechBaseMode(unit.techBase),
        ),
        turret: unit.turret ?? null,
        secondaryTurret: null,
      },
      (id, isAmmo) => lookup.getMountedById(id, isAmmo === true),
    );
  }

  /**
   * Serialize support vehicle-specific fields
   */
  protected serializeTypeSpecificFields(
    unit: ISupportVehicle,
  ): Partial<ISerializedUnit> {
    return serializeConfigurationWithRulesLevel(
      `Support Vehicle (${unit.sizeClass})`,
      unit.rulesLevel,
    );
  }

  /**
   * Deserialize from standard format
   */
  deserialize(_serialized: ISerializedUnit): IUnitParseResult<ISupportVehicle> {
    return createFailureResult([
      'Support Vehicle deserialization not yet implemented',
    ]);
  }

  /**
   * Validate support vehicle-specific rules
   */
  protected validateTypeSpecificRules(
    unit: ISupportVehicle,
    validationYear?: number,
  ): UnitValidationMessages {
    const { errors, warnings, infos } = validateVehicleSourceRules(
      unit,
      validationYear,
    );
    // Cargo capacity info
    if (unit.cargoCapacity > 0) {
      infos.push(`Vehicle has ${unit.cargoCapacity} tons of cargo capacity`);
    }

    return { errors, warnings, infos };
  }

  protected override validateReportedWeight = supportVehicleWeightErrors;
  protected calculateTypeSpecificWeight = supportVehicleCharge;

  /**
   * Calculate support vehicle BV
   */
  protected calculateTypeSpecificBV(unit: ISupportVehicle): number {
    return calculateGroundVehicleHandlerBV(unit);
  }
}

// ============================================================================
// Registration Helper
// ============================================================================

/**
 * Create Support Vehicle handler instance
 */
export function createSupportVehicleHandler(): SupportVehicleUnitHandler {
  return new SupportVehicleUnitHandler();
}
