/**
 * BLK Export Service
 *
 * Serializes unit state and native parsed unit objects back to BLK (Building
 * Block) format for round-trip validation and file export. Supports vehicles,
 * VTOLs, support vehicles, aerospace fighters, conventional fighters,
 * fixed-wing support, small craft, battle armor, infantry, and protomechs.
 *
 * @see BlkParserService for the corresponding import/parser
 */

import type { ICarriedQuirks } from '@/types/unit/CarriedQuirks';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { mountedSourceQuirks } from '@/utils/serialization/designQuirks';
import { smallUnitQuirks } from '@/utils/serialization/smallUnitQuirks';

import type {
  ExportableBlkUnit,
  IBlkExportResult,
} from './BlkExportServiceCore.types';

import { exportBattleArmorUnit } from './BlkExportBattleArmor';
import { blkQuirkBlocks } from './BlkExportCommon';
import { exportInfantryUnit } from './BlkExportInfantry';
import {
  exportVehicle,
  exportAerospace,
  exportProtoMech,
} from './BlkExportServiceCore.exporters';
import { withExportedItemNames } from './exportedItemName';

// Re-export leaf types so existing consumers (exporters.ts file and downstream
// importers) keep working unchanged.
export type { ExportableBlkUnit } from './BlkExportServiceCore.types';

/**
 * The quirks an exported unit has. An infantry, battle armor or ProtoMech editor
 * holds its own once edited and else its file's in `librarySource`; the other
 * units hold their own.
 */
function exportedQuirks(unit: ExportableBlkUnit): ICarriedQuirks {
  if (!('librarySource' in unit)) return unit as ICarriedQuirks;
  return mountedSourceQuirks(
    smallUnitQuirks(unit),
    'fieldGuns' in unit ? unit.fieldGuns : unit.equipment,
  );
}

export class BlkExportService {
  /**
   * Export unit state or native parsed unit object to BLK format string
   */
  export(edited: ExportableBlkUnit): IBlkExportResult {
    const unit = withExportedItemNames(edited);
    const result = this.exportFamily(unit);
    if (result.content === undefined) return result;
    const errors: string[] = [];
    const blocks = blkQuirkBlocks(exportedQuirks(unit), errors);
    if (errors.length > 0) return { success: false, errors };
    if (blocks.length === 0) return result;
    return {
      ...result,
      content: [result.content.trimEnd(), '', ...blocks].join('\n'),
    };
  }

  /** The file written by the unit type's own exporter. */
  private exportFamily(unit: ExportableBlkUnit): IBlkExportResult {
    const errors: string[] = [];

    try {
      const unitType = unit.unitType;

      if (
        unitType === UnitType.VEHICLE ||
        unitType === UnitType.VTOL ||
        unitType === UnitType.SUPPORT_VEHICLE
      ) {
        return exportVehicle(unit);
      }

      if (
        unitType === UnitType.AEROSPACE ||
        unitType === UnitType.CONVENTIONAL_FIGHTER ||
        unitType === UnitType.SMALL_CRAFT
      ) {
        return exportAerospace(unit);
      }

      if (unitType === UnitType.BATTLE_ARMOR) {
        return exportBattleArmorUnit(unit);
      }

      if (unitType === UnitType.INFANTRY) {
        return exportInfantryUnit(unit);
      }

      if (unitType === UnitType.PROTOMECH) {
        return exportProtoMech(unit);
      }

      errors.push(`Unsupported unit type for BLK export: ${unitType}`);
      return { success: false, errors };
    } catch (e) {
      errors.push(`Export error: ${e}`);
      return { success: false, errors };
    }
  }
}

const blkExportServiceFactory: SingletonFactory<BlkExportService> =
  createSingleton((): BlkExportService => new BlkExportService());

export function getBlkExportService(): BlkExportService {
  return blkExportServiceFactory.get();
}
