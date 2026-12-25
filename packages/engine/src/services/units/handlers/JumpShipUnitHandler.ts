/**
 * JumpShip Unit Handler
 *
 * Handler for parsing, validating, and serializing JumpShip units.
 * JumpShips are large interstellar transport vessels equipped with Kearny-Fuchida drives.
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import { CapitalShipLocation } from '@/types/construction/UnitLocation';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getAerospaceWeightClass } from '@/utils/construction/aerospace/weightClass';

import type { IJumpShip } from './JumpShipUnitHandler.types';

import { capitalDocumentJumpFields } from '../capitalBlkBlocks';
import { AbstractUnitTypeHandler } from './AbstractUnitTypeHandler';
import { calculateLargeAerospaceHandlerBV } from './capitalShipBVAdapter';
import {
  buildCapitalCrewConfiguration,
  parseCapitalArmorByArc,
  parseCapitalCrewQuarters,
  parseCapitalEquipment,
  parseCapitalTransportBays,
  parseCapitalVesselBasics,
} from './capitalShipHandlerShared';
import { validateJumpShip } from './JumpShipUnitHandler.calculations';
import { parseKFDrive } from './JumpShipUnitHandler.helpers';
import {
  getRawTagBoolean,
  type UnitFieldParseMessages,
  type UnitValidationMessages,
  combineCommonUnitFields,
  createParseMessages,
  serializeConfigurationWithRulesLevel,
} from './unitHandlerShared';

// ============================================================================
// JumpShip Unit Handler
// ============================================================================

/**
 * Handler for JumpShip units
 */
export class JumpShipUnitHandler extends AbstractUnitTypeHandler<IJumpShip> {
  readonly unitType = UnitType.JUMPSHIP;
  readonly displayName = 'JumpShip';

  /**
   * Get available locations for JumpShips
   */
  getLocations(): readonly string[] {
    return Object.values(CapitalShipLocation);
  }

  /**
   * Parse JumpShip-specific fields from BLK document
   */
  protected parseTypeSpecificFields(
    document: IBlkDocument,
  ): Partial<IJumpShip> & UnitFieldParseMessages {
    const { errors, warnings } = createParseMessages();

    // JumpShips are always spheroid
    const motionType = AerospaceMotionType.SPHEROID;

    const basics = parseCapitalVesselBasics(document);
    const armorByArc = parseCapitalArmorByArc(basics.armor, errors);

    // K-F Drive
    const rawTags = document.rawTags;
    const jumpFields = capitalDocumentJumpFields(document, UnitType.JUMPSHIP);
    const kfDrive = parseKFDrive(
      rawTags,
      document.tonnage,
      jumpFields.hasLFBattery,
    );
    const { dockingCollars } = jumpFields;
    const gravDecks = jumpFields.gravDecks.length;

    // HPG
    const hpg = getRawTagBoolean(rawTags, 'hpg');

    // Crew configuration
    const crewConfiguration = buildCapitalCrewConfiguration(document, 2);

    // Transport bays
    const transportBays = parseCapitalTransportBays(document);

    // Crew quarters
    const quarters = parseCapitalCrewQuarters(document);

    // Equipment
    const equipment = parseCapitalEquipment(document, { errors });

    // Escape pods and life boats
    const escapePods = document.escapePod || 0;
    const lifeBoats = document.lifeBoat || 0;

    // Tonnage validation (JumpShips: 50,000+ tons)
    if (document.tonnage < 50000) {
      errors.push('JumpShip tonnage must be at least 50,000 tons');
    }

    return {
      unitType: UnitType.JUMPSHIP,
      motionType,
      ...basics,
      armorByArc,
      kfDrive,
      dockingCollars,
      gravDecks,
      hpg,
      crewConfiguration,
      transportBays,
      quarters,
      equipment,
      escapePods,
      lifeBoats,
      errors,
      warnings,
    } satisfies Partial<IJumpShip> & UnitFieldParseMessages;
  }

  /**
   * Combine common and JumpShip-specific fields
   */
  protected combineFields(
    commonFields: ReturnType<typeof this.parseCommonFields>,
    typeSpecificFields: Partial<IJumpShip>,
  ): IJumpShip {
    return combineCommonUnitFields<IJumpShip>({
      commonFields,
      typeSpecificFields,
      idPrefix: 'jumpship',
      unitType: UnitType.JUMPSHIP,
      weightClass: getAerospaceWeightClass(commonFields.tonnage, {
        unitType: UnitType.JUMPSHIP,
      }),
    });
  }

  /**
   * Serialize JumpShip-specific fields
   */
  protected serializeTypeSpecificFields(
    unit: IJumpShip,
  ): Partial<ISerializedUnit> {
    return serializeConfigurationWithRulesLevel('JumpShip', unit.rulesLevel);
  }

  protected validateTypeSpecificRules(unit: IJumpShip): UnitValidationMessages {
    return validateJumpShip(unit);
  }

  protected calculateTypeSpecificWeight(unit: IJumpShip): number {
    return unit.tonnage;
  }

  protected calculateTypeSpecificBV(unit: IJumpShip): number {
    return calculateLargeAerospaceHandlerBV(unit);
  }
}

// ============================================================================
// Registration Helper
// ============================================================================

/**
 * Create JumpShip handler instance
 */
export function createJumpShipHandler(): JumpShipUnitHandler {
  return new JumpShipUnitHandler();
}
