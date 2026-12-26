/**
 * Custom-unit list card projection.
 *
 * Projects Battle Value and movement summaries for saved custom units using
 * the single verified BV path (`packages/engine/src/utils/construction/bvAdapter.ts:calculateUnitBV`,
 * with `computeSerializedMechBV` enforcing serialized BattleMech completeness).
 *
 * `UnitEntry` / `ICustomUnitIndexEntry` (from `GET /api/units/custom`) is an
 * intentionally lightweight index without design payload or cached BV. When a
 * unit's full saved design is absent, fails to load, or lacks required
 * construction facts, this projection returns explicit unavailable/null states
 * rather than fabricating placeholder zeros (`BV 0` or `0/0/0`).
 *
 * Pinned upstream reference (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `battlevalue/BVCalculator.java:103-120,131-168,232-242`
 *
 * @module pages-modules/units/list.projection
 */

import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { computeSerializedMechBV } from '@/services/units/UnitFactoryService.bv';
import { isMechUnit } from '@/types/unit/BaseUnitInterfaces';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { calculateRunMP } from '@/utils/construction/movementCalculations';

type CustomUnitListBV =
  | { readonly status: 'available'; readonly value: number }
  | { readonly status: 'unavailable' };

export interface CustomUnitListCardProjection {
  readonly battleValue: CustomUnitListBV;
  readonly movementLabel: string | null;
}

type Dict = Record<string, unknown>;

function asDict(value: unknown): Dict | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Dict)
    : undefined;
}

function asNonNegativeFinite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

function isSerializedMechDesign(design: Dict): boolean {
  const { unitType } = design;
  return (
    typeof unitType === 'string' &&
    (isMechUnit({ unitType }) || unitType === 'Biped' || unitType === 'Quad')
  );
}

/**
 * Project verified base BV for a custom unit list row.
 * Never fabricates `0` on missing or incomplete designs.
 */
function projectCustomUnitListBV(design: unknown): CustomUnitListBV {
  const record = asDict(design);
  if (!record) {
    return { status: 'unavailable' };
  }

  try {
    const bv = isSerializedMechDesign(record)
      ? computeSerializedMechBV(record as unknown as ISerializedUnit)
      : calculateUnitBV(record);
    return Number.isFinite(bv) && bv > 0
      ? { status: 'available', value: bv }
      : { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

/**
 * Project a concise movement summary when the full design provides finite MP
 * facts; returns `null` when movement data is absent rather than `0/0/0`.
 */
function projectCustomUnitListMovement(design: unknown): string | null {
  const record = asDict(design);
  if (!record) return null;

  const movement = asDict(record.movement);
  if (movement) {
    const walk =
      asNonNegativeFinite(movement.walk) ??
      asNonNegativeFinite(movement.walkMP);
    if (walk !== undefined) {
      const armorType = asDict(record.armor)?.type;
      const run =
        asNonNegativeFinite(movement.runMP) ??
        calculateRunMP(
          walk,
          typeof armorType === 'string' ? armorType : undefined,
        );
      const jump =
        asNonNegativeFinite(movement.jump) ??
        asNonNegativeFinite(movement.jumpMP) ??
        0;
      return `${walk}/${run}/${jump}`;
    }

    const cruise =
      asNonNegativeFinite(movement.cruiseMP) ??
      asNonNegativeFinite(movement.cruise);
    if (cruise !== undefined) {
      const flank =
        asNonNegativeFinite(movement.flankMP) ??
        asNonNegativeFinite(movement.flank) ??
        calculateRunMP(cruise);
      const jump =
        asNonNegativeFinite(movement.jumpMP) ??
        asNonNegativeFinite(movement.jump);
      return jump !== undefined && jump > 0
        ? `${cruise}/${flank}/${jump}`
        : `${cruise}/${flank}`;
    }

    const safeThrust = asNonNegativeFinite(movement.safeThrust);
    if (safeThrust !== undefined) {
      const maxThrust = asNonNegativeFinite(movement.maxThrust);
      return maxThrust !== undefined
        ? `Thrust ${safeThrust}/${maxThrust}`
        : `Thrust ${safeThrust}`;
    }
  }

  const ground =
    asNonNegativeFinite(movement?.groundMP) ??
    asNonNegativeFinite(record.groundMP);
  if (ground !== undefined) {
    const jump =
      asNonNegativeFinite(movement?.jumpMP) ??
      asNonNegativeFinite(record.jumpMP);
    return jump !== undefined && jump > 0
      ? `Ground ${ground} / Jump ${jump}`
      : `Ground ${ground}`;
  }

  return null;
}

/**
 * The card of a saved design once the equipment catalog is loaded, which some
 * designs need for their Battle Value. A catalog that cannot load leaves the
 * Battle Value unavailable.
 */
export async function loadCustomUnitListCard(
  design: unknown,
): Promise<CustomUnitListCardProjection> {
  const outcome = await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
  const card = projectCustomUnitListCard(design);
  return outcome === 'ready'
    ? card
    : { ...card, battleValue: { status: 'unavailable' } };
}

export function projectCustomUnitListCard(
  design: unknown,
): CustomUnitListCardProjection {
  return {
    battleValue: projectCustomUnitListBV(design),
    movementLabel: projectCustomUnitListMovement(design),
  };
}
