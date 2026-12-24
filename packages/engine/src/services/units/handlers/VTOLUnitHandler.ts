import type { ISerializedUnit } from '@/types/unit/UnitSerialization';
import type { IUnitParseResult } from '@/types/unit/UnitTypeHandler';
import type {
  IVTOL,
  IVehicleMountedEquipment,
  ITurretConfiguration,
} from '@/types/unit/VehicleInterfaces';

/**
 * VTOL Unit Handler
 *
 * Handler for parsing, validating, and serializing VTOL (Vertical Take-Off and Landing) units.
 * VTOLs are specialized vehicles with rotors that can hover and fly at low altitudes.
 */
import { blkEngineName } from '@/services/conversion/blkEngineIdentity';
import {
  blkVehicleArmorLengthError,
  resolveBlkVehicleArmor,
} from '@/services/conversion/blkVehicleArmorLayout';
import { projectCombatVehicleTurretSource } from '@/services/conversion/blkVehicleTurretSource';
import { VTOLLocation } from '@/types/construction/UnitLocation';
import {
  BLK_VTOL_ARMOR_LOCATIONS,
  type IBlkDocument,
} from '@/types/formats/BlkFormat';
import {
  GroundMotionType,
  type IGroundMovement,
} from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getTankMaxTotalArmor } from '@/utils/construction/vehicle/armor';
import {
  computeEngineRating,
  computeFlankMP,
} from '@/utils/construction/vehicle/engine';
import {
  getVehicleMountFlags,
  getPrimaryVehicleTurretConfiguration,
} from '@/utils/construction/vehicle/equipmentMounts';
import { validateVehicleSourceRules } from '@/utils/construction/vehicle/vehicleValidation';
import { getVehicleWeightClass } from '@/utils/construction/vehicle/weightClass';
import { itemAt } from '@/utils/indexed';

import {
  AbstractUnitTypeHandler,
  createFailureResult,
} from './AbstractUnitTypeHandler';
import {
  type UnitFieldParseMessages,
  type UnitValidationMessages,
  combineCommonUnitFields,
  createParseMessages,
  getRawTagString,
  mapLocationEquipment,
  pushSourceLoadNumberErrors,
  withConstructionDiagnostics,
} from './unitHandlerShared';
import { readExtraCrewSeats } from './vehicleFeatureTags';
import {
  calculateGroundVehicleHandlerBV,
  extractCombatVehiclePatchwork,
} from './vehicleHandlerBV';
import {
  nativeVehicleTechnology,
  withNativeVTOLWeight,
} from './vehicleHandlerWeight';
import {
  calculateVTOLUnitWeight,
  validateVTOLReportedWeight,
} from './vehicleUnitHandlerWeight';

// ============================================================================
// Constants
// ============================================================================

const VTOL_LOCATION_MAP: Record<string, VTOLLocation> = {
  front: VTOLLocation.FRONT,
  left: VTOLLocation.LEFT,
  'left side': VTOLLocation.LEFT,
  right: VTOLLocation.RIGHT,
  'right side': VTOLLocation.RIGHT,
  rear: VTOLLocation.REAR,
  rotor: VTOLLocation.ROTOR,
  turret: VTOLLocation.TURRET,
  chin: VTOLLocation.TURRET,
  body: VTOLLocation.BODY,
};

// ============================================================================
// VTOL Unit Handler
// ============================================================================

/**
 * Handler for VTOL units
 */
export class VTOLUnitHandler extends AbstractUnitTypeHandler<IVTOL> {
  readonly unitType = UnitType.VTOL;
  readonly displayName = 'VTOL';

  /**
   * Get available locations for VTOLs
   */
  getLocations(): readonly string[] {
    return Object.values(VTOLLocation);
  }

  /**
   * Parse VTOL-specific fields from BLK document
   */
  protected parseTypeSpecificFields(
    document: IBlkDocument,
  ): Partial<IVTOL> & UnitFieldParseMessages {
    const { errors, warnings } = createParseMessages();
    pushSourceLoadNumberErrors(errors, document, 'cruiseMP');
    if (errors.length > 0) return { errors, warnings };
    const turretSource = projectCombatVehicleTurretSource(document);
    warnings.push(...turretSource.warnings);
    if (!turretSource.success) {
      errors.push(...turretSource.errors);
      return { errors, warnings };
    }

    // VTOLs always have VTOL motion type
    const motionType = GroundMotionType.VTOL;

    // Movement
    // Audit 2026-06-09 C-14: flank MP rounds UP — MegaMek Entity.getRunMP is
    // ceil(walk MP * 1.5) (Tank inherits it).
    const cruiseMP = document.cruiseMP || 0;
    const flankMP = computeFlankMP(cruiseMP);
    const jumpMP = 0; // VTOLs don't jump - they fly
    const movement: IGroundMovement = { cruiseMP, flankMP, jumpMP };

    // Engine
    const engineType = document.engineType || 0;
    const engineRating = computeEngineRating(
      document.tonnage,
      cruiseMP,
      GroundMotionType.VTOL,
    );

    // Armor
    const armorType = document.armorType || 0;
    const armor = document.armor || [];
    const layoutArmor = resolveBlkVehicleArmor(
      'VTOL',
      document.motionType,
      document.tonnage,
      armor,
    );
    const armorByLocation = this.parseArmorByLocation(armor);
    const totalArmorPoints = armor.reduce((sum, val) => sum + val, 0);
    const armorLayoutError = blkVehicleArmorLengthError(
      'VTOL',
      document.motionType,
      document.tonnage,
      armor,
    );
    const patchwork = extractCombatVehiclePatchwork(document, layoutArmor);

    // Chin turret configuration
    const chinTurret = this.parseChinTurret(document);

    // Equipment
    const equipment = this.parseEquipment(document);

    // Rotor hits (max 2 for VTOLs per TM)
    const rotorHits = 2;

    // Rotor type
    const rawTags = document.rawTags || {};
    const rotorType = this.getStringFromRaw(rawTags, 'rotortype') || 'Standard';

    return withNativeVTOLWeight(document, {
      unitType: UnitType.VTOL,
      ...turretSource.facts,
      ...nativeVehicleTechnology(document, 'VTOL'),
      internalStructureType: document.internalType ?? 0,
      structureLocations: BLK_VTOL_ARMOR_LOCATIONS.slice(0, armor.length),
      motionType,
      movement,
      engineType,
      engineRating,
      armorType,
      ...patchwork,
      armor,
      armorByLocation,
      armorLayoutError,
      totalArmorPoints,
      maxArmorPoints: this.calculateMaxArmor(document.tonnage),
      chinTurret,
      equipment,
      transporters: document.transporters ?? [],
      ...readExtraCrewSeats(document.rawTags, errors),
      rotorType,
      rotorHits,
      errors,
      warnings,
    });
  }

  /**
   * Parse armor values into location-keyed record
   */
  private parseArmorByLocation(
    armor: readonly number[],
  ): Record<VTOLLocation, number> {
    const result: Record<VTOLLocation, number> = {
      [VTOLLocation.FRONT]: 0,
      [VTOLLocation.LEFT]: 0,
      [VTOLLocation.RIGHT]: 0,
      [VTOLLocation.REAR]: 0,
      [VTOLLocation.TURRET]: 0,
      [VTOLLocation.ROTOR]: 0,
      [VTOLLocation.BODY]: 0,
    };

    BLK_VTOL_ARMOR_LOCATIONS.forEach((loc, index) => {
      if (index < armor.length) {
        result[loc] = itemAt(armor, index);
      }
    });

    return result;
  }

  /**
   * Parse chin turret configuration from document
   */
  private parseChinTurret(
    document: IBlkDocument,
  ): ITurretConfiguration | undefined {
    const rawTags = document.rawTags || {};
    const turretType = this.getStringFromRaw(rawTags, 'turrettype');

    return getPrimaryVehicleTurretConfiguration(
      document,
      turretType?.toLowerCase() === 'chin' ? turretType : undefined,
      resolveBlkVehicleArmor(
        'VTOL',
        document.motionType,
        document.tonnage,
        document.armor,
      ),
      true,
    );
  }

  /**
   * Parse equipment from BLK document
   */
  private parseEquipment(
    document: IBlkDocument,
  ): readonly IVehicleMountedEquipment[] {
    return mapLocationEquipment(
      document.equipmentByLocation,
      (locationKey) => this.normalizeLocation(locationKey),
      ({ mountId, item, location, locationKey }) => ({
        id: `mount-${mountId}`,
        equipmentId: item,
        name: item,
        location,
        ...getVehicleMountFlags(locationKey, item, true),
      }),
    );
  }

  /**
   * Normalize location string to VTOLLocation enum
   */
  private normalizeLocation(locationKey: string): VTOLLocation {
    const normalized = locationKey.toLowerCase().replace(' equipment', '');
    return VTOL_LOCATION_MAP[normalized] || VTOLLocation.BODY;
  }

  /**
   * Calculate maximum armor points for VTOL tonnage
   * (TestTank.java:338: tonnage * 7 / 2 + 40, rounded down)
   */
  private calculateMaxArmor(tonnage: number): number {
    return getTankMaxTotalArmor(tonnage);
  }

  /**
   * Get string value from raw tags
   */
  private getStringFromRaw(
    rawTags: Record<string, string | string[]>,
    key: string,
  ): string | undefined {
    return getRawTagString(rawTags, key);
  }

  /**
   * Combine common and VTOL-specific fields into IVTOL
   */
  protected combineFields(
    commonFields: ReturnType<typeof this.parseCommonFields>,
    typeSpecificFields: Partial<IVTOL>,
  ): IVTOL {
    const weightClass = getVehicleWeightClass(
      commonFields.tonnage,
      UnitType.VTOL,
      typeSpecificFields.motionType ?? '',
    );

    const unit = combineCommonUnitFields<IVTOL>({
      commonFields,
      typeSpecificFields,
      idPrefix: 'vtol',
      unitType: UnitType.VTOL,
      weightClass,
    });
    return withConstructionDiagnostics(unit, this.validate(unit));
  }

  /**
   * Serialize VTOL-specific fields
   */
  protected serializeTypeSpecificFields(unit: IVTOL): Partial<ISerializedUnit> {
    return {
      configuration: 'VTOL',
      rulesLevel: String(unit.rulesLevel),
    };
  }

  /**
   * Deserialize from standard format
   */
  deserialize(_serialized: ISerializedUnit): IUnitParseResult<IVTOL> {
    return createFailureResult(['VTOL deserialization not yet implemented']);
  }

  /**
   * Validate VTOL-specific rules
   */
  protected validateTypeSpecificRules(
    unit: IVTOL,
    validationYear?: number,
  ): UnitValidationMessages {
    if (
      unit.unitType !== UnitType.VTOL ||
      !unit.movement ||
      !Array.isArray(unit.equipment)
    ) {
      return { errors: [], warnings: [], infos: [] };
    }
    try {
      blkEngineName(unit.engineType);
    } catch {
      return { errors: [], warnings: [], infos: [] };
    }
    return validateVehicleSourceRules(unit, validationYear);
  }

  protected override validateReportedWeight = validateVTOLReportedWeight;

  /**
   * Calculate VTOL weight
   */
  protected calculateTypeSpecificWeight = calculateVTOLUnitWeight;

  /**
   * Calculate VTOL BV
   */
  protected calculateTypeSpecificBV(unit: IVTOL): number {
    return calculateGroundVehicleHandlerBV(unit);
  }
}

// ============================================================================
// Registration Helper
// ============================================================================

/**
 * Create VTOL handler instance
 */
export function createVTOLHandler(): VTOLUnitHandler {
  return new VTOLUnitHandler();
}
