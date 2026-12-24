/**
 * Location names of the two small unit families in a battle's armor and
 * structure records: a platoon is one location, a battle armor squad has one
 * per trooper.
 */

export const PLATOON_LOCATION = 'platoon';

const TROOPER_PATTERN = /^trooper_([1-9]\d*)$/;

/** The location name of the trooper at a zero-based index (`trooper_1` first). */
export function trooperLocation(index0: number): string {
  return `trooper_${index0 + 1}`;
}

/** The zero-based trooper index a location names, or undefined for any other. */
export function trooperIndexOf(location: string): number | undefined {
  const number = TROOPER_PATTERN.exec(location)?.[1];
  return number === undefined ? undefined : Number(number) - 1;
}
