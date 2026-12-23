/** Heat quirks of a unit; a weapon's own cooling quirks are weaponQuirks. */

import { UNIT_QUIRK_IDS, hasQuirk } from './catalog';

type QuirkedUnit = { readonly unitQuirks?: readonly string[] };

/** Heat a combat computer takes off a turn (HeatResolver.java:479, 48fcb2f64). */
const COMBAT_COMPUTER_COOLING = 4;

/** How much of the heat a unit makes this turn its combat computer removes. */
export function combatComputerCooling(
  { unitQuirks = [] }: QuirkedUnit,
  heatMade: number,
): number {
  return hasQuirk(unitQuirks, UNIT_QUIRK_IDS.COMBAT_COMPUTER)
    ? Math.min(Math.max(0, heatMade), COMBAT_COMPUTER_COOLING)
    : 0;
}

/**
 * The heat a pilot with damaged life support suffers at
 * (HeatResolver.java:867-873, 48fcb2f64).
 */
export function lifeSupportHeat(
  { unitQuirks = [] }: QuirkedUnit,
  heat: number,
): number {
  return (
    heat -
    (hasQuirk(unitQuirks, UNIT_QUIRK_IDS.IMPROVED_LIFE_SUPPORT) ? 5 : 0) +
    (hasQuirk(unitQuirks, UNIT_QUIRK_IDS.POOR_LIFE_SUPPORT) ? 5 : 0)
  );
}
