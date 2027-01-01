/** The ravines and side canyons that lead out of a canyon, on every board. */
import { hexGap, noiseField } from '../board';
import { type IBattlefieldDraft, parts, range } from '../draft';

/** A canyon before its ravines: what a ravine is cut into. */
export interface ICanyon {
  /** The hexes of the course, or of each where several canyons run side by side. */
  readonly courses: readonly (readonly number[])[];
  /** How far along its course the hex of it nearest to this one lies, 0 to 1. */
  readonly along: (i: number) => number;
  /** 1 for a wall or the plateau, 0 for the floor. */
  readonly wall: Uint8Array;
}

/** A hex of a ravine and the level of its floor. */
export type RavineHex = readonly [hex: number, level: number];

export interface IRavinePlan {
  /** How many each bank is to have. */
  readonly wanted: number;
  /** Least hexes between two mouths of one bank, where there is room. */
  readonly spacing: number;
  /** Whether a ravine may open here, on a wall hex beside the floor. */
  readonly mayOpen?: (i: number) => boolean;
  /**
   * The ravine from a mouth over hexes that it `may` take, or nothing where
   * there is no room. `wander` is a noise that differs for each canyon.
   */
  readonly lay: (
    mouth: number,
    may: (i: number) => boolean,
    wander: Float64Array,
  ) => readonly RavineHex[] | undefined;
}

/**
 * Cuts the ravines of a plan into each bank, one in each stretch of the course
 * where it can, else wherever one still fits. Ravines do not touch each other,
 * and their mouths on one bank stand apart where there is room, so that the wall
 * is not cut like a comb. Returns how many the bank with the fewest got.
 */
export function cutRavines(
  draft: IBattlefieldDraft,
  { courses, along, wall }: ICanyon,
  { wanted, spacing, mayOpen = () => true, lay }: IRavinePlan,
): number {
  const { board, random } = draft;
  const onCourse = new Set(courses.flat());
  const wander = noiseField(board, random, 3);
  const banks = parts(board, (i) => !onCourse.has(i))
    .toSorted((x, y) => y.length - x.length)
    .slice(0, courses.length + 1);
  let fewest = banks.length <= courses.length ? 0 : wanted;
  for (const bank of banks) {
    /** Hexes of ravines already cut and those beside them. */
    const taken = new Set<number>();
    const used: number[] = [];
    const mouths = bank
      .filter(
        (i) => wall[i] && mayOpen(i) && board.near[i]!.some((n) => !wall[n]),
      )
      .toSorted((x, y) => wander[x]! - wander[y]! || x - y);
    const open = new Set(bank);
    let cut = 0;
    // A second round without stretches or spacing, for those that held no
    // ravine.
    const rounds = [spacing, 0].flatMap((apart) =>
      range(wanted).map((stretch) => ({ apart, stretch })),
    );
    for (const { apart, stretch } of rounds) {
      if (cut === wanted) break;
      const inStretch = (i: number) =>
        Math.floor(along(i) * wanted) === stretch;
      for (const mouth of mouths) {
        if (
          taken.has(mouth) ||
          (cut <= stretch && !inStretch(mouth)) ||
          used.some((other) => hexGap(board, mouth, other) < apart)
        )
          continue;
        const ravine = lay(mouth, (i) => open.has(i) && !taken.has(i), wander);
        if (!ravine) continue;
        for (const [i, level] of ravine) {
          draft.height[i] = level;
          taken.add(i);
          for (const n of board.near[i]!) taken.add(n);
        }
        used.push(mouth);
        cut++;
        break;
      }
    }
    fewest = Math.min(fewest, cut);
  }
  return fewest;
}
