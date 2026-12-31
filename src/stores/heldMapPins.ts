/**
 * Map pins this page holds in memory: those of battles that are never saved,
 * and those the browser refused to store. A battle that is never saved drops
 * its pins when it is loaded again.
 */

/** The pin text of each battle and player, by storage key. */
export const heldPinTexts = new Map<string, string>();

const PIN_KEY = 'mekstation.map-pins.v1:';

/** The storage key of one player's pins in one battle. */
export const mapPinKey = (battleId: string, viewer: string): string =>
  `${PIN_KEY}${JSON.stringify([battleId, viewer])}`;

/** Forgets what is held for every player of the battle. */
export function dropHeldMapPins(battleId: string): void {
  const start = `${PIN_KEY}[${JSON.stringify(battleId)},`;
  Array.from(heldPinTexts.keys())
    .filter((key) => key.startsWith(start))
    .forEach((key) => heldPinTexts.delete(key));
}
