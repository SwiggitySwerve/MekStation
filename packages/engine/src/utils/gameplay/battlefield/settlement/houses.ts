/** Buildings along the streets of a settlement, and what lies between them. */
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import type { StepCosts } from '../crossing';

import { type IBattlefieldBoard, hexGap } from '../board';
import { grows, pick } from '../draft';
import { mainGround } from '../lanes';
import { pocketsOf } from './pockets';
import { type ISettlementWork, Use, free, lot, near, strip } from './site';

/** How the buildings of a place are. */
export interface IHouses {
  /** Hexes that may be built on. */
  readonly lots: readonly number[];
  /** Hexes that get a building first, whatever the density. */
  readonly first: ReadonlySet<number>;
  /** The hex the place is tallest and densest around, and how far it reaches. */
  readonly middle: number;
  readonly reach: number;
  /** Share of the lots on a street in the middle that get a building. */
  readonly density: number;
  /** Floors and construction factor in the middle and at the edge. */
  readonly floors: { readonly middle: number; readonly edge: number };
  readonly strength: { readonly middle: number; readonly edge: number };
  /** Added to the floors of each, of which at least one stays. */
  readonly fewer: number;
  /** Hexes a building may cover, one of them drawn for each. */
  readonly sizes: readonly number[];
  /** What a walking 'Mech pays for each step before anything is built. */
  readonly steps: StepCosts;
}

/** Whether a building on a hex would front on a street or square. */
export const onStreet = (work: ISettlementWork, i: number): boolean =>
  near(
    work,
    i,
    (j) =>
      (work.use[j] === Use.Road || work.use[j] === Use.Paved) &&
      Math.abs(work.draft.level[j]! - work.draft.level[i]!) <= 1,
  );

/** Puts one building on hexes that touch each other. */
export function stamp(
  work: ISettlementWork,
  cells: readonly number[],
  floors: number,
  constructionFactor: number,
): void {
  const { q, r } = work.draft.board;
  const buildingId = `building-${q[cells[0]!]}-${r[cells[0]!]}`;
  for (const i of cells) {
    work.use[i] = Use.Building;
    strip(work, i);
    work.draft.built.set(i, [
      {
        type: TerrainType.Building,
        level: floors,
        constructionFactor,
        buildingId,
      },
    ]);
  }
}

/**
 * Up to `size` hexes for a building from `at` on, all lots of one level, close
 * together and on the street where they can be.
 */
export function footprint(
  work: ISettlementWork,
  at: number,
  size: number,
  isLot: (i: number) => boolean,
): number[] {
  const { near: beside } = work.draft.board;
  const cells = [at];
  while (cells.length < size) {
    let best = -1;
    let most = 0;
    for (const j of new Set(cells.flatMap((c) => beside[c]!))) {
      if (
        cells.includes(j) ||
        !isLot(j) ||
        work.draft.level[j] !== work.draft.level[at]
      )
        continue;
      const touch =
        beside[j]!.filter((x) => cells.includes(x)).length +
        (onStreet(work, j) ? 1 : 0) +
        work.random.next() * 0.9;
      if (touch > most) {
        most = touch;
        best = j;
      }
    }
    if (best < 0) break;
    cells.push(best);
  }
  return cells;
}

/** The steps of a map where nobody goes into these hexes. */
function without(
  board: IBattlefieldBoard,
  steps: StepCosts,
  hexes: readonly number[],
): StepCosts {
  const out = steps.slice();
  for (const i of hexes)
    for (let k = 0; k < 6; k++) {
      const n = board.beside[i * 6 + k]!;
      out[i * 6 + k] = 0;
      // The step back is the neighbour's in the opposite direction.
      if (n >= 0) out[n * 6 + ((k + 3) % 6)] = 0;
    }
  return out;
}

/**
 * Builds along the streets: tall, strong and dense in the middle, less with the
 * square of the way out (MegaMek 48fcb2f64 CityBuilder.java:139-146). A
 * building that would shut in any ground a walking 'Mech can reach is left out,
 * so no yard is closed, and so is one beside a pocket of any vehicle.
 */
export function fillLots(work: ISettlementWork, houses: IHouses): void {
  const { random } = work;
  const { board } = work.draft;
  const { lots, first, middle, reach, density, floors, strength } = houses;
  let steps = houses.steps;
  let open = mainGround(board, steps).size;
  const pockets = pocketsOf(work);
  const isLot = (i: number) => known.has(i) && lot(work, i);
  const known = new Set(lots);
  const ordered = lots
    .map((i) => ({ i, at: (first.has(i) ? 0 : 1) + random.next() }))
    .toSorted((x, y) => x.at - y.at)
    .map(({ i }) => i);
  for (const i of ordered) {
    if (!isLot(i) || !onStreet(work, i)) continue;
    const far = hexGap(board, i, middle) / reach;
    if (!first.has(i) && random.next() >= density * (1 - 0.6 * far * far))
      continue;
    const cells = footprint(work, i, pick(random, houses.sizes), isLot);
    const inner = (1 - far) * (1 - far);
    const height =
      floors.edge +
      (floors.middle - floors.edge) * inner +
      (random.next() - 0.4) * 1.2;
    const factor =
      (strength.edge + (strength.middle - strength.edge) * inner) *
      (0.8 + 0.4 * random.next());
    const around = without(board, steps, cells);
    const left = mainGround(board, around).size;
    // Lots off the main ground are no part of either count.
    if (left + cells.length < open) continue;
    if (!pockets.close(cells, 'building')) continue;
    steps = around;
    open = left;
    stamp(
      work,
      cells,
      Math.max(1, Math.round(height) - houses.fewer),
      Math.round(factor),
    );
  }
}

/** The share of hexes beside streets and houses that gets a garden. */
export const gardenShare = (site: ISiteProfile): number =>
  !grows(site) ? 0 : site.style === 'open' ? 0.3 : 0.08;

/** Light woods, as in a garden, an orchard or a hedge. */
export const GARDEN = [{ type: TerrainType.LightWoods, level: 1 }];

/**
 * Clears wild trees and rough ground beside streets and buildings, and plants a
 * share of those hexes with light woods. Where either would leave a vehicle in a
 * pocket beside a building, it is left as it was.
 */
export function layGardens(
  work: ISettlementWork,
  hexes: readonly number[],
  share: number,
): void {
  const { use, draft, random } = work;
  const { woods, ground } = draft;
  const beds = hexes
    .filter((i) => free(work, i) && near(work, i, (j) => use[j] !== Use.Free))
    .map((i) => ({ i, trees: woods[i]!, cover: ground[i] }));
  for (const { i, cover } of beds) {
    woods[i] = 0;
    if (cover === TerrainType.Rough) ground[i] = undefined;
  }
  const cleared = pocketsOf(work);
  const wild = beds.filter(
    ({ i, trees, cover }) =>
      (trees > 0 || cover === TerrainType.Rough) &&
      near(work, i, (j) => use[j] === Use.Building) &&
      cleared.holds(i),
  );
  for (const { i, trees, cover } of wild) {
    woods[i] = trees;
    ground[i] = cover;
  }
  const pockets = wild.length > 0 ? pocketsOf(work) : cleared;
  for (const bed of beds) {
    const { i } = bed;
    if (!lot(work, i) || random.next() >= share || wild.includes(bed)) continue;
    if (!pockets.close([i], 'trees')) continue;
    strip(work, i);
    draft.built.set(i, GARDEN);
  }
}
