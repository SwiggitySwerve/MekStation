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

/** Whether a location is made of troopers: a platoon, or one of a squad. */
export function isTrooperLocation(location: string): boolean {
  return (
    location === PLATOON_LOCATION || trooperIndexOf(location) !== undefined
  );
}

/** Where a platoon or squad has troopers left, with the points there. */
export function livingTrooperLocations(
  structure: Readonly<Record<string, number>>,
): readonly (readonly [string, number])[] {
  return Object.entries(structure).filter(
    ([location, points]) => points > 0 && isTrooperLocation(location),
  );
}

/** How many troopers a structure record of a platoon or squad has left. */
export function livingTroopers(
  structure: Readonly<Record<string, number>>,
): number {
  return (
    structure[PLATOON_LOCATION] ?? livingTrooperLocations(structure).length
  );
}

/**
 * How many may set their implants off at once: every trooper left, or a crew
 * as one (SuicideImplantsAttackAction.java:262-270).
 */
export function mostDetonating(
  unit: { readonly structure: Readonly<Record<string, number>> } | undefined,
): number {
  return Math.max(1, livingTroopers(unit?.structure ?? {}));
}

/** A platoon or trooper in words, or undefined for any other location. */
export function trooperLocationName(location: string): string | undefined {
  if (location === PLATOON_LOCATION) return 'Troopers';
  const trooper = trooperIndexOf(location);
  return trooper === undefined ? undefined : `Trooper ${trooper + 1}`;
}

/**
 * How many troopers a platoon or squad opened a battle with: full strength, or
 * in a campaign the troopers its recorded condition still has. Undefined for a
 * unit recorded without either construction.
 */
export function openingTroopers(unit: {
  readonly infantryInit?: { readonly platoonStrength: number };
  readonly battleArmorInit?: { readonly squadSize: number };
  readonly campaignCondition?: {
    readonly structure: Readonly<Record<string, number>>;
  };
}): number | undefined {
  const carried = unit.campaignCondition?.structure;
  if (unit.infantryInit)
    return carried?.[PLATOON_LOCATION] ?? unit.infantryInit.platoonStrength;
  if (!unit.battleArmorInit) return undefined;
  const { squadSize } = unit.battleArmorInit;
  if (!carried) return squadSize;
  return Array.from({ length: squadSize }, (_, index) => index).filter(
    (index) => (carried[trooperLocation(index)] ?? 1) > 0,
  ).length;
}

/** Whether a structure record is a platoon's or a squad's. */
export function isSmallUnitRecord(
  structure: Readonly<Record<string, number>>,
): boolean {
  const locations = Object.keys(structure);
  return locations.length > 0 && locations.every(isTrooperLocation);
}
