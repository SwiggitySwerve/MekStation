import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import type { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import type { TechBase } from '@/types/enums/TechBase';
import type { IEquipmentItem } from '@/types/equipment';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { UnitState } from '@/unit-editor/unitState';

import type { parseCriticalSlotToken } from './equipmentResolution';
import type { ISourceCriticalWeapon } from './sourceWeaponMounts';

export type UnitCriticalSlots = Readonly<
  Record<string, ReadonlyArray<string | null>>
>;

export type CriticalSlotSystemContext = Pick<
  UnitState,
  'engineType' | 'engineRating' | 'gyroType' | 'armActuators' | 'cockpitType'
> &
  Partial<
    Pick<
      UnitState,
      | 'configuration'
      | 'enhancement'
      | 'armorType'
      | 'internalStructureType'
      | 'frankenStructure'
    >
  >;

export type CriticalEntryKind =
  | 'armor-marker'
  | 'structure-marker'
  | 'mobility'
  | 'ammunition'
  | 'heat-sink'
  | 'bomb-bay'
  | 'weapon'
  | 'case'
  | 'electronics'
  | 'unclassified';

export type CriticalEntryEffect =
  | 'placement-only'
  | 'equipment-or-ability'
  | 'unknown';

export interface ICriticalSlotRecognitionInput {
  readonly criticalSlots: UnitCriticalSlots | undefined;
  /** All current mounts, including weapons recovered earlier in this load. */
  readonly equipment: readonly IMountedEquipmentInstance[];
  readonly tonnage?: number;
  readonly unitTechBase: TechBase;
  readonly unitTechBaseMode: TechBaseMode;
  readonly systems?: CriticalSlotSystemContext;
}

export interface IRecognizedCriticalEntry extends IUnrecoveredCriticalSlot {
  readonly parsedToken: ReturnType<typeof parseCriticalSlotToken>;
  readonly lookupToken: string;
  readonly equipmentId?: string;
  readonly definition?: IEquipmentItem;
  /** The second ammunition bin of a superheavy slot. */
  readonly pairedDefinition?: IEquipmentItem;
  readonly kind: CriticalEntryKind;
  readonly effect: CriticalEntryEffect;
  readonly isRearMounted: boolean;
  readonly isOmniPodMounted: boolean;
  readonly represented: boolean;
}

/**
 * A source cell the editor cannot manipulate but a save can write back
 * unchanged: its token, position and recognised kind.
 */
export interface ISourceOnlyCriticalSlot extends IUnrecoveredCriticalSlot {
  readonly kind: CriticalEntryKind;
}

export interface ICriticalSlotRecognitionResult {
  readonly cells: readonly IRecognizedCriticalEntry[];
  readonly missing: readonly IRecognizedCriticalEntry[];
}

/** One recovery dispatch receives unit facts and its complete location facts.
 * Sizing remains with equipment owners, never with the dispatch switch.
 */
export interface ICriticalSlotRecoveryInput extends ICriticalSlotRecognitionInput {
  readonly entry: IRecognizedCriticalEntry;
  readonly location: MechLocation;
  readonly locationEntries: readonly IRecognizedCriticalEntry[];
  /** Every recognised cell of the unit, coverage refreshed with `locationEntries`.
   * Required: unit-wide rules (one targeting computer per unit) must never fall
   * back to per-location counting. */
  readonly unitEntries: readonly IRecognizedCriticalEntry[];
  /** Legacy summary-dependent ammo/sink/bay admission; not a global gate. */
  readonly physicalOnly?: boolean;
  /** Existing reservations, including invalid serialized allocations. */
  readonly reservedSlots?: ReadonlyMap<MechLocation, ReadonlySet<number>>;
  /** Grouping evidence from the existing sourceCriticalWeapons owner. */
  readonly sourceWeapon?: ISourceCriticalWeapon;
}
