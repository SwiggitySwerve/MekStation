/**
 * Battle Armor Unit Handler
 *
 * Handler for parsing, validating, and serializing Battle Armor units.
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md Phase 2.4
 */

import {
  readBlkFieldLines,
  readBlkArmorTechLevel,
} from '@/services/conversion/blkConstructionFields';
import { parseBlkLineList } from '@/services/conversion/BlkParserService.helpers';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { IBlkDocument } from '@/types/formats/BlkFormat';
import {
  SquadMotionType,
  ISquadMovement,
} from '@/types/unit/BaseUnitInterfaces';
import { BA_WEIGHT_CLASS_LIMITS } from '@/types/unit/BattleArmorInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  IBattleArmor,
  IBattleArmorMountedEquipment,
  BattleArmorChassisType,
  BattleArmorWeightClass,
} from '@/types/unit/PersonnelInterfaces';
import { ISerializedUnit } from '@/types/unit/UnitSerialization';
import { IUnitParseResult } from '@/types/unit/UnitTypeHandler';
import { calculateBattleArmorBVFromUnit } from '@/utils/construction/battlearmor/battleArmorBVAdapter';
import {
  battleArmorSourceMassIssue,
  deriveBattleArmorHandlerTotals,
  hasUnweighedTrooperEquipmentMounts,
  resolveBattleArmorUnitFallbackWeightTons,
} from '@/utils/construction/battlearmor/handlerFallbackMass';
import {
  battleArmorArmManipulators,
  parseBattleArmorManipulator,
} from '@/utils/construction/battlearmor/manipulators';
import {
  getBattleArmorMaxTrooperMassKg,
  validateTrooperMass,
} from '@/utils/construction/battlearmor/mass';
import {
  deduplicateBattleArmorSlotlessMotiveLines,
  isMechanicalJumpBoosterMount,
  resolveBattleArmorBlkMovement,
} from '@/utils/construction/battlearmor/propulsionSync';
import { parseBattleArmorBlkTurret } from '@/utils/construction/battlearmor/sourceHeader';
import { isValidBattleArmorSquadSize } from '@/utils/construction/battlearmor/squad';
import { deriveBattleArmorSuitMassFromBlkSource } from '@/utils/construction/battlearmor/suitMass';
import { validateBattleArmorSource } from '@/utils/construction/battlearmor/validation';
import {
  BATTLE_ARMOR_DEFAULT_WEIGHT_CLASS_CODE,
  battleArmorCodeToPersonnelWeightClass,
  toBAWeightClass,
} from '@/utils/construction/battlearmor/weightClass';
import { hasNativeBlkHeader } from '@/utils/construction/blkSourceMass';

import {
  AbstractUnitTypeHandler,
  createFailureResult,
} from './AbstractUnitTypeHandler';
import {
  assertValidBattleArmorSource,
  buildCombinedBattleArmorUnit,
  cloneBlkDocument,
  readBattleArmorSource,
  reconcileNativeBattleArmorUnit,
} from './battleArmorNativeRevalidation';
import {
  UnitFieldParseMessages,
  UnitValidationMessages,
  createParseMessages,
  createValidationMessages,
  getRawTagBoolean,
  getRawTagNumber,
  mapLocationEquipment,
  withConstructionDiagnostics,
} from './unitHandlerShared';

// ============================================================================
// Constants
// ============================================================================

/**
 * Motion type string to enum mapping
 */
const MOTION_TYPE_MAP: Record<string, SquadMotionType> = {
  jump: SquadMotionType.JUMP,
  leg: SquadMotionType.FOOT,
  foot: SquadMotionType.FOOT,
  vtol: SquadMotionType.VTOL,
  umu: SquadMotionType.UMU,
  mechanized: SquadMotionType.MECHANIZED,
};

const LOCATION_MAP: Readonly<Record<string, BattleArmorLocation>> = {
  squad: BattleArmorLocation.SQUAD,
  body: BattleArmorLocation.BODY,
  'left arm': BattleArmorLocation.LEFT_ARM,
  'right arm': BattleArmorLocation.RIGHT_ARM,
  turret: BattleArmorLocation.TURRET,
};

// ============================================================================
// Battle Armor Unit Handler
// ============================================================================

/**
 * Handler for Battle Armor units
 */
export class BattleArmorUnitHandler extends AbstractUnitTypeHandler<IBattleArmor> {
  readonly unitType = UnitType.BATTLE_ARMOR;
  readonly displayName = 'Battle Armor';

  /**
   * BA BLKs have no Tonnage tag; Java sets weight from the trooper count
   * (BLKBattleArmorFile.java:90 `t.setWeight(t.getSquadSize())`).
   */
  protected override readonly requiresUnitTonnage = false;

  /**
   * Get available locations for Battle Armor
   */
  getLocations(): readonly string[] {
    return Object.values(BattleArmorLocation);
  }

  /**
   * Parse BA-specific fields from BLK document
   */
  protected parseTypeSpecificFields(
    document: IBlkDocument,
  ): Partial<IBattleArmor> & UnitFieldParseMessages {
    const { fields } = this.readBattleArmorFields(document);
    const parsedBattleArmorSource = cloneBlkDocument(document);
    return hasNativeBlkHeader(document)
      ? { ...fields, parsedBattleArmorSource }
      : {
          ...fields,
          headerlessBattleArmorConstruction: document,
          parsedBattleArmorSource,
        };
  }

  private readBattleArmorFields(document: IBlkDocument) {
    const { errors, warnings } = createParseMessages();

    // Chassis type
    const chassisStr = document.chassis?.toLowerCase() || 'biped';
    const chassisType =
      chassisStr === 'quad'
        ? BattleArmorChassisType.QUAD
        : BattleArmorChassisType.BIPED;

    // Squad size
    const squadSize = document.trooperCount || 4;
    if (!isValidBattleArmorSquadSize(squadSize)) {
      warnings.push(`Unusual squad size: ${squadSize}`);
    }

    // Weight class from weight code or calculation
    const weightCode =
      document.weightClass ?? BATTLE_ARMOR_DEFAULT_WEIGHT_CLASS_CODE;
    const baWeightClass =
      battleArmorCodeToPersonnelWeightClass(weightCode) ??
      BattleArmorWeightClass.MEDIUM;

    // Derive actual per-suit and squad mass from pinned source construction
    // (TestBattleArmor.java:1293-1314); incomplete/unresolvable sources stay
    // NaN rather than falling back to the class maximum cap or transport bay
    // tonnage.
    const suitMass = deriveBattleArmorSuitMassFromBlkSource(document);

    // Motion type
    const motionTypeStr = document.motionType?.toLowerCase() || 'jump';
    const motionType = MOTION_TYPE_MAP[motionTypeStr] || SquadMotionType.JUMP;

    // Movement
    const hasRawUmuTag = document.rawTags?.['umump'] !== undefined;
    const { groundMP, jumpMP, umuMP } = resolveBattleArmorBlkMovement({
      motionType,
      cruiseMP: document.cruiseMP,
      jumpingMP: document.jumpingMP,
      rawUmuMP: hasRawUmuTag
        ? getRawTagNumber(document.rawTags, 'umump')
        : undefined,
    });
    const movement: ISquadMovement = { groundMP, jumpMP, umuMP };

    // Armor
    const armorType = document.armorType || 0;
    const armorPerTrooper = document.armor?.[0] || 0;

    // Equipment
    const equipment = this.parseEquipment(document);
    const hasUnweighedTrooperMounts =
      !hasNativeBlkHeader(document) &&
      hasUnweighedTrooperEquipmentMounts(equipment, squadSize);
    const massTotals = deriveBattleArmorHandlerTotals(
      suitMass,
      hasUnweighedTrooperMounts,
    );

    // Manipulators are arm mounts; BLKs have no manipulator tag.
    const arms = battleArmorArmManipulators(equipment);
    const leftManipulator = parseBattleArmorManipulator(arms.leftArm);
    const rightManipulator = parseBattleArmorManipulator(arms.rightArm);

    // Special features
    const rawTags = document.rawTags || {};
    const turret = parseBattleArmorBlkTurret(rawTags);
    if (turret.gap) {
      errors.push(turret.gap);
    } else if (
      turret.turretCapacity !== undefined &&
      turret.turretCapacity < 0
    ) {
      errors.push(
        `Invalid negative BattleArmor Turret size (${turret.turretCapacity}) (BLKBattleArmorFile.java:146-156)`,
      );
    }
    const turretSize =
      turret.turretCapacity !== undefined && turret.turretCapacity > 0
        ? turret.turretCapacity
        : undefined;
    const hasModularTurret =
      turretSize !== undefined ? turret.modularTurret : undefined;
    // BLKBattleArmorFile.java:69-79 (pin 48fcb2f64)
    const isExoskeleton =
      readBlkFieldLines(rawTags, 'exoskeleton')[0]?.toLowerCase() === 'true';
    const clanExoWithoutHarJel =
      readBlkFieldLines(
        rawTags,
        'clan_exo_without_harjel',
      )[0]?.toLowerCase() === 'true';
    if (
      clanExoWithoutHarJel &&
      !(isClanSourceChassis(document.type ?? '') && isExoskeleton)
    ) {
      errors.push(
        'Unexpected Clan exo without HarJel found on non-Clan exoskeleton (BLKBattleArmorFile.java:73-79)',
      );
    }

    // Capabilities (derived from weight class and equipment)
    const nonAssault = baWeightClass !== BattleArmorWeightClass.ASSAULT;

    // Armor tech level (BLKFile.java:973; armor_tech_level precedes armor_tech)
    const sourceArmorTech = readBlkArmorTechLevel(
      rawTags,
      document.armorTech,
    ).value;

    const fields: Partial<IBattleArmor> & UnitFieldParseMessages = {
      unitType: UnitType.BATTLE_ARMOR,
      chassisType,
      baWeightClass,
      weightPerTrooper: massTotals.weightPerTrooper,
      totalWeight: massTotals.totalWeight,
      remainingTonnage: massTotals.remainingTonnage,
      squadSize,
      leftManipulator,
      rightManipulator,
      motionType,
      movement,
      jumpMP,
      hasMechanicalJumpBoosters:
        getRawTagBoolean(rawTags, 'mechanicaljumpboosters') ||
        equipment.some(isMechanicalJumpBoosterMount),
      umuMP,
      armorType,
      ...(sourceArmorTech !== undefined ? { sourceArmorTech } : {}),
      armorPerTrooper,
      equipment,
      hasAPMount: getRawTagBoolean(rawTags, 'apmount'),
      hasModularMount: getRawTagBoolean(rawTags, 'modularmount'),
      hasTurretMount:
        turretSize !== undefined || getRawTagBoolean(rawTags, 'turretmount'),
      ...(turretSize !== undefined ? { turretSize, hasModularTurret } : {}),
      ...(isExoskeleton ? { isExoskeleton: true } : {}),
      ...(clanExoWithoutHarJel ? { clanExoWithoutHarJel: true } : {}),
      hasStealthSystem: getRawTagBoolean(rawTags, 'stealth'),
      hasMimeticArmor: getRawTagBoolean(rawTags, 'mimetic'),
      hasFireResistantArmor: getRawTagBoolean(rawTags, 'fireresistant'),
      canSwarm: nonAssault,
      canLegAttack: true,
      canMountOmni: nonAssault,
      errors,
      warnings,
    };
    return { fields, massTotals, suitMass };
  }

  private sourceAdapter() {
    return {
      sourceTypeError: (doc: IBlkDocument) => this.sourceTypeError(doc),
      parseCommonFields: (doc: IBlkDocument) => this.parseCommonFields(doc),
      readBattleArmorFields: (doc: IBlkDocument) =>
        this.readBattleArmorFields(doc),
    };
  }

  private readCurrentSource(unit: IBattleArmor) {
    return readBattleArmorSource(unit, this.sourceAdapter());
  }

  /**
   * Parse equipment from BLK document
   */
  private parseEquipment(
    document: IBlkDocument,
  ): readonly IBattleArmorMountedEquipment[] {
    const located = mapLocationEquipment(
      document.equipmentByLocation,
      (locationKey) => this.normalizeLocation(locationKey),
      ({ mountId, item, location, locationKey }) => ({
        id: `mount-${mountId}`,
        equipmentId: item,
        unitLocation: locationKey,
        name: item,
        location,
        isAPMount: locationKey.toLowerCase().includes('ap'),
        isTurretMounted: locationKey.toLowerCase().includes('turret'),
        isModular: false,
      }),
    );
    // BLKFile.java:404,469 loads slotless_equipment (jump jets, VTOL and UMU
    // gear) at LOC_NONE; the converted catalog lists the same items with the
    // native location NONE and the editor mapping keeps them in the squad.
    const slotless = deduplicateBattleArmorSlotlessMotiveLines(
      parseBlkLineList(document.rawTags?.['slotless_equipment']) ?? [],
    ).map((item, index) => ({
      id: `mount-${located.length + index}`,
      equipmentId: item,
      unitLocation: 'NONE',
      name: item,
      location: BattleArmorLocation.SQUAD,
      isAPMount: false,
      isTurretMounted: false,
      isModular: false,
    }));
    return [...located, ...slotless];
  }

  /**
   * Normalize location string to BattleArmorLocation enum
   */
  private normalizeLocation(locationKey: string): BattleArmorLocation {
    const normalized = locationKey.toLowerCase().replace(' equipment', '');
    return LOCATION_MAP[normalized] ?? BattleArmorLocation.SQUAD;
  }

  /**
   * Combine common and BA-specific fields into IBattleArmor
   */
  protected combineFields(
    commonFields: ReturnType<typeof this.parseCommonFields>,
    typeSpecificFields: Partial<IBattleArmor>,
  ): IBattleArmor {
    const result = buildCombinedBattleArmorUnit(
      commonFields,
      typeSpecificFields,
    );
    return withConstructionDiagnostics(result, this.validate(result));
  }

  protected override serializationErrors(
    unit: IBattleArmor,
  ): readonly string[] | undefined {
    return this.readCurrentSource(unit)?.sourceErrors;
  }
  /**
   * Serialize BA-specific fields
   */
  protected serializeTypeSpecificFields(
    unit: IBattleArmor,
  ): Partial<ISerializedUnit> {
    return {
      configuration: unit.chassisType,
      rulesLevel: String(unit.rulesLevel),
    };
  }

  /**
   * Deserialize from standard format
   */
  deserialize(_serialized: ISerializedUnit): IUnitParseResult<IBattleArmor> {
    return createFailureResult([
      'Battle Armor deserialization not yet implemented',
    ]);
  }

  protected override constructionUnit(unit: IBattleArmor): IBattleArmor {
    return reconcileNativeBattleArmorUnit(unit, this.sourceAdapter());
  }

  /**
   * Validate BA-specific rules
   */
  protected validateTypeSpecificRules(
    unit: IBattleArmor,
    validationYear?: number,
  ): UnitValidationMessages {
    const { errors, warnings, infos } = createValidationMessages();

    // Squad size validation (BLKBattleArmorFile.java:81-84: integer 1..6)
    if (!isValidBattleArmorSquadSize(unit.squadSize)) {
      errors.push('Battle Armor squad size must be between 1 and 6');
    }

    // Weight per trooper validation (TestBattleArmor.java:1033-1064):
    // When native BLK construction already checked this exact suit mass and
    // weight class in validateCommonRules (`constructionWeightErrors`), do not
    // duplicate errors or override Java's t=1..squadSize-1 loop. Otherwise,
    // overweight, zero, negative, non-finite, and unknown-class entries fail
    // closed as errors; positive values below minMassKg remain warnings.
    const normalizedClass = toBAWeightClass(unit.baWeightClass);
    const thresholds =
      normalizedClass === undefined
        ? undefined
        : BA_WEIGHT_CLASS_LIMITS[normalizedClass];
    const source = this.readCurrentSource(unit);
    if (source?.sourceErrors.length) {
      errors.push(...source.sourceErrors);
    }
    const parsedSource = source && 'suitMass' in source ? source : undefined;
    const nativeSuitMass = unit.nativePersonnelConstruction
      ? parsedSource?.suitMass
      : undefined;
    if (
      parsedSource &&
      !source?.sourceErrors.length &&
      Number.isFinite(unit.weightPerTrooper) &&
      unit.weightPerTrooper > 0
    ) {
      const issue = battleArmorSourceMassIssue(unit, parsedSource);
      if (issue) errors.push(`Construction weight unavailable: ${issue}`);
    }
    const currentClassCapKg = getBattleArmorMaxTrooperMassKg(
      unit.baWeightClass,
    );
    const nativeMassAlreadyChecked =
      nativeSuitMass !== undefined &&
      Object.is(unit.weightPerTrooper, nativeSuitMass.perSuitMassKg) &&
      Object.is(currentClassCapKg, nativeSuitMass.classBudgetPerSuitKg);

    if (!nativeMassAlreadyChecked) {
      const trooperMassResult = validateTrooperMass(
        unit.weightPerTrooper,
        unit.baWeightClass,
      );
      if (!trooperMassResult.isValid) {
        errors.push(...trooperMassResult.errors);
      } else if (
        thresholds !== undefined &&
        unit.weightPerTrooper < thresholds.minMassKg
      ) {
        warnings.push(
          `Weight per trooper (${unit.weightPerTrooper}kg) is below minimum ${thresholds.minMassKg}kg for weight class ${unit.baWeightClass}`,
        );
      }
    }

    // Assault BA limitations
    if (unit.baWeightClass === BattleArmorWeightClass.ASSAULT) {
      if (unit.canSwarm) {
        errors.push('Assault Battle Armor cannot perform swarm attacks');
      }
      if (unit.canMountOmni) {
        errors.push('Assault Battle Armor cannot mount on OmniMechs');
      }
    }

    // Armor validation (max varies by weight class)
    errors.push(...validateBattleArmorSource(unit, validationYear));

    return { errors, warnings, infos };
  }

  /** The suit calculation must check any typed edits against native mass. */
  protected override nativeWeight(): undefined {
    return undefined;
  }

  protected calculateTypeSpecificWeight(unit: IBattleArmor): number {
    const parsedSource = assertValidBattleArmorSource(
      this.readCurrentSource(unit),
      'Construction weight unavailable',
    );
    return resolveBattleArmorUnitFallbackWeightTons(unit, parsedSource);
  }

  /**
   * Calculate BA BV
   */
  protected calculateTypeSpecificBV(unit: IBattleArmor): number {
    assertValidBattleArmorSource(
      this.readCurrentSource(unit),
      'Battle Armor BV unavailable',
    );
    return calculateBattleArmorBVFromUnit(unit).final;
  }
}

/**
 * Create Battle Armor handler instance
 */
export function createBattleArmorHandler(): BattleArmorUnitHandler {
  return new BattleArmorUnitHandler();
}
