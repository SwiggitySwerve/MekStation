/**
 * Record Sheet Types
 *
 * Internal type definitions for record sheet service.
 */

import type { IRecordSheetMechCrew } from '@/types/printing';

/** A design's quirk ids; weapon quirks are keyed `LOCATION:SLOT:WEAPON` or name. */
export interface IRecordSheetQuirkSource {
  readonly quirks?: readonly string[];
  readonly weaponQuirks?: Readonly<Record<string, readonly string[]>>;
}

export interface IBaseRecordSheetUnitConfig extends IRecordSheetQuirkSource {
  id: string;
  name: string;
  chassis: string;
  model: string;
  tonnage: number;
  techBase: string;
  rulesLevel: string;
  era: string;
  engineDescription?: string;
  battleValue?: number;
  cost?: number;
}

export interface IUnitConfig extends IBaseRecordSheetUnitConfig {
  crew?: IRecordSheetMechCrew;
  role?: string;
  configuration: string;
  /** Decides who sits in it; a missing one seats a single pilot. */
  cockpitType?: string;
  engine: {
    type: string;
    rating: number;
  };
  gyro: {
    type: string;
  };
  structure: {
    type: string;
    /** FrankenMek only: the tonnage each location was built for. */
    locationTonnage?: Readonly<Record<string, number>>;
  };
  armor: {
    type: string;
    allocation: {
      head: number;
      centerTorso: number;
      centerTorsoRear: number;
      leftTorso: number;
      leftTorsoRear: number;
      rightTorso: number;
      rightTorsoRear: number;
      leftArm: number;
      rightArm: number;
      leftLeg: number;
      rightLeg: number;
      // Quad-specific locations (optional)
      frontLeftLeg?: number;
      frontRightLeg?: number;
      rearLeftLeg?: number;
      rearRightLeg?: number;
      // Tripod-specific location (optional)
      centerLeg?: number;
    };
  };
  heatSinks: {
    type: string;
    count: number;
  };
  movement: {
    walkMP: number;
    runMP: number;
    jumpMP: number;
    /** The jets alone, where a partial wing makes `jumpMP` more than them. */
    jumpJets?: number;
  };
  equipment: Array<{
    /** Mount instance id; the printed row keeps it. */
    id: string;
    /** Catalog identity of the mount, which owns the printed weapon figures. */
    equipmentId?: string;
    name: string;
    location: string;
    heat?: number;
    damage?: number | string;
    ranges?: {
      minimum: number;
      short: number;
      medium: number;
      long: number;
    };
    isWeapon?: boolean;
    isAmmo?: boolean;
    ammoCount?: number;
    slots?: number[];
  }>;
  criticalSlots?: Record<
    string,
    Array<{ content: string; isSystem?: boolean; equipmentId?: string } | null>
  >;
  enhancements?: string[];
}
