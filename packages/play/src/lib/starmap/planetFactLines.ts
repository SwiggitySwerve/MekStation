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

import type { PlanetConditions } from '../campaign/contracts/contractPlanet';

export interface IPlanetFactLine {
  readonly label: string;
  readonly text: string;
  /** No published book gives this value. */
  readonly unpublished: boolean;
}

const NOT_RECORDED = 'Not Recorded';

/** The word for a temperature at the equator, in °C. */
function warmth(celsius: number): string {
  if (celsius < -5) return 'Freezing';
  if (celsius < 5) return 'Cold';
  if (celsius < 25) return 'Mild';
  return celsius <= 40 ? 'Warm' : 'Hot';
}

/**
 * One row for each of gravity, air, temperature, water and life. `air` is the
 * air a battle on this planet has (`contractPlanet`); a number and its unit are
 * kept on one line by a no-break space.
 */
export function planetFactLines(
  facts: IPlanetFacts,
  {
    atmosphere,
    taint,
    taintKind,
  }: Pick<PlanetConditions, 'atmosphere' | 'taint' | 'taintKind'>,
): readonly IPlanetFactLine[] {
  const { gravity, pressure, celsius, water, life } = facts;
  const unpublished = (...named: PlanetPublishable[]): boolean =>
    named.some((fact) => facts.unpublished?.includes(fact));
  const words = describePlanetConditions({ atmosphere, taint, taintKind });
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
      'Air',
      // Battles count very high pressure as high; the panel says which it is.
      // Without a planet on file nobody knows; the battle's air is a guess.
      facts.kind === undefined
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
        ? undefined
        : `${warmth(celsius)}, ${celsius}\u00a0°C at the equator`,
      'celsius',
    ),
    line('Water', water === undefined ? undefined : `${water}% water`, 'water'),
    line(
      'Life',
      life === undefined
        ? undefined
        : life === 'none'
          ? 'No life'
          : `Up to ${life}`,
      'life',
    ),
  ];
}
