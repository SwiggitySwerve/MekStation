/**
 * The name and price of an actuator for a unit of known weight, for example
 * `Hand Actuator (50 Tons)`. As with a rated engine (`ratedEngine.ts`) the name
 * says what the part fits: MekHQ e7adc2c6f parts/meks/MekActuator.java:130-133
 * compares the type and the unit's tons. `Hand Actuator` alone is one of
 * unknown weight, as older saves keep them.
 */

/** parts/meks/MekActuator.java:118-124: C-bills per ton of the unit. */
export const ACTUATOR_COST: Readonly<Record<string, number>> = {
  'upper arm actuator': 100,
  'lower arm actuator': 50,
  'hand actuator': 80,
  'upper leg actuator': 150,
  'lower leg actuator': 80,
  'foot actuator': 120,
};

const words = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * The part that fits this unit; undefined for a part that is no actuator, one
 * that names its weight already and a unit without a known weight.
 */
export function ratedActuatorName(
  part: string,
  tonnage: number | undefined,
): string | undefined {
  const name = words(part);
  if (!(name in ACTUATOR_COST) || !tonnage || tonnage <= 0) return undefined;
  const title = name.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
  return `${title} (${tonnage} Tons)`;
}

export interface IRatedActuator {
  /** Without its weight, for example `hand actuator`. */
  readonly name: string;
  /** Tons of the unit it is for. */
  readonly tonnage: number;
}

/** The actuator a rated part name or part id stands for. */
export function ratedActuator(part: string): IRatedActuator | undefined {
  const [, name = '', tons] =
    /^(.+ actuator) (\d+) tons$/.exec(words(part)) ?? [];
  return name in ACTUATOR_COST ? { name, tonnage: Number(tons) } : undefined;
}

export function ratedActuatorPrice(part: string): number | undefined {
  const actuator = ratedActuator(part);
  return actuator && ACTUATOR_COST[actuator.name]! * actuator.tonnage;
}
