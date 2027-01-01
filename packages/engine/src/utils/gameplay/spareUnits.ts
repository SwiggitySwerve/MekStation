/**
 * The spare units of a sandbox battle: copies of a unit that open as
 * reinforcements which never come by themselves. Imports nothing, so screens
 * may use it without the engine.
 */

/** The turn the opening names for a spare. No battle reaches it. */
export const SPARE_ARRIVAL = 100000;

/** How many spares a place of a force has. */
export const SPARES_EACH = 3;

/** Whether something that arrives on `turn` is a spare. */
export function isSpare(held: { readonly turn?: number }): boolean {
  return held.turn === SPARE_ARRIVAL;
}

/** The id of the `number`th spare of the place `slot`, counted from 1. */
export const spareId = (slot: string, number: number): string =>
  `${slot}-spare-${number}`;

/** The id of the first unit in the place a unit belongs to: what stands before `-spare-`. */
export const slotOfUnit = (unitId: string): string =>
  unitId.split('-spare-')[0]!;
