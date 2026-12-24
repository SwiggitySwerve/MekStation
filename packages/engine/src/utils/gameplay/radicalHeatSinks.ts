/** The Radical Heat Sink System: what it cools and what a failed one does. */
import type { IUnitGameState } from '@/types/gameplay';

/** 2d6 needed on the first to fifth turn in a row (TWRulesEquipment.java:139). */
const SUCCESS_TARGETS = [3, 5, 7, 10, 11] as const;
/** From the sixth turn no roll succeeds. */
const AUTOMATIC_FAILURE = 13;

export function radicalHeatSinkTarget(uses: number): number {
  return SUCCESS_TARGETS[uses - 1] ?? AUTOMATIC_FAILURE;
}

type Gear = Pick<
  IUnitGameState,
  | 'hasRadicalHeatSinks'
  | 'radicalHeatSinksOn'
  | 'radicalHeatSinksFailed'
  | 'radicalHeatSinksDamagedInMovement'
  | 'criticalSlotManifest'
  | 'destroyedLocations'
>;

export const isRadicalHeatSinkSlot = (componentName: string): boolean =>
  componentName
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .includes('radicalheatsink');

/**
 * Mounted and lost: it failed, or a critical hit or a lost location took one
 * of its slots (Mounted.java:824,881).
 */
export function radicalHeatSinksDamaged(unit: Gear): boolean {
  if (unit.radicalHeatSinksFailed) return true;
  return Object.entries(unit.criticalSlotManifest ?? {}).some(
    ([location, entries]) =>
      entries.some(
        (entry) =>
          isRadicalHeatSinkSlot(entry.componentName) &&
          (entry.destroyed ||
            unit.destroyedLocations?.some((lost) => lost === location)),
      ),
  );
}

/**
 * Extra heat sunk this turn while switched on: one point for each working heat
 * sink, single or double (HeatResolver.java:164-171,506).
 */
export function radicalHeatSinkCooling(
  unit: Gear,
  workingSinks: number,
): number {
  return unit.radicalHeatSinksOn && !radicalHeatSinksDamaged(unit)
    ? Math.max(0, workingSinks)
    : 0;
}

/**
 * Heat a damaged system adds: 1 when it was damaged as movement ended
 * (TWPhaseEndManager.java:154, HeatResolver.java:76-78), and 1 when the unit
 * fired (HeatResolver.java:136). Before movement ends, the damage it has now
 * counts for the first.
 */
export function radicalHeatSinkDamageHeat(unit: Gear, fired: boolean): number {
  if (!unit.hasRadicalHeatSinks) return 0;
  const damaged = radicalHeatSinksDamaged(unit);
  return (
    Number(unit.radicalHeatSinksDamagedInMovement ?? damaged) +
    Number(fired && damaged)
  );
}

/** The unit as movement ends, noting once a turn whether its system is damaged. */
export function afterMovementRadicalHeatSinks<T extends Gear>(unit: T): T {
  if (
    !unit.hasRadicalHeatSinks ||
    unit.radicalHeatSinksDamagedInMovement !== undefined
  )
    return unit;
  return {
    ...unit,
    radicalHeatSinksDamagedInMovement: radicalHeatSinksDamaged(unit),
  };
}
