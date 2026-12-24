/**
 * Gun emplacement BLK loading (MegaMek 48fcb2f64 BLKGunEmplacementFile.java:46-70).
 * MegaMek sets no weight, armor or movement, and its cost is 0
 * (GunEmplacement.java:266-270). The import is read-only: there is no editor,
 * serializer or Battle Value here.
 */
import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IGunEmplacement } from '@/types/unit/GunEmplacementInterfaces';
import type { ISerializedUnit } from '@/types/unit/UnitSerialization';
import type { IUnitParseResult } from '@/types/unit/UnitTypeHandler';

import { parseBlkNumber } from '@/services/conversion/BlkParserService.helpers';
import { WeightClass } from '@/types/enums/WeightClass';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { catalogEquipmentId } from '../catalogEquipmentId';
import {
  GUN_EMPLACEMENT_LOCATION,
  hasGunTurret,
  unreadGunEmplacementBlock,
} from '../gunEmplacementSourceRules';
import {
  AbstractUnitTypeHandler,
  createFailureResult,
} from './AbstractUnitTypeHandler';
import {
  combineCommonUnitFields,
  createParseMessages,
  createValidationMessages,
  type UnitFieldParseMessages,
  type UnitValidationMessages,
} from './unitHandlerShared';

export class GunEmplacementUnitHandler extends AbstractUnitTypeHandler<IGunEmplacement> {
  override readonly unitType = UnitType.GUN_EMPLACEMENT;
  override readonly displayName = 'Gun Emplacement';
  protected override readonly requiresUnitTonnage = false;

  /** A BLK document whose UnitType maps to a gun emplacement. */
  override readonly canHandle = (document: IBlkDocument): boolean =>
    document.mappedUnitType === UnitType.GUN_EMPLACEMENT;

  /** The one location. */
  override readonly getLocations = (): readonly string[] => [
    GUN_EMPLACEMENT_LOCATION,
  ];

  /** The guns as written and the turret flag. */
  protected parseTypeSpecificFields(
    document: IBlkDocument,
  ): Partial<IGunEmplacement> & UnitFieldParseMessages {
    const { errors, warnings } = createParseMessages();
    const unread = unreadGunEmplacementBlock(Object.keys(document.rawTags));
    if (unread)
      errors.push(`Unsupported gun emplacement equipment block: ${unread}`);
    const equipment = (
      document.equipmentByLocation[GUN_EMPLACEMENT_LOCATION] ??
      document.equipmentByLocation.Guns ??
      []
    ).map((name) => ({
      id: catalogEquipmentId(name),
      name,
      location: GUN_EMPLACEMENT_LOCATION,
    }));
    return {
      equipment,
      isTurret: hasGunTurret(parseBlkNumber(document.rawTags.turret)),
      errors,
      warnings,
    };
  }

  /** Common fields at weight 0, which MegaMek classes Light (EntityWeightClass.java:328-334). */
  protected combineFields(
    commonFields: ReturnType<typeof this.parseCommonFields>,
    typeSpecificFields: Partial<IGunEmplacement>,
  ): IGunEmplacement {
    return combineCommonUnitFields<IGunEmplacement>({
      commonFields,
      typeSpecificFields,
      idPrefix: 'gun-emplacement',
      unitType: UnitType.GUN_EMPLACEMENT,
      weightClass: WeightClass.LIGHT,
    });
  }

  /** Read-only: nothing writes an emplacement back. */
  protected serializeTypeSpecificFields(): Partial<ISerializedUnit> {
    return {};
  }

  /** Read-only: there is no saved editor form to restore. */
  deserialize(_serialized: ISerializedUnit): IUnitParseResult<IGunEmplacement> {
    return createFailureResult(['Gun emplacements are read-only']);
  }

  /** There are no construction rules to check. */
  protected validateTypeSpecificRules(): UnitValidationMessages {
    return createValidationMessages();
  }

  /** MegaMek never sets an emplacement's weight, so it is 0. */
  protected calculateTypeSpecificWeight(): number {
    return 0;
  }

  /**
   * MegaMek computes one (BVCalculator.java:113, GunEmplacementBVCalculator.java);
   * MekStation does not yet, so it gives none.
   */
  protected calculateTypeSpecificBV(): number {
    throw new Error('Battle Value unavailable for gun emplacements');
  }
}

/** A new handler. */
export function createGunEmplacementHandler(): GunEmplacementUnitHandler {
  return new GunEmplacementUnitHandler();
}
