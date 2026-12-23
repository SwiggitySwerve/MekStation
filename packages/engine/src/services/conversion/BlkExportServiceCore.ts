/**
 * BLK Export Service
 *
 * Serializes unit state and native parsed unit objects back to BLK (Building
 * Block) format for round-trip validation and file export. Supports vehicles,
 * VTOLs, support vehicles, aerospace fighters, conventional fighters,
 * fixed-wing support, small craft, battle armor, infantry, and protomechs.
 *
 * @spec openspec/changes/add-unit-export-integration/tasks.md
 * @see BlkParserService for the corresponding import/parser
 */

import type { AerospaceState } from '@/stores/aerospaceState';
import type { BattleArmorState } from '@/stores/battleArmorState';
import type { InfantryState } from '@/stores/infantryState';
import type { ProtoMechState } from '@/stores/protoMechState';
import type { VehicleState } from '@/stores/vehicleState';
import type {
  IAerospace,
  IConventionalFighter,
  ISmallCraft,
} from '@/types/unit/AerospaceInterfaces';
import type {
  IBattleArmor,
  IInfantry,
  IProtoMech,
} from '@/types/unit/PersonnelInterfaces';
import type {
  ISupportVehicle,
  IVehicle,
  IVTOL,
} from '@/types/unit/VehicleInterfaces';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type {
  ExportableBlkUnit,
  IBlkExportResult,
} from './BlkExportServiceCore.types';

import {
  exportVehicle,
  exportAerospace,
  exportBattleArmor,
  exportInfantry,
  exportProtoMech,
} from './BlkExportServiceCore.exporters';

// Re-export leaf types so existing consumers (BlkExportService.ts shim,
// exporters.ts file, and downstream importers) keep working unchanged.
export type {
  ExportableBlkUnit,
  ExportableNativeUnit,
  ExportableUnitState,
  IBlkExportResult,
} from './BlkExportServiceCore.types';

/**
 * BLK Export Service
 */
export class BlkExportService {
  /**
   * Export unit state or native parsed unit object to BLK format string
   */
  export(unit: ExportableBlkUnit): IBlkExportResult {
    const errors: string[] = [];

    try {
      const unitType = unit.unitType;

      if (
        unitType === UnitType.VEHICLE ||
        unitType === UnitType.VTOL ||
        unitType === UnitType.SUPPORT_VEHICLE
      ) {
        return exportVehicle(
          unit as VehicleState | IVehicle | IVTOL | ISupportVehicle,
        );
      }

      if (
        unitType === UnitType.AEROSPACE ||
        unitType === UnitType.CONVENTIONAL_FIGHTER ||
        unitType === UnitType.SMALL_CRAFT
      ) {
        return exportAerospace(
          unit as
            | AerospaceState
            | IAerospace
            | IConventionalFighter
            | ISmallCraft,
        );
      }

      if (unitType === UnitType.BATTLE_ARMOR) {
        return exportBattleArmor(unit as BattleArmorState | IBattleArmor);
      }

      if (unitType === UnitType.INFANTRY) {
        return exportInfantry(unit as InfantryState | IInfantry);
      }

      if (unitType === UnitType.PROTOMECH) {
        return exportProtoMech(unit as ProtoMechState | IProtoMech);
      }

      // Unsupported type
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

export function resetBlkExportService(): void {
  blkExportServiceFactory.reset();
}
