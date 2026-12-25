import { structureLocationOf } from './gmDamageRules';

/** The points an attack took at one location, armor and structure together. */
export interface IGmHit {
  readonly location: string;
  readonly damage: number;
}

/**
 * What an attack did, as rolled or as ruled, in points the record sheet lost.
 * That is not always the damage rolled: an aircraft's structure loses half of
 * it, and armor or structure of a special kind more or less.
 */
export interface IGmAttackResult {
  readonly hit: boolean;
  /** The first location hit. */
  readonly location?: string;
  /** All the points it took. */
  readonly damage?: number;
  /** Each location's share, when it hit more than one. */
  readonly groups?: readonly IGmHit[];
}

/** The attack and who took part in it. */
export interface IAttackMade {
  readonly hit: boolean;
  readonly attackSequence: number;
  readonly attackerId: string;
  readonly targetId: string;
}

export type Points = Record<string, number>;

/** Armor and structure of the unit by location, to be worked on. */
export interface IWorkedValues {
  readonly armor: Points;
  readonly structure: Points;
}

export interface IRefused {
  readonly refusal: string;
}

/** The hits of an attack, one for each location. */
export const hitsOf = ({
  hit,
  location,
  damage,
  groups,
}: IGmAttackResult): readonly IGmHit[] =>
  !hit
    ? []
    : (groups ??
      (location !== undefined && damage ? [{ location, damage }] : []));

/** Takes the points of one hit off the values, armor first. */
export function landHit(
  { armor, structure }: IWorkedValues,
  { location, damage }: IGmHit,
): IRefused | undefined {
  const inside = structureLocationOf(location);
  const plate = armor[location] ?? 0;
  const frame = structure[inside] ?? 0;
  if (frame <= 0) return { refusal: 'Nothing is left there to hit.' };
  if (damage > plate + frame)
    return {
      refusal: `This location can lose ${plate + frame} at most. A correction does not carry damage on to the next one.`,
    };
  armor[location] = Math.max(0, plate - damage);
  structure[inside] = frame - Math.max(0, damage - plate);
  return undefined;
}

/** A hit as an event or a ruling holds it: one location, or a share for each. */
export const resultOfHits = (hits: readonly IGmHit[]): IGmAttackResult => ({
  hit: true,
  ...(hits[0] && {
    location: hits[0].location,
    // Support weapons take hundredths of a point.
    damage: Number(
      hits.reduce((sum, { damage }) => sum + damage, 0).toFixed(2),
    ),
  }),
  ...(hits.length > 1 && { groups: hits }),
});
