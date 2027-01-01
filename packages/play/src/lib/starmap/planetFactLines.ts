/**
 * A planet's recorded facts as the rows of a world's panel. The words for
 * temperature, water and life are owned here and are for reading only: what a
 * battle does about the heat stays with `extremeTemperature`.
 */
import type {
  IPlanetFacts,
  PlanetPublishable,
} from '@/types/starmap/StarSystem';

import { describePlanetConditions } from '@/constants/scenario/battleConditions';
import { extremeTemperature } from '@/types/gameplay/EnvironmentalConditions';
import { titleWords } from '@/utils/formatting/titleWords';

import type { PlanetConditions } from '../campaign/contracts/contractPlanet';
import type { IHpgStation } from './starMap';

export interface IPlanetFactLine {
  readonly label: string;
  readonly text: string;
  /** No published book gives this value. */
  readonly unpublished: boolean;
}

const NOT_RECORDED = 'Not Recorded';

/** A count of people in words: 5,700, 7.3 million, 8.9 billion. */
export const peopleInWords = (count: number): string =>
  new Intl.NumberFormat(
    'en-US',
    count < 1_000_000 ? {} : { notation: 'compact', compactDisplay: 'long' },
  ).format(count);

/** How many live somewhere; a count nobody recorded is not an empty one. */
export function peopleLine(count: number | undefined): string {
  if (count === undefined) return NOT_RECORDED;
  return count === 0 ? 'None' : peopleInWords(count);
}

/** The word for a temperature at the equator, in °C. */
function warmth(celsius: number): string {
  if (celsius < -5) return 'Freezing';
  if (celsius < 5) return 'Cold';
  if (celsius < 25) return 'Mild';
  return celsius <= 40 ? 'Warm' : 'Hot';
}

/**
 * What the row says where no temperature is on record: the battle's extreme,
 * when the world has one anyway (MekHQ plays such a world at -100 °C).
 */
function unrecordedWarmth(celsius: number | undefined): string {
  const heat = extremeTemperature(celsius);
  if (heat === 'normal') return NOT_RECORDED;
  return `${NOT_RECORDED}, Plays as Extreme ${heat === 'extreme_heat' ? 'Heat' : 'Cold'}`;
}

/**
 * One row for each of gravity, air, temperature, water and life. `air` is the
 * air a battle on this planet has (`contractPlanet`); a number and its unit are
 * kept on one line by a no-break space. With `station`, one more row for the
 * system's HPG station.
 */
export function planetFactLines(
  facts: IPlanetFacts,
  {
    atmosphere,
    taint,
    taintKind,
  }: Pick<PlanetConditions, 'atmosphere' | 'taint' | 'taintKind'>,
  station?: IHpgStation,
): readonly IPlanetFactLine[] {
  const { gravity, pressure, temperature, celsius, water, life } = facts;
  const unpublished = (...named: PlanetPublishable[]): boolean =>
    named.some((fact) => facts.unpublished?.includes(fact));
  // The battle screens' words, without "Air", "Atmosphere" and "Poisonous":
  // the row is already named, and no world has a second grade of toxic air.
  const words = describePlanetConditions({
    atmosphere,
    taint,
    taintKind,
  }).replace(/Poisonous | Air| Atmosphere/g, '');
  const line = (
    label: string,
    text: string | undefined,
    ...named: PlanetPublishable[]
  ): IPlanetFactLine => ({
    label,
    text: text ?? NOT_RECORDED,
    unpublished: unpublished(...named),
  });
  return [
    line(
      'Gravity',
      gravity === undefined ? undefined : `${gravity}\u00a0G`,
      'gravity',
    ),
    line(
      'Atmosphere',
      // Battles count very high pressure as high; the panel says which it is.
      // Without a planet or its air on file nobody knows; a battle assumes it.
      facts.kind === undefined || facts.airUnrecorded
        ? undefined
        : pressure === 'very_high'
          ? words.replace('High Pressure', 'Very High Pressure')
          : words || 'Breathable',
      'pressure',
      'taint',
    ),
    line(
      'Temperature',
      celsius === undefined
        ? unrecordedWarmth(temperature)
        : `${warmth(celsius)}, ${celsius}\u00a0°C at the equator`,
      'celsius',
    ),
    line('Water', water === undefined ? undefined : `${water}%`, 'water'),
    line('Highest Life', life && titleWords(life), 'life'),
    ...(station
      ? [
          {
            label: 'HPG Station',
            text:
              station.hpgClass === 'none'
                ? 'None'
                : `Class ${station.hpgClass}`,
            unpublished: !station.published,
          },
        ]
      : []),
  ];
}
