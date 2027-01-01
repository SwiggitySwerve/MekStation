/**
 * What grows and lies on the finished levels: trees, the ground cover of the
 * site, the floor of a dry bed and ice.
 */
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { boardOf, noiseField, spreadFrom } from './board';
import {
  type IBattlefieldDraft,
  DRY,
  grows,
  isStart,
  parts,
  pick,
  range,
  wetHexes,
} from './draft';
import { steepest } from './slopes';
import { isSea } from './water';

/** The `count`, rounded, of these hexes with the highest score. */
function take(
  hexes: readonly number[],
  score: (i: number) => number,
  count: number,
): number[] {
  return hexes
    .map((i) => ({ i, s: score(i) }))
    .toSorted((x, y) => y.s - x.s || x.i - y.i)
    .slice(0, Math.max(0, Math.round(count)))
    .map(({ i }) => i);
}

/**
 * Where no jungle is planted: on the start rows and, in ragged patches, up to 3
 * rows beside them, fewer of them the farther off. Jungle must go from the
 * start rows, and left to stand beside them it would show two ruled lanes.
 */
function nearStartRows(draft: IBattlefieldDraft): (i: number) => boolean {
  const { board, random } = draft;
  const { north, south } = board.rows;
  const ragged = noiseField(board, random, 3);
  return (i) => {
    const r = board.r[i]!;
    const off = Math.min(Math.abs(r - north), Math.abs(r - south));
    return off === 0 || (off <= 3 && ragged[i]! > (off - 2) * 0.3);
  };
}

/** Share of the hexes with trees that start as heavy woods. */
const HEAVY_SHARE = 0.38;

/**
 * Lays trees on the site's share of the dry land, first in the grove the shape
 * asked for and never on ground it laid, thins large woods with clearings, and
 * lays the ground cover and ice. Jungle is not planted on the start rows nor in
 * ragged patches beside them. A lake's islands get trees or rough. On the start rows
 * it then takes away jungle, turns heavy woods into light, removes rough, rubble
 * and swamp, and thins deep snow. On start rows of a battle's own (hidden
 * forces, a convoy) and behind them no tree is left.
 */
export function cover(draft: IBattlefieldDraft): void {
  const { board, random, site } = draft;
  const land = range(board.count).filter(
    (i) => draft.depth[i] === DRY && !draft.bed[i],
  );
  const wet = wetHexes(draft);
  const { gap } =
    wet.length > 0
      ? spreadFrom(board, wet)
      : { gap: new Int16Array(board.count).fill(20) };
  const nearWater = (i: number) => Math.max(0, 4 - gap[i]!) / 4;
  const slope = range(board.count).map((i) => steepest(draft, i));
  const top = Math.max(1, ...draft.level);

  if (grows(site)) {
    const groves = noiseField(board, random, 4);
    const score = (i: number) =>
      (draft.grove.has(i) ? 10 : 0) +
      groves[i]! +
      nearWater(i) * (1 - site.moisture) -
      (draft.bare?.(i) ?? Math.max(0, draft.level[i]! - 4) * 0.35) -
      Math.max(0, slope[i]! - 1) * 0.3;
    // Only by a sea: the jungle maps of the other landforms stay as they were.
    const bare =
      isSea(site) && site.plants === 'jungle'
        ? nearStartRows(draft)
        : () => false;
    // The start row of a tiny canyon is six hexes and the river takes some:
    // trees there too often leave wheels no room, so they grow elsewhere.
    const tiny = draft.walls && board.radius <= 5;
    // No trees on a field of rough the shape laid.
    const soil = land.filter(
      (i) =>
        draft.ground[i] === undefined &&
        !bare(i) &&
        !(tiny && isStart(board, i)),
    );
    take(soil, score, land.length * site.vegetation).forEach((i, rank, all) => {
      draft.woods[i] = rank < all.length * HEAVY_SHARE ? 2 : 1;
    });
    // A clearing in every large wood.
    for (const wood of parts(board, (i) => draft.woods[i]! > 0)) {
      if (wood.length < 14) continue;
      for (let n = 0; n < Math.floor(wood.length / 14); n++) {
        const at = pick(random, wood);
        draft.woods[at] = 0;
        draft.woods[pick(random, board.near[at]!)] = 0;
      }
    }
  }

  const hasSea = site.landform === 'coast' || site.landform === 'islands';
  // How well a hex suits a kind of ground: noise, leaning by slope and water.
  const affinity = (terrain: TerrainType): ((i: number) => number) => {
    const noise = noiseField(board, random, 4);
    switch (terrain) {
      case TerrainType.Swamp:
      case TerrainType.Mud:
        return (i) =>
          noise[i]! + nearWater(i) * 2 - slope[i]! - draft.level[i]! * 0.3;
      case TerrainType.Rough:
      case TerrainType.Rubble:
        return (i) => noise[i]! + Math.min(slope[i]!, 3) * 0.7;
      case TerrainType.Sand:
        return (i) =>
          noise[i]! +
          (hasSea ? 4 - gap[i]! * 2 - slope[i]! * 0.5 : -slope[i]! * 0.3);
      case TerrainType.Snow:
        return (i) => noise[i]! + (draft.level[i]! / top) * 1.5;
      default:
        return (i) => noise[i]! - slope[i]! * 0.3;
    }
  };
  for (const { terrain, share, level = 1 } of site.groundCover) {
    // Snow also lies under the trees, everything else between them.
    const free = land.filter(
      (i) =>
        draft.ground[i] === undefined &&
        (draft.woods[i] === 0 || terrain === TerrainType.Snow) &&
        // By the sea sand is a beach.
        (terrain !== TerrainType.Sand || !hasSea || gap[i]! <= 2),
    );
    for (const i of take(free, affinity(terrain), share * land.length)) {
      draft.ground[i] = terrain;
      draft.groundLevel[i] = level;
    }
  }
  const stones = noiseField(board, random, 3);
  for (let i = 0; i < board.count; i++)
    if (draft.bed[i])
      draft.ground[i] =
        stones[i]! > 0.35 ? TerrainType.Rough : TerrainType.Sand;

  if (site.water.startsWith('frozen_')) for (const i of wet) draft.ice[i] = 1;
  // An island stands out by what is on it.
  for (const i of draft.islands) {
    const wooded =
      !site.airless && site.plants !== 'none' && random.next() < 0.7;
    draft.woods[i] = wooded ? 1 + random.nextInt(2) : 0;
    draft.ground[i] = wooded ? undefined : TerrainType.Rough;
  }
  // Nobody chose their start hex: no jungle, heavy woods, rough, rubble, swamp
  // or deep snow there. Light woods, mud, water and ice stay.
  // Rows of a battle's own lie at the edge, with little ground behind them.
  const { north, south } = board.rows;
  const usual = boardOf(board.size).rows;
  const own = north !== usual.north || south !== usual.south;
  for (let i = 0; i < board.count; i++) {
    if (own && (board.r[i]! <= north || board.r[i]! >= south))
      draft.woods[i] = 0;
    if (!isStart(board, i)) continue;
    // Jungle keeps every vehicle out, light woods only wheels and hovercraft.
    if (site.plants === 'jungle') draft.woods[i] = 0;
    else if (draft.woods[i] === 2) draft.woods[i] = 1;
    clearGround(draft, i);
    // A dry river stays sand where its rough was taken away.
    if (draft.bed[i] && site.water === 'dry_bed')
      draft.ground[i] ??= TerrainType.Sand;
    // A 'Mech entering swamp must roll or bogs down (`terrainPsrTriggers.ts`).
    if (draft.ground[i] === TerrainType.Swamp) draft.ground[i] = undefined;
  }
}

/** Ground that wheels cannot enter. */
export const STOPS_WHEELS: ReadonlySet<TerrainType | undefined> = new Set([
  TerrainType.Rough,
  TerrainType.Rubble,
]);

/** Takes away the ground that keeps wheels out; deep snow becomes thin. */
export function clearGround(draft: IBattlefieldDraft, i: number): void {
  if (STOPS_WHEELS.has(draft.ground[i])) draft.ground[i] = undefined;
  draft.groundLevel[i] = 1;
}
