/**
 * Space Station Unit Handler
 *
 * Handler for parsing, validating, and serializing Space Station units.
 * Space stations are large orbital or deep-space installations, typically immobile.
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { ISerializedUnit } from '@/types/unit/UnitSerialization';
import type { IUnitParseResult } from '@/types/unit/UnitTypeHandler';

import { CapitalShipLocation } from '@/types/construction/UnitLocation';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getAerospaceWeightClass } from '@/utils/construction/aerospace/weightClass';

import type { ISpaceStation } from './SpaceStationUnitHandler.types';

import { capitalDocumentJumpFields } from '../capitalBlkBlocks';
import {
  AbstractUnitTypeHandler,
  createFailureResult,
} from './AbstractUnitTypeHandler';
import { calculateLargeAerospaceHandlerBV } from './capitalShipBVAdapter';
import {
  parseCapitalArmorByArc,
  parseCapitalEquipment,
  parseCapitalVesselBasics,
} from './capitalShipHandlerShared';
import { validateSpaceStation } from './SpaceStationUnitHandler.calculations';
import {
  parseStationType,
  parseCrewConfiguration,
  parseTransportBays,
  parseQuarters,
  parseNumericRaw,
  getBooleanFromRaw,
} from './SpaceStationUnitHandler.helpers';
import { SpaceStationType } from './SpaceStationUnitHandler.types';
import {
  type UnitFieldParseMessages,
  type UnitValidationMessages,
  combineCommonUnitFields,
  createParseMessages,
  serializeConfigurationWithRulesLevel,
} from './unitHandlerShared';

// Re-export the handler-local interface and station-type enum so
// existing consumers can still import them from this module (or via
// the barrel `index.ts`). The canonical definitions now live in
// `./SpaceStationUnitHandler.types` to break the orchestrator <->
// leaf circular import.
export { SpaceStationType };

// ============================================================================
// Space Station Unit Handler
// ============================================================================

/**
 * Handler for Space Station units
 */
export class SpaceStationUnitHandler extends AbstractUnitTypeHandler<ISpaceStation> {
  readonly unitType = UnitType.SPACE_STATION;
  readonly displayName = 'Space Station';

  /**
   * Get available locations for Space Stations
   */
  getLocations(): readonly string[] {
    return Object.values(CapitalShipLocation);
  }

  /**
   * Parse Space Station-specific fields from BLK document
   */
  protected parseTypeSpecificFields(
    document: IBlkDocument,
  ): Partial<ISpaceStation> & UnitFieldParseMessages {
    const { errors, warnings } = createParseMessages();

    // Space stations are always spheroid (or modular)
    const motionType = AerospaceMotionType.SPHEROID;

    const basics = parseCapitalVesselBasics(document, {
      includeEngineType: false,
    });
    const armorByArc = parseCapitalArmorByArc(basics.armor, errors);

    // Station type
    const rawTags = document.rawTags || {};
    const stationType = parseStationType(rawTags);

    // Docking collars and grav decks
    const jumpFields = capitalDocumentJumpFields(
      document,
      UnitType.SPACE_STATION,
    );
    const { dockingCollars } = jumpFields;
    const gravDecks = jumpFields.gravDecks.length;

    // HPG
    const hasHPG = getBooleanFromRaw(rawTags, 'hpg');

    // K-F Drive (rare for stations but possible)
    const hasKFDrive = getBooleanFromRaw(rawTags, 'kfdrive');

    // Pressurized modules
    const pressurizedModules =
      parseNumericRaw(rawTags, 'pressurizedmodules') || 1;

    // Crew configuration
    const crewConfiguration = parseCrewConfiguration(document);

    // Transport bays
    const transportBays = parseTransportBays(document);

    // Crew quarters
    const quarters = parseQuarters(document);

    // Equipment
    const equipment = parseCapitalEquipment(document, { errors });

    // Escape pods and life boats
    const escapePods = document.escapePod || 0;
    const lifeBoats = document.lifeBoat || 0;

    // TestAdvancedAerospace.getMinTonnage (:208-215, MegaMek 48fcb2f64)
    if (document.tonnage < 2000) {
      warnings.push('Space stations weigh at least 2,000 tons');
    }

    return {
      unitType: UnitType.SPACE_STATION,
      motionType,
      stationType,
      ...basics,
      armorByArc,
      dockingCollars,
      gravDecks,
      hasHPG,
      hasKFDrive,
      pressurizedModules,
      crewConfiguration,
      transportBays,
      quarters,
      equipment,
      escapePods,
      lifeBoats,
      errors,
      warnings,
    } satisfies Partial<ISpaceStation> & UnitFieldParseMessages;
  }

  /**
   * Combine common and Space Station-specific fields
   */
  protected combineFields(
    commonFields: ReturnType<typeof this.parseCommonFields>,
    typeSpecificFields: Partial<ISpaceStation>,
  ): ISpaceStation {
    return combineCommonUnitFields<ISpaceStation>({
      commonFields,
      typeSpecificFields,
      idPrefix: 'space-station',
      unitType: UnitType.SPACE_STATION,
      weightClass: getAerospaceWeightClass(commonFields.tonnage, {
        unitType: UnitType.SPACE_STATION,
      }),
    });
  }

  /**
   * Serialize Space Station-specific fields
   */
  protected serializeTypeSpecificFields(
    unit: ISpaceStation,
  ): Partial<ISerializedUnit> {
    return serializeConfigurationWithRulesLevel(
      `Space Station (${unit.stationType})`,
      unit.rulesLevel,
    );
  }

  /**
   * Deserialize from standard format
   */
  deserialize(_serialized: ISerializedUnit): IUnitParseResult<ISpaceStation> {
    return createFailureResult([
      'Space Station deserialization not yet implemented',
    ]);
  }

  protected validateTypeSpecificRules(
    unit: ISpaceStation,
  ): UnitValidationMessages {
    return validateSpaceStation(unit);
  }

  /**
   * Calculate Space Station weight
   */
  protected calculateTypeSpecificWeight(unit: ISpaceStation): number {
    return unit.tonnage;
  }

  protected calculateTypeSpecificBV(unit: ISpaceStation): number {
    return calculateLargeAerospaceHandlerBV(unit);
  }
}

// ============================================================================
// Registration Helper
// ============================================================================

/**
 * Create Space Station handler instance
 */
export function createSpaceStationHandler(): SpaceStationUnitHandler {
  return new SpaceStationUnitHandler();
}
