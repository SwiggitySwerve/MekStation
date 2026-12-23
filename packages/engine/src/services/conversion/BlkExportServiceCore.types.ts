/**
 * Shared types for BlkExportService — leaf module to break circular dependency
 * between BlkExportServiceCore.ts and BlkExportServiceCore.exporters.ts.
 */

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
import type { AerospaceState } from '@/unit-editor/aerospaceState';
import type { BattleArmorState } from '@/unit-editor/battleArmorState';
import type { InfantryState } from '@/unit-editor/infantryState';
import type { ProtoMechState } from '@/unit-editor/protoMechState';
import type { VehicleState } from '@/unit-editor/vehicleState';

/**
 * Result of exporting to BLK format
 */
export interface IBlkExportResult {
  readonly success: boolean;
  readonly content?: string;
  readonly errors: string[];
}

/**
 * Union type for all exportable editor unit states (legacy contract preserved)
 */
export type ExportableUnitState =
  | VehicleState
  | AerospaceState
  | BattleArmorState
  | InfantryState
  | ProtoMechState;

/**
 * Union type for native BLK handler-parsed unit objects
 */
export type ExportableNativeUnit =
  | IVehicle
  | IVTOL
  | ISupportVehicle
  | IAerospace
  | IConventionalFighter
  | ISmallCraft
  | IBattleArmor
  | IInfantry
  | IProtoMech;

/**
 * Union of all supported BLK export inputs (editor states and native parsed units)
 */
export type ExportableBlkUnit = ExportableUnitState | ExportableNativeUnit;
