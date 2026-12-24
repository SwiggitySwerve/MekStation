/** What an MTF critical slot says after the item's name: "(R)", "(omnipod)". */
export const TRAILING_SLOT_TAG_REGEX = /\s*\((?:omnipod|armored|split)\)\s*$/i;

const REAR_SLOT_MARKER_REGEX = /\s*\(r\)\s*$/i;

/** Whether the slot holds a rear-mounted item, whatever other tags follow. */
export function isCriticalSlotRearMarked(slotText: string): boolean {
  let cleaned = slotText.trim();
  let previous = '';
  while (cleaned !== previous) {
    previous = cleaned;
    cleaned = cleaned.replace(TRAILING_SLOT_TAG_REGEX, '').trim();
  }
  return REAR_SLOT_MARKER_REGEX.test(cleaned);
}
