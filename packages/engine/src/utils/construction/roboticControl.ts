import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { entryAt } from '@/utils/indexed';
import { ceilComponentTons } from '@/utils/physical/weightUtils';

import { roundSupportComponentWeight } from './vehicle/supportRounding';

export const STANDARD_SRCS_ID = 'smartroboticcontrolsystem';
export const IMPROVED_SRCS_ID = 'improvedsmartroboticcontrolsystem';
export const SHIELDED_AERO_SRCS_ID = 'shieldedaerosrcs';
export const IMPROVED_SHIELDED_AERO_SRCS_ID = 'improvedshieldedaerosrcs';
export const ELITE_SHIELDED_AERO_SRCS_ID = 'eliteshieldedaerosrcs';

interface RoboticControlSpec {
  readonly shieldedAero: boolean;
  readonly tier: 'standard' | 'improved' | 'elite';
}

const ROBOTIC_CONTROL_SPECS: Readonly<Record<string, RoboticControlSpec>> = {
  [STANDARD_SRCS_ID]: { shieldedAero: false, tier: 'standard' },
  [IMPROVED_SRCS_ID]: { shieldedAero: false, tier: 'improved' },
  [SHIELDED_AERO_SRCS_ID]: { shieldedAero: true, tier: 'standard' },
  [IMPROVED_SHIELDED_AERO_SRCS_ID]: { shieldedAero: true, tier: 'improved' },
  [ELITE_SHIELDED_AERO_SRCS_ID]: { shieldedAero: true, tier: 'elite' },
};

/**
 * MegaMek 48fcb2f64 MiscType.java:745-768 entity-hierarchy buckets:
 * - `'standard'`: fighters, small craft, ground vehicles (`0.05` base)
 * - `'dropShip'`: `ETYPE_DROPSHIP` (`0.07` base, `NEXT_HALF_TON`)
 * - `'spaceStation'`: `ETYPE_SPACE_STATION` + `ETYPE_JUMPSHIP` (`0.07` of non-drive, `NEXT_TON`)
 * - `'jumpShip'`: `ETYPE_JUMPSHIP` incl. WarShips (`0.10` of non-drive, `NEXT_TON`)
 */
export type RoboticControlEntityKind =
  | 'standard'
  | 'dropShip'
  | 'spaceStation'
  | 'jumpShip';

export interface RoboticControlWeightContext {
  readonly tonnage: number;
  readonly entityKind?: RoboticControlEntityKind;
  /** Required for `'jumpShip'` and `'spaceStation'` when `tonnage >= 10`. */
  readonly jumpDriveWeight?: number;
}

export function isRoboticControlId(equipmentId: string): boolean {
  return Object.hasOwn(ROBOTIC_CONTROL_SPECS, equipmentId);
}

/**
 * Single owner for all `F_SRCS` and `F_SASRCS` tonnage rules.
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, MiscType.java:745-768.
 */
export function resolveRoboticControlWeight(
  equipmentId: string,
  context: RoboticControlWeightContext,
): number | undefined {
  if (!Object.hasOwn(ROBOTIC_CONTROL_SPECS, equipmentId)) return undefined;
  const spec = entryAt(ROBOTIC_CONTROL_SPECS, equipmentId);
  const { tonnage, entityKind = 'standard', jumpDriveWeight } = context;
  if (!Number.isFinite(tonnage) || tonnage < 0) return undefined;

  if (tonnage < 10) {
    return spec.tier === 'improved' ? 1 : 0;
  }

  let pct = 0.05;
  if (entityKind === 'dropShip' || entityKind === 'spaceStation') {
    pct = 0.07;
  } else if (entityKind === 'jumpShip') {
    pct = 0.1;
  }

  if (spec.tier === 'improved') {
    pct += spec.shieldedAero ? 0.01 : 0.02;
  } else if (spec.tier === 'elite') {
    pct += 0.03;
  }

  if (entityKind === 'jumpShip' || entityKind === 'spaceStation') {
    if (
      jumpDriveWeight === undefined ||
      !Number.isFinite(jumpDriveWeight) ||
      jumpDriveWeight < 0
    ) {
      return undefined;
    }
    const nonDrive = tonnage - jumpDriveWeight;
    return ceilComponentTons(nonDrive * pct, 'ton');
  }

  return roundSupportComponentWeight(tonnage * pct, tonnage, false);
}

/** MegaMek 48fcb2f64 MiscType.java:745-767,5161-5170. Standard non-aerospace
 * SRCS uses 5% of chassis mass. All sub-10 t units are exempt, including
 * small support vehicles that would otherwise round to the kilogram. */
export function standardRoboticControlWeight(tonnage: number): number {
  return (
    resolveRoboticControlWeight(STANDARD_SRCS_ID, {
      tonnage,
      entityKind: 'standard',
    }) ?? 0
  );
}

export function sizeRoboticControl(
  item: IMountedEquipmentInstance,
  tonnage: number | undefined,
): IMountedEquipmentInstance {
  if (item.equipmentId !== STANDARD_SRCS_ID || tonnage === undefined)
    return item;
  return { ...item, weight: standardRoboticControlWeight(tonnage) };
}
