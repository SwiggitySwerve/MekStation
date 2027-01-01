/** The shape of a canyon. */
import { hexGap, noiseField, spreadFrom } from '../board';
import { type IBattlefieldDraft, clamp, parts, pick } from '../draft';
import { ACROSS_THE_FIELD, SIDE_TO_SIDE, course } from './shapeTools';

/** A step limit no board reaches, so that nothing is smoothed: a cliff. */
const CLIFF = 99;

/** Heights of the canyon before the ravines: what a ravine is cut into. */
interface IWalls {
  /** Steps from the course, and the position on it of the nearest hex. */
  readonly gap: Int16Array;
  readonly owner: Int32Array;
  /** 1 for a wall or the plateau, 0 for the floor. */
  readonly wall: Uint8Array;
  /** Height of the plateau where its noise is level, and of a ledge. */
  readonly rim: number;
  readonly ledge: number;
}

/**
 * How often a canyon is drawn anew for a bank without room for its ravines.
 * On the smallest board 3 in 1,000 first draws are.
 */
const DRAWS = 20;

/**
 * Lays out the course of the main river or dry bed, then a floor along it at
 * height 0 on the course and 1 beside it, walls up to a plateau of 4 to 7
 * levels, here and there a ledge half way up, and on each bank ravines. Draws
 * again until each bank has two.
 */
export function canyon(draft: IBattlefieldDraft): void {
  draft.walls = true;
  for (let n = 1; !draw(draft) && n < DRAWS; n++);
}

/** One canyon; whether each bank got at least two ravines. */
function draw(draft: IBattlefieldDraft): boolean {
  const { board, random, site, height, limit } = draft;
  const R = board.radius;
  const line = course(
    draft,
    pick(random, random.next() < 0.65 ? SIDE_TO_SIDE : ACROSS_THE_FIELD),
    R <= 5 ? 0.12 : 0.3,
  );
  draft.rivers.length = 0;
  draft.rivers.push(line);
  const { gap, owner } = spreadFrom(board, line);
  const width = noiseField(board, random, 4);
  const ledges = noiseField(board, random, 4);
  const plateau = noiseField(board, random, 5);
  // Lower walls on the smallest board, so that a ravine of three hexes leads out;
  // never so low that the plateau is less than three levels above the floor.
  const rim = R <= 5 ? 3 : (R <= 8 ? 3 : 4) + Math.floor(site.relief * 2);
  const ledge = Math.floor(rim / 2) + 1;
  // Half the width of the floor, narrower on the smallest board.
  const half = R <= 5 ? 0.6 : R <= 8 ? 1 : R <= 12 ? 1.6 : 2.1;
  const wall = new Uint8Array(board.count);
  for (let i = 0; i < board.count; i++) {
    const out = gap[i]! - Math.max(1, half + width[i]! * 1.4);
    height[i] =
      out <= 0
        ? gap[i] === 0
          ? 0
          : 1
        : ledges[i]! > 0.1 && out <= 2
          ? ledge
          : 1 + rim + clamp(plateau[i]!, R <= 5 ? 0 : -0.6, 1) * 1.2;
    wall[i] = out > 0 ? 1 : 0;
    limit[i] = CLIFF;
  }
  return ravines(draft, { gap, owner, wall, rim: rim + 1, ledge }) >= 2;
}

/**
 * Cuts 2 ravines into each bank on boards of radius 8 and below, 3 up to 12 and
 * 5 above, one in each stretch of the course where it can, else wherever one
 * still fits. Ravines do not touch each other, and their mouths on one bank
 * stand apart where there is room, so that the wall is not cut like a comb.
 * Returns how many the bank with the fewest got.
 */
function ravines(draft: IBattlefieldDraft, walls: IWalls): number {
  const { board, random } = draft;
  const line = draft.rivers[0]!;
  const onLine = new Set(line);
  const wanted = board.radius <= 8 ? 2 : board.radius <= 12 ? 3 : 5;
  const wander = noiseField(board, random, 3);
  // Least hexes between two mouths of one bank.
  const spacing =
    board.radius <= 5 ? 3 : board.radius <= 8 ? 5 : board.radius <= 12 ? 6 : 7;
  const banks = parts(board, (i) => !onLine.has(i))
    .toSorted((x, y) => y.length - x.length)
    .slice(0, 2);
  let fewest = banks.length < 2 ? 0 : wanted;
  for (const bank of banks) {
    /** Hexes of ravines already cut and those beside them. */
    const taken = new Set<number>();
    const used: number[] = [];
    const mouths = bank
      .filter(
        (i) => walls.wall[i] && board.near[i]!.some((n) => !walls.wall[n]),
      )
      .toSorted((x, y) => wander[x]! - wander[y]! || x - y);
    const open = new Set(bank);
    let cut = 0;
    const stretches = Array.from({ length: wanted }, (_, n) => n);
    // A second round without stretches or spacing, for those that held no
    // ravine.
    const rounds = [spacing, 0].flatMap((apart) =>
      stretches.map((stretch) => ({ apart, stretch })),
    );
    for (const { apart, stretch } of rounds) {
      if (cut === wanted) break;
      const inStretch = (i: number) =>
        Math.floor((walls.owner[i]! / line.length) * wanted) === stretch;
      for (const mouth of mouths) {
        if (
          taken.has(mouth) ||
          (cut <= stretch && !inStretch(mouth)) ||
          used.some((other) => hexGap(board, mouth, other) < apart)
        )
          continue;
        const way = climb(
          draft,
          walls,
          mouth,
          (i) => open.has(i) && !taken.has(i),
        );
        if (!way) continue;
        way.forEach((i, step) => {
          draft.height[i] = Math.min(step + 1, walls.rim + 1);
          taken.add(i);
          for (const n of board.near[i]!) taken.add(n);
        });
        // A ledge beside a ravine would join it to the next one.
        for (const i of way)
          for (const n of board.near[i]!)
            if (!way.includes(n) && draft.height[n] === walls.ledge)
              draft.height[n] = walls.rim;
        used.push(mouth);
        cut++;
        break;
      }
    }
    fewest = Math.min(fewest, cut);
  }
  return fewest;
}

/**
 * The shortest way of wall hexes from `mouth` on which a unit can climb one
 * level for each hex, from level 1 (the floor beside it is 1, or 0 where the
 * river or bed lies) until a hex of the plateau beside it is no
 * more than a level higher. Of equal ways the one that leads farther from the
 * course. Nothing when the board has no room for it.
 */
function climb(
  { board, height }: IBattlefieldDraft,
  { gap, wall, ledge }: IWalls,
  mouth: number,
  may: (i: number) => boolean,
): number[] | undefined {
  const from = new Map([[mouth, -1]]);
  const heightAt = new Map([[mouth, 1]]);
  const queue = [mouth];
  for (const at of queue) {
    const level = heightAt.get(at)!;
    const way = [at];
    for (let i = from.get(at)!; i >= 0; i = from.get(i)!) way.unshift(i);
    const arrived = board.near[at]!.some(
      (n) =>
        wall[n] &&
        may(n) &&
        !way.includes(n) &&
        height[n]! > ledge &&
        Math.round(height[n]!) <= level + 1,
    );
    if (arrived) return way;
    for (const n of board.near[at]!.toSorted((x, y) => gap[y]! - gap[x]!))
      if (wall[n] && may(n) && !from.has(n)) {
        from.set(n, at);
        heightAt.set(n, level + 1);
        queue.push(n);
      }
  }
  return undefined;
}
