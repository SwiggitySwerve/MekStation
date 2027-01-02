import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import type { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
/** The miniature reads a design snapshot. It never changes the unit or its rules.
 */
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import type { IUnitDefinitionReference } from '@/types/unit/UnitDefinition';

import type { IMiniatureCredit } from '../../miniatureAssets/pack';

/** Model detail level. Artist previews vary image sampling, never mesh geometry. */
export type VoxelDetail = 1 | 2 | 4;
export interface IMiniatureMount {
  readonly instanceId: string;
  /** A visual tie-breaker among compatible points, after disclosure. */
  readonly preferredPoint?: string;
  readonly equipmentId: string;
  readonly name: string;
  readonly location?: MechLocation;
  readonly category?: EquipmentCategory;
  readonly isRearMounted?: boolean;
  readonly slots?: readonly number[];
  readonly splitSlots?: IMountedEquipmentInstance['splitSlots'];
  readonly spreadSlots?: IMountedEquipmentInstance['spreadSlots'];
  readonly weight?: number;
  readonly criticalSlots?: number;
}

export type MiniatureFamily =
  | 'ppc'
  | 'laser'
  | 'pulse'
  | 'flamer'
  | 'gauss'
  | 'autocannon'
  | 'rotary'
  | 'machine-gun'
  | 'artillery'
  | 'missile'
  | 'streak'
  | 'rocket'
  | 'melee'
  | 'shield'
  | 'sensor'
  | 'electronics'
  | 'jump'
  | 'heat-sink'
  | 'ammo'
  | 'structure'
  | 'utility';

export interface IMountStyle {
  readonly family: MiniatureFamily;
  readonly size: 1 | 2 | 3;
  /** Present for numbered models when the catalog carries a size designation. */
  readonly rating?: number;
  /** Plain visual subtype, e.g. "er", "heavy", "light" or "ultra". */
  readonly variant?: string;
  /** Normally inside the body. The inspection view can expose it. */
  readonly internal: boolean;
}

export interface IMiniatureLoadout {
  readonly equipment: readonly IMiniatureMount[];
  readonly detail: VoxelDetail;
  readonly showInternals?: boolean;
  readonly selectedInstanceId?: string;
}

export interface IEditedMiniatureProps {
  chassis: string;
  tonnage: number;
  configuration: MechConfiguration;
  /** Original artwork only. The current loadout supplies every weapon. */
  sourceDefinition?: IUnitDefinitionReference;
  loadout: IMiniatureLoadout;
  angle: number;
  /** Told who made the model on show, or nothing while none is shown. */
  onCredit?: (credit: IMiniatureCredit | undefined) => void;
  /** Outside the drag surface, so inspection never covers the model. */
  inspectionTarget?: HTMLElement | null;
  /** The editor owns the angle and places the zoom action beside its header controls. */
  enlargement?: {
    readonly target: HTMLElement | null;
    readonly title: string;
    readonly rotate: (angle: number) => void;
    readonly step: number;
  };
}
