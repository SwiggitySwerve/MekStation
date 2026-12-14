/**
 * Shared large-aerospace (DropShip, JumpShip, WarShip, SpaceStation) handler BV adapter.
 *
 * Projects handler-parsed capital units into the single verified `calculateLargeAerospaceBV`
 * owner and enforces completeness at the number-only `UnitTypeHandler.calculateBV` boundary
 * instead of returning defensive-only estimates, zero, or stale `unit.bv` values.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - BLKDropshipFile.java:284-292 ((R) rear-mount and (B) bay prefixes)
 * - DropShipBVCalculator.java:78-92 (side rear mounts -> Aft Left / Aft Right arcs)
 * - JumpShipBVCalculator.java:124-139 (fixed MP 1/0 and 0.75/0.7 type modifiers)
 * - WarShipBVCalculator.java:93-149 (8-arc broadside selection)
 */

import type { HeatSinkType } from '@/types/construction/HeatSinkType';
import type { IDropShip, IWarShip } from '@/types/unit/CapitalShipInterfaces';
import type { ICapitalShipBVUnit } from '@/utils/construction/aerospace/capitalShipBV';
import type { IDropShipBVUnit } from '@/utils/construction/aerospace/dropShipBV';

import { mapHeatSinkType } from '@/services/conversion/ValueMappings';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { calculateLargeAerospaceBV } from '@/utils/construction/aerospace/dropShipComplete';

import type { IJumpShip } from './JumpShipUnitHandler.types';
import type { ISpaceStation } from './SpaceStationUnitHandler.types';

export type LargeAerospaceHandlerUnit =
  | IDropShip
  | IJumpShip
  | IWarShip
  | ISpaceStation;

/**
 * Normalize a raw BLK mount string (e.g. `(R) (B) Large Laser`,
 * `IS Ammo LRM-20 Artemis-capable:24`, `MASH Equipment:SIZE:1.0`) into the
 * mount token format consumed by `resolveLargeAerospaceMountBV`.
 *
 * Preserves everything after the first `:` (lowercased) so `:size:<n>`, `:<shots>`,
 * and malformed suffixes stay subject to `parseLargeAerospaceMount` validation.
 */
export function normalizeLargeAerospaceMountId(raw: string): string {
  const trimmed = raw.trim();
  const colonIdx = trimmed.indexOf(':');
  const base = colonIdx >= 0 ? trimmed.slice(0, colonIdx) : trimmed;
  const suffix = colonIdx >= 0 ? trimmed.slice(colonIdx).toLowerCase() : '';
  const normalizedBase = base
    .toLowerCase()
    .replace(/\(clan\)/g, 'clan')
    .replace(/\(is\)/g, 'is')
    .replace(/\(inner sphere\)/g, 'is')
    .replace(/[/ ]/g, '-')
    .replace(/[()'"]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${normalizedBase}${suffix}`;
}

function resolveCapitalHeatSinkType(
  code: number | undefined,
): HeatSinkType | undefined {
  if (code === 0) return mapHeatSinkType('SINGLE');
  if (code === 1) return mapHeatSinkType('DOUBLE');
  return undefined;
}

/**
 * Compute complete BV for a handler-parsed DropShip, JumpShip, WarShip, or SpaceStation.
 * Throws with the underlying `incompleteReasons` when any required fact or mount is unresolved.
 */
export function calculateLargeAerospaceHandlerBV(
  unit: LargeAerospaceHandlerUnit,
): number {
  if (
    !Number.isFinite(unit.structuralIntegrity) ||
    unit.structuralIntegrity < 0 ||
    !Number.isFinite(unit.totalArmorPoints) ||
    unit.totalArmorPoints < 0
  ) {
    throw new Error(
      `${unit.unitType} BV is incomplete: Missing or invalid structural integrity or total armor`,
    );
  }

  const heatSinkType = resolveCapitalHeatSinkType(unit.heatSinkType);
  const equipment = (unit.equipment ?? []).map((mount) => ({
    equipmentId: normalizeLargeAerospaceMountId(mount.equipmentId),
    arc: mount.arc,
  }));

  const common = {
    structuralIntegrity: unit.structuralIntegrity,
    totalArmorPoints: unit.totalArmorPoints,
    armorType: unit.armorType,
    maxThrust: unit.movement?.maxThrust,
    ...(heatSinkType !== undefined
      ? { heatSinks: { type: heatSinkType, count: unit.heatSinks } }
      : {}),
    year: unit.metadata?.year,
    equipment,
  };

  const bvUnit: IDropShipBVUnit | ICapitalShipBVUnit =
    unit.unitType === UnitType.DROPSHIP
      ? { ...common, unitType: UnitType.DROPSHIP }
      : { ...common, unitType: unit.unitType };

  const breakdown = calculateLargeAerospaceBV(bvUnit);
  if (breakdown.calculationScope !== 'complete') {
    const reasons =
      breakdown.incompleteReasons.length > 0
        ? breakdown.incompleteReasons.join('; ')
        : 'incomplete large aerospace BV facts';
    throw new Error(`${unit.unitType} BV is incomplete: ${reasons}`);
  }
  return breakdown.final;
}
