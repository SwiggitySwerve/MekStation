/** What the figures of a battle's opening and of its map say to the player. */
import type { IBattlefield, MapSide } from '@/types/battlefield/Battlefield';

import { plural } from '@/utils/formatting/plural';
import {
  type IOpeningFigures,
  isHeightWarned,
  OPENING_HEIGHT_LIMIT,
} from '@/utils/gameplay/battlefield/opening';

/**
 * How a warned figure reads: its scale, unit and digits, and the sentence for
 * the side it leaves worse off. `south` is the player.
 */
export interface IWording {
  readonly scale: number;
  readonly unit: string;
  readonly digits: number;
  readonly says: (value: string, side: MapSide) => string;
}

/** The height gap between the units, warned about above the limit. */
const START_HEIGHT: IWording = {
  scale: 1,
  unit: ' levels',
  digits: 1,
  says: (value, side) =>
    `${side === 'south' ? 'Your' : "The enemy's"} units start ${value} lower on average.`,
};

/**
 * A warned figure and its limit, both rounded alike, with as many more digits
 * as it takes for two different values to read differently.
 */
export function warningText(
  { scale, unit, digits, says }: IWording,
  value: number,
  limit: number,
  side: MapSide,
): string {
  const read = (of: number, places: number) => (of * scale).toFixed(places);
  let places = digits;
  while (
    places < 6 &&
    value !== limit &&
    read(value, places) === read(limit, places)
  )
    places++;
  return `${says(`${read(value, places)}${unit}`, side)} Limit ${read(limit, places)}${unit}.`;
}

/** The warning for units that start lower than the enemy's, if it is due. */
export function heightWarningOf(
  battlefield: Pick<IBattlefield, 'recipe'> | undefined,
  opening?: IOpeningFigures,
): readonly string[] {
  if (!isHeightWarned(opening, battlefield)) return [];
  const { heightGap, lower } = opening;
  return [warningText(START_HEIGHT, heightGap, OPENING_HEIGHT_LIMIT, lower)];
}

/** How much of the two sides is in sight of the other: told, not warned. */
export function sightText({ seen, pairs }: IOpeningFigures): string {
  if (seen === 0) return 'No unit sees an enemy at the start.';
  return `At the start ${seen} of ${plural(pairs, 'pair')} of units ${seen === 1 ? 'sees' : 'see'} each other.`;
}

/**
 * What a player is told of the opening before the battle is launched. The pages
 * that ask offer hexagons only, and none of these is a climb.
 */
export const openingText = (opening?: IOpeningFigures): string | undefined =>
  opening &&
  [...heightWarningOf(undefined, opening), sightText(opening)].join(' ');
