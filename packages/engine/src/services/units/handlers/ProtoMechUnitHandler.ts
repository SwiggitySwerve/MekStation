import { readBlkArmorTechLevel } from '@/services/conversion/blkConstructionFields';
import { readBlkProtoBooster } from '@/services/conversion/BlkProtoEquipment';
/**
 * ProtoMech Unit Handler
 *
 * Handler for parsing, validating, and serializing ProtoMech units.
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md Phase 2.6
 */
import { readBlkProtoEquipmentEntry } from '@/services/conversion/BlkProtoEquipmentEntry';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums';
import {
  BLK_PROTOMECH_ARMOR_LOCATIONS,
  BLK_PROTOMECH_CHASSIS,
  IBlkDocument,
} from '@/types/formats/BlkFormat';
import {
  SquadMotionType,
  ISquadMovement,
} from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  IProtoMech,
  IProtoMechMountedEquipment,
} from '@/types/unit/PersonnelInterfaces';
import {
  ProtoChassis,
  ProtoLocation,
  type IProtoArmorByLocation,
  type IProtoMechUnit,
} from '@/types/unit/ProtoMechInterfaces';
import { ISerializedUnit } from '@/types/unit/UnitSerialization';
import { IUnitParseResult } from '@/types/unit/UnitTypeHandler';
import {
  computeProtoEngineRating,
  computeRunMP,
  computeProtoEngineWeight,
  computeProtoWeight,
  getProtoEngineWeightError,
  computeProtoStructure,
  getProtoStructureTonnageError,
  getProtoMainGunTopologyError,
  getProtoArmorErrors,
  getProtoUnitWeightClass,
  getProtoWeightClass,
} from '@/utils/construction/protomech';
import { getProtoArmorName } from '@/utils/construction/protomech/armorType';
import { projectProtoMechEquipment } from '@/utils/construction/protomech/equipmentProjection';
import { calculateProtoMechBV } from '@/utils/construction/protomech/protoMechBV';
import { isProtoMagneticClampEquipment } from '@/utils/construction/protomech/systemEquipment';
import { getProtoSourceConstructionErrors } from '@/utils/construction/protomech/validation';

import {
  AbstractUnitTypeHandler,
  createFailureResult,
} from './AbstractUnitTypeHandler';
import {
  UnitFieldParseMessages,
  UnitValidationMessages,
  buildCommonUnitFields,
  createParseMessages,
  createValidationMessages,
  getRawTagBoolean,
  mapLocationEquipment,
  pushSourceLoadNumberErrors,
  withConstructionDiagnostics,
} from './unitHandlerShared';

// ============================================================================
// Constants
// ============================================================================

/**
 * Location string to enum mapping
 */
const LOCATION_MAP: Record<string, ProtoMechLocation> = {
  head: ProtoMechLocation.HEAD,
  'head equipment': ProtoMechLocation.HEAD,
  torso: ProtoMechLocation.TORSO,
  'torso equipment': ProtoMechLocation.TORSO,
  'main gun': ProtoMechLocation.MAIN_GUN,
  'main gun equipment': ProtoMechLocation.MAIN_GUN,
  'left arm': ProtoMechLocation.LEFT_ARM,
  'left arm equipment': ProtoMechLocation.LEFT_ARM,
  'right arm': ProtoMechLocation.RIGHT_ARM,
  'right arm equipment': ProtoMechLocation.RIGHT_ARM,
  legs: ProtoMechLocation.LEGS,
  'legs equipment': ProtoMechLocation.LEGS,
};

// ============================================================================
// ProtoMech Unit Handler
// ============================================================================

/**
 * Handler for ProtoMech units
 */
export class ProtoMechUnitHandler extends AbstractUnitTypeHandler<IProtoMech> {
  readonly unitType = UnitType.PROTOMECH;
  readonly displayName = 'ProtoMech';

  /**
   * Get available locations for ProtoMechs
   */
  getLocations(): readonly string[] {
    return Object.values(ProtoMechLocation);
  }

  /**
   * Parse ProtoMech-specific fields from BLK document
   */
  protected parseTypeSpecificFields(
    document: IBlkDocument,
  ): Partial<IProtoMech> & UnitFieldParseMessages {
    const { errors, warnings } = createParseMessages();
    const native = document.unitType.toLowerCase() === 'protomek';
    if (!/^(Clan|IS) Level [1-4]$/i.test(document.type)) {
      errors.push(`Unsupported ProtoMek type: ${document.type}`);
    }
    if (native) {
      pushSourceLoadNumberErrors(errors, document, 'cruiseMP');
      if (
        document.jumpingMP !== undefined ||
        document.rawTags.jumpingMP !== undefined
      ) {
        pushSourceLoadNumberErrors(errors, document, 'jumpingMP');
      }
      // Values come from readBlkIntBlock; BLKProtoMekFile.java:109-118 checks the count only.
      if (![5, 6].includes(document.armor.length)) {
        errors.push(
          'Invalid ProtoMek armor: expected five or six location values',
        );
      }
    }
    const structureError = getProtoStructureTonnageError(document.tonnage);
    if (structureError) errors.push(structureError);
    const chassisType = this.parseChassis(document, errors);
    if (errors.length > 0) return { errors, warnings };

    // Point/squad size (typically 5)
    const pointSize = document.trooperCount || 5;
    const squadSize = pointSize; // Same as point size for ProtoMechs

    // Weight per unit (individual ProtoMech weight in tons)
    const weightPerUnit = document.tonnage;
    if (weightPerUnit < 2 || weightPerUnit > 9) {
      warnings.push(`Unusual ProtoMech weight: ${weightPerUnit} tons`);
    }

    // Engine and movement
    const cruiseMP = document.cruiseMP ?? 4;
    const jumpMP = document.jumpingMP || 0;

    // Motion type
    const motionType = jumpMP > 0 ? SquadMotionType.JUMP : SquadMotionType.FOOT;
    const movement: ISquadMovement = { groundMP: cruiseMP, jumpMP, umuMP: 0 };

    // Armor per location
    const armor = document.armor || [];
    const armorByLocation = this.parseArmorByLocation(armor);
    const armorPerTrooper = armor.reduce((sum, val) => sum + val, 0);

    // Equipment
    const equipment = this.parseEquipment(document);

    // BLKProtoMekFile derives topology from armor count, even for an empty mount.
    const hasMainGun = armor.length === 6;
    const booster = readBlkProtoBooster(
      document.equipmentByLocation,
      hasMainGun,
      document.type,
    );
    errors.push(...booster.errors);
    if (errors.length > 0) return { errors, warnings };
    const structureByLocation = computeProtoStructure(
      weightPerUnit,
      chassisType,
      hasMainGun,
    );
    const topologyError = getProtoMainGunTopologyError(
      hasMainGun,
      equipment.map((item) => item.location),
      armorByLocation[ProtoMechLocation.MAIN_GUN],
    );
    if (topologyError)
      warnings.push(`${topologyError}; upstream ignores these entries`);

    // Special features from raw tags
    const rawTags = document.rawTags || {};
    const engineRating = computeProtoEngineRating(
      weightPerUnit,
      cruiseMP,
      chassisType,
    );
    const hasMyomerBooster = booster.hasMyomerBooster;
    // MegaMek 48fcb2f64 BLKProtoMekFile.java:145,220-238 loads the mount.
    // The extra flag only exists on older MekStation exports.
    const hasMagneticClamps =
      equipment.some(isProtoMagneticClampEquipment) ||
      getRawTagBoolean(rawTags, 'magneticclamps');
    const hasExtendedTorsoTwist = getRawTagBoolean(
      rawTags,
      'extendedtorsotwist',
    );

    return {
      unitType: UnitType.PROTOMECH,
      originalBuildYear: document.originalBuildYear,
      sourceArmorTech: readBlkArmorTechLevel(rawTags, document.armorTech).value,
      weightPerUnit,
      pointSize,
      squadSize,
      engineRating,
      engineWeight: computeProtoEngineWeight(engineRating),
      cruiseMP,
      jumpMP,
      motionType,
      movement,
      armorPerTrooper,
      hasMainGun,
      armorByLocation,
      armorType: document.armorType,
      structureByLocation,
      equipment,
      chassisType,
      hasMyomerBooster,
      hasMagneticClamps,
      hasExtendedTorsoTwist,
      errors,
      warnings,
    };
  }

  private parseChassis(document: IBlkDocument, errors: string[]): ProtoChassis {
    const motion = document.motionType?.trim().toLowerCase();
    let chassis: ProtoChassis = ProtoChassis.BIPED;
    if (motion !== undefined || document.rawTags.motion_type !== undefined) {
      const entry = Object.entries(BLK_PROTOMECH_CHASSIS).find(
        ([name]) => name.toLowerCase() === motion,
      );
      if (!entry)
        errors.push(`Unsupported ProtoMek motion_type: ${document.motionType}`);
      else chassis = entry[1];
    } else if (document.unitType.toLowerCase() === 'protomek') {
      errors.push('Missing required ProtoMek motion_type');
    } else if (getRawTagBoolean(document.rawTags, 'glider')) {
      chassis = ProtoChassis.GLIDER;
    } else if (getRawTagBoolean(document.rawTags, 'quad')) {
      chassis = ProtoChassis.QUAD;
    }
    return chassis === ProtoChassis.BIPED && document.tonnage >= 10
      ? ProtoChassis.ULTRAHEAVY
      : chassis;
  }

  /** Parse armor values into location-keyed record. */
  private parseArmorByLocation(
    armor: readonly number[],
  ): Record<ProtoMechLocation, number> {
    const result: Record<ProtoMechLocation, number> = {
      [ProtoMechLocation.HEAD]: 0,
      [ProtoMechLocation.TORSO]: 0,
      [ProtoMechLocation.LEFT_ARM]: 0,
      [ProtoMechLocation.RIGHT_ARM]: 0,
      [ProtoMechLocation.LEGS]: 0,
      [ProtoMechLocation.MAIN_GUN]: 0,
    };

    BLK_PROTOMECH_ARMOR_LOCATIONS.forEach((loc, index) => {
      if (index < armor.length) {
        result[loc] = armor[index];
      }
    });

    return result;
  }

  /**
   * Parse equipment from BLK document
   */
  private parseEquipment(
    document: IBlkDocument,
  ): readonly IProtoMechMountedEquipment[] {
    return mapLocationEquipment(
      document.equipmentByLocation,
      (locationKey) => this.normalizeLocation(locationKey),
      ({ mountId, item, location, locationKey }) => ({
        id: `mount-${mountId}`,
        equipmentId: item,
        name: item,
        blkSource: {
          ...readBlkProtoEquipmentEntry(item),
          blockKey: locationKey,
        },
        location,
        isMainGun: location === ProtoMechLocation.MAIN_GUN,
      }),
    );
  }

  /**
   * Normalize location string to ProtoMechLocation enum
   */
  private normalizeLocation(locationKey: string): ProtoMechLocation {
    const normalized = locationKey.toLowerCase();
    return LOCATION_MAP[normalized] || ProtoMechLocation.TORSO;
  }

  /**
   * Combine common and ProtoMech-specific fields into IProtoMech
   */
  protected combineFields(
    commonFields: ReturnType<typeof this.parseCommonFields>,
    typeSpecificFields: Partial<IProtoMech>,
  ): IProtoMech {
    // Weight class based on individual ProtoMech tonnage (single pinned owner)
    const weightClass = getProtoUnitWeightClass(
      typeSpecificFields.weightPerUnit || 5,
    );

    const unit = {
      ...buildCommonUnitFields({
        commonFields,
        idPrefix: 'protomech',
        unitType: UnitType.PROTOMECH,
        weightClass: weightClass,
      }),
      ...typeSpecificFields,
    } as IProtoMech;
    return withConstructionDiagnostics(unit, this.validate(unit));
  }

  /**
   * Serialize ProtoMech-specific fields
   */
  protected serializeTypeSpecificFields(
    unit: IProtoMech,
  ): Partial<ISerializedUnit> {
    // Project the canonical chassisType discriminant onto the legacy
    // serialized "configuration" string. Only QUAD vs everything-else is
    // observable at this boundary; Glider and Ultraheavy are stored on the
    // chassisType field itself.
    return {
      configuration: unit.chassisType === ProtoChassis.QUAD ? 'Quad' : 'Biped',
      rulesLevel: String(unit.rulesLevel),
    };
  }

  /**
   * Deserialize from standard format
   */
  deserialize(_serialized: ISerializedUnit): IUnitParseResult<IProtoMech> {
    return createFailureResult([
      'ProtoMech deserialization not yet implemented',
    ]);
  }

  /**
   * Validate ProtoMech-specific rules
   */
  protected validateTypeSpecificRules(
    unit: IProtoMech,
    validationYear?: number,
  ): UnitValidationMessages {
    const { errors, warnings, infos } = createValidationMessages();
    errors.push(
      ...getProtoArmorErrors(
        unit.weightPerUnit,
        unit.chassisType,
        unit.hasMainGun,
        unit.structureByLocation,
        unit.armorByLocation,
      ),
    );
    const engineMassError = getProtoEngineWeightError(unit.engineRating);
    if (engineMassError) errors.push(engineMassError);

    errors.push(...getProtoSourceConstructionErrors(unit, validationYear));

    // Point size (typically 5)
    if (unit.pointSize < 1 || unit.pointSize > 6) {
      warnings.push('Unusual point size (standard is 5)');
    }

    // Movement validation
    if (unit.cruiseMP < 1) {
      errors.push('ProtoMech must have at least 1 cruise MP');
    }

    // Tech base validation
    if (unit.techBase !== TechBase.CLAN) {
      warnings.push('ProtoMechs are Clan-only technology');
    }

    return { errors, warnings, infos };
  }

  /**
   * Calculate single-unit ProtoMech construction mass via the established
   * `computeProtoWeight` owner (pinned MegaMek `48fcb2f64a1b`,
   * `TestProtoMek.java:170-173`, `TestEntity.java:1011-1033`).
   *
   * Never multiplies by `pointSize` or conflates single-unit mass with bay
   * transport cost (`ProtoMekBay.java:120-122,159-161`: 50 t per 5-unit Point).
   * Throws `Construction weight unavailable` when required mass inputs cannot
   * be resolved, matching `nativeConstructionWeight`.
   */
  protected calculateTypeSpecificWeight(unit: IProtoMech): number {
    const { total, missingEquipment } = computeProtoWeight(unit);
    if (total === null || !Number.isFinite(total) || missingEquipment.length) {
      const reasons = [...new Set(missingEquipment.filter(Boolean))];
      throw new Error(
        `Construction weight unavailable: ${reasons.join('; ') || 'unresolved ProtoMech mass'}`,
      );
    }
    return total;
  }

  /**
   * Calculate ProtoMech BV using the full BV 2.0 calculator.
   *
   * Adapts the legacy `IProtoMech` shape (used by this handler) onto the
   * canonical `IProtoMechUnit` shape consumed by
   * {@link calculateProtoMechBV}, then returns the `final` breakdown field.
   *
   * The legacy stub that combined armor × 15 + cruiseMP × 10 + jumpMP × 15
   * is replaced: per the spec, the full BV 2.0 proto formula (defensive +
   * offensive, chassis multiplier, pilot adjustment) now applies.
   *
   * @spec openspec/changes/add-protomech-battle-value/specs/protomech-unit-system/spec.md
   *       — Requirement: Scope — Full BV Calculation Included
   * @spec openspec/changes/add-protomech-battle-value/specs/battle-value-system/spec.md
   *       — Requirement: ProtoMech BV Dispatch
   */
  protected calculateTypeSpecificBV(unit: IProtoMech): number {
    return this.calculateBVBreakdown(unit).final;
  }

  /** The same BV path as calculateBV, retaining aggregates for parity evidence. */
  calculateBVBreakdown(
    unit: IProtoMech,
  ): ReturnType<typeof calculateProtoMechBV> {
    return calculateProtoMechBV(this.toProtoMechUnit(unit));
  }

  /**
   * Adapter: legacy IProtoMech → canonical IProtoMechUnit for the BV path.
   *
   * The BV calculator only reads a subset of fields on the unit — armor,
   * structure, equipment, MP, chassis, tonnage. This adapter fills those
   * accurately and uses sensible defaults for identity fields that the
   * calculator does not inspect but TypeScript still requires.
   */
  private toProtoMechUnit(unit: IProtoMech): IProtoMechUnit {
    // chassisType is the canonical discriminant on IProtoMech; the BV-shape
    // unit reuses it directly so the two layers cannot drift.
    const chassisType: ProtoChassis = unit.chassisType;

    const weightClass = getProtoWeightClass(unit.weightPerUnit);

    const armorByLocation: IProtoArmorByLocation = {
      [ProtoLocation.HEAD]: unit.armorByLocation[ProtoMechLocation.HEAD] ?? 0,
      [ProtoLocation.TORSO]: unit.armorByLocation[ProtoMechLocation.TORSO] ?? 0,
      [ProtoLocation.LEFT_ARM]:
        unit.armorByLocation[ProtoMechLocation.LEFT_ARM] ?? 0,
      [ProtoLocation.RIGHT_ARM]:
        unit.armorByLocation[ProtoMechLocation.RIGHT_ARM] ?? 0,
      [ProtoLocation.LEGS]: unit.armorByLocation[ProtoMechLocation.LEGS] ?? 0,
      [ProtoLocation.MAIN_GUN]:
        unit.armorByLocation[ProtoMechLocation.MAIN_GUN] ?? 0,
    };
    const structureByLocation: IProtoArmorByLocation = {
      [ProtoLocation.HEAD]:
        unit.structureByLocation[ProtoMechLocation.HEAD] ?? 0,
      [ProtoLocation.TORSO]:
        unit.structureByLocation[ProtoMechLocation.TORSO] ?? 0,
      [ProtoLocation.LEFT_ARM]:
        unit.structureByLocation[ProtoMechLocation.LEFT_ARM] ?? 0,
      [ProtoLocation.RIGHT_ARM]:
        unit.structureByLocation[ProtoMechLocation.RIGHT_ARM] ?? 0,
      [ProtoLocation.LEGS]:
        unit.structureByLocation[ProtoMechLocation.LEGS] ?? 0,
      [ProtoLocation.MAIN_GUN]:
        unit.structureByLocation[ProtoMechLocation.MAIN_GUN] ?? 0,
    };

    const equipment = projectProtoMechEquipment(unit.equipment, (location) =>
      this.toBVLocation(location),
    );

    // Legacy IProtoMech uses cruiseMP for base Walk; the owner derives Run.
    const walkMP = unit.cruiseMP;
    const runMP = computeRunMP(unit.cruiseMP, unit.hasMyomerBooster);

    return {
      id: unit.id,
      name: unit.name,
      chassis: unit.metadata?.chassis ?? '',
      model: unit.metadata?.model ?? '',
      // IUnitMetadata has no mulId; legacy IProtoMech handler does not track
      // it. The BV calculator does not read this field, so we pass a stable
      // placeholder to satisfy the IProtoMechUnit shape.
      mulId: '-1',
      year: unit.metadata?.year ?? 3060,
      unitType: UnitType.PROTOMECH,
      techBase: unit.techBase,
      tonnage: unit.weightPerUnit,
      weightClass,
      chassisType,
      pointSize: unit.pointSize,
      walkMP,
      runMP,
      jumpMP: unit.jumpMP,
      engineRating: unit.engineRating,
      engineWeight: computeProtoEngineWeight(unit.engineRating),
      myomerBooster: unit.hasMyomerBooster,
      // Glider Wings is a passive special equipment of the Glider chassis;
      // derive from the discriminant so the projection always matches.
      glidingWings: unit.chassisType === ProtoChassis.GLIDER,
      armorType: getProtoArmorName(unit.armorType),
      armorByLocation,
      structureByLocation,
      hasMainGun: unit.hasMainGun,
      mainGunWeaponId: undefined,
      equipment,
      isModified: false,
      createdAt: 0,
      lastModifiedAt: 0,
    };
  }

  /**
   * Map the handler's ProtoMechLocation enum onto the BV calculator's
   * ProtoLocation enum. Both use identical string values today, but this
   * explicit map localizes any future divergence.
   */
  private toBVLocation(loc: ProtoMechLocation): ProtoLocation {
    switch (loc) {
      case ProtoMechLocation.HEAD:
        return ProtoLocation.HEAD;
      case ProtoMechLocation.TORSO:
        return ProtoLocation.TORSO;
      case ProtoMechLocation.LEFT_ARM:
        return ProtoLocation.LEFT_ARM;
      case ProtoMechLocation.RIGHT_ARM:
        return ProtoLocation.RIGHT_ARM;
      case ProtoMechLocation.LEGS:
        return ProtoLocation.LEGS;
      case ProtoMechLocation.MAIN_GUN:
        return ProtoLocation.MAIN_GUN;
      default:
        return ProtoLocation.TORSO;
    }
  }
}

/**
 * Create ProtoMech handler instance
 */
export function createProtoMechHandler(): ProtoMechUnitHandler {
  return new ProtoMechUnitHandler();
}
