/**
 * The names of what replaces a platoon's or squad's losses. A lost suit is only
 * replaced by one of the same design (MekHQ e7adc2c6f
 * parts/missing/MissingBattleArmorSuit.java `isAcceptableReplacement`), so its
 * part carries the design's name.
 */

/** One unnamed soldier for a platoon. */
export const REPLACEMENT_TROOPER = 'replacement-trooper';

/** One point of battle armor, which is not a 'Mech's armor. */
export const SUIT_ARMOR = 'battle-armor-pt';

const SUIT = 'Battle Suit';

/** Whether a part name or id is a suit or its armor. */
export const isSuit = (part: string): boolean =>
  /^battle[ -]suit\b/i.test(part);
export const isSuitArmor = (part: string): boolean =>
  /^battle[ -]armor(?:[ -]pt)?$/i.test(part);

/**
 * The suit of a battle armor design: "Battle Suit, Elemental Battle Armor
 * (Flamer)". Squads of four, five and six wear the same suit.
 */
export function suitPartName(design: object): string {
  const { chassis, model, variant } = design as Readonly<
    Record<string, unknown>
  >;
  const name = [chassis, model ?? variant]
    .filter((text): text is string => typeof text === 'string')
    .join(' ')
    .replace(/\s*\(Sqd\d+\)/i, '')
    .trim();
  return name ? `${SUIT}, ${name}` : SUIT;
}
