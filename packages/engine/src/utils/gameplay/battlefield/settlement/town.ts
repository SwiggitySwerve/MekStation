/**
 * The town: streets with houses along them between the two forces, and roads
 * out of it. Four sorts of towns, chosen by the ground: on a bridge, along one
 * through road, round a square and where two streets cross.
 */
import { hexGap } from '../board';
import { stepsOn } from '../crossing';
import { grows, hexesOf, parts, range } from '../draft';
import { mainGround } from '../lanes';
import { isRiver } from '../water';
import { chooseCentres, isBetween } from './centre';
import { type IHouses, fillLots, layGardens, onStreet } from './houses';
import {
  grade,
  isRoad,
  layTrunks,
  paveGround,
  ROAD_LEVEL_PAVED,
  roadsReach,
} from './roads';
import { type ISettlementWork, Use, around, isWater, lot, near } from './site';
import {
  type Family,
  type IMesh,
  type IPiece,
  type Streets,
  firstBlock,
  layStreets,
  meshPieces,
  streetsOf,
} from './streets';

type Sort = 'bridge' | 'through' | 'square' | 'crossing';

/** Plans drawn for each sort of town that is tried. */
const PLANS = 40;
/** Most hexes of water a street of the town crosses. */
const SPAN = 4;
/** Share of the lots on a street in the middle that get a building. */
const DENSITY = 0.8;
const SIZES = [1, 2, 2, 3] as const;

/** Fewest hexes of buildings that make a town, by the radius of the board. */
export const leastHouses = (radius: number): number =>
  radius < 8 ? 3 : radius < 12 ? 9 : 14;

interface ITownPlan {
  readonly sort: Sort;
  readonly middle: number;
  readonly streets: Streets;
  readonly square: readonly number[];
  readonly score: number;
}

/** Whether a piece belongs to the streets the sort of town is named for. */
const isMain = (sort: Sort, { family, i, j }: IPiece): boolean => {
  if (sort === 'square') return i + j >= -1 && i <= 0 && j <= 0;
  if (sort === 'bridge')
    return family === 2 ? i === 0 && j === 0 : j === 0 || j === -1;
  // The street of the first two families, and for a crossing the other one.
  if (family !== 2 && j === 0) return true;
  return sort === 'crossing' && family !== 1 && i === 0;
};

/** Whether a piece leads off one of the main streets. */
const isSide = (sort: Sort, { family, i, j }: IPiece): boolean =>
  sort === 'square' ||
  (family === 2 && (j === 0 || j === 1 || (sort === 'bridge' && j === -1))) ||
  (sort === 'crossing' && family === 1 && (i === 0 || i === 1));

/** One plan of a town around a hex, or nothing where its streets do not fit. */
function planTown(
  work: ISettlementWork,
  sort: Sort,
  centre: number,
): ITownPlan | undefined {
  const { draft, random, reach } = work;
  const { board, level } = draft;
  const small = reach < 5;
  const length = (low: number, high: number) =>
    low + random.nextInt(high - low + 1);
  /** Lengths of the sides, by family and line; the lines run both ways. */
  const lines = 2 * reach + 3;
  const drawn = [0, 1, 2].map((family) =>
    range(2 * lines + 1).map(() =>
      family === 0
        ? random.next() < 0.75
          ? 1
          : 2
        : small
          ? length(2, 3)
          : length(2, 4),
    ),
  );
  const set = (family: Family, line: number, to: number) => {
    drawn[family]![line + lines] = to;
  };
  let from = centre;
  let heading = random.nextInt(6);
  if (sort === 'bridge') {
    // From a bank straight over to the other one.
    const spans = around(work, centre, 3).flatMap((bank) =>
      isWater(work, bank)
        ? []
        : range(6).flatMap((way) => {
            let over = board.beside[bank * 6 + way]!;
            let wide = 0;
            while (over >= 0 && isWater(work, over) && wide <= SPAN) {
              over = board.beside[over * 6 + way]!;
              wide++;
            }
            const fits =
              over >= 0 && wide > 0 && wide <= SPAN && isBetween(work, over, 2);
            return fits ? [{ bank, way, wide }] : [];
          }),
    );
    if (spans.length === 0) return undefined;
    const least = Math.min(...spans.map(({ wide }) => wide));
    const short = spans.filter(({ wide }) => wide === least);
    const { bank, way, wide } = short[random.nextInt(short.length)]!;
    from = bank;
    heading = (way + 2) % 6;
    set(2, 0, wide + 1);
  }
  if (sort === 'crossing') set(0, 0, 1);
  if (sort === 'square') {
    const [a, b, c] = (
      small
        ? [[1, 2, 2]]
        : [
            [1, 2, 2],
            [1, 2, 3],
            [2, 2, 2],
            [2, 1, 2],
          ]
    )[random.nextInt(small ? 1 : 4)]!;
    set(0, -1, a!);
    set(1, 0, b!);
    set(2, 0, c!);
  }
  const mesh: IMesh = {
    from,
    heading,
    long: (family, line) => drawn[family]![line + lines] ?? 3,
  };
  const inTown = (i: number, inwards = 0) =>
    hexGap(board, i, centre) <= reach - inwards &&
    isBetween(work, i, 1 + inwards);
  const isLot = (i: number) => inTown(i) && lot(work, i);
  const all = meshPieces(work, mesh, {
    may: (i) => inTown(i, 1) && !board.onEdge[i],
    span: isRiver(draft.site) ? SPAN : 0,
  });

  const bridges: number[] = [];
  const pieces = all.filter((piece) => {
    const main = isMain(sort, piece);
    const may =
      main ||
      (sort === 'through' || sort === 'crossing'
        ? isSide(sort, piece) && random.next() < 0.85
        : random.next() < 0.85);
    if (!may || !piece.wet) return may;
    // A second bridge only well away from the first.
    const wet = piece.path.filter((i) => isWater(work, i));
    if (bridges.length > reach / 5) return false;
    if (wet.some((i) => bridges.some((o) => hexGap(board, i, o) < 5)))
      return false;
    bridges.push(wet[0]!);
    return true;
  });
  const square = sort === 'square' ? firstBlock(work, mesh) : [];
  if (
    square.some(
      (i) =>
        i < 0 ||
        !isLot(i) ||
        board.near[i]!.some((n) => Math.abs(level[n]! - level[i]!) > 1),
    )
  )
    return undefined;
  const paved = new Set(square);
  const planned = new Set(pieces.flatMap(({ path }) => path));
  const fronts = (i: number) =>
    board.near[i]!.filter(
      (n) =>
        isLot(n) &&
        !planned.has(n) &&
        !paved.has(n) &&
        Math.abs(level[n]! - level[i]!) <= 1,
    );
  const streets = streetsOf(pieces, from, (i) => fronts(i).length > 0);
  if (streets.size === 0) return undefined;
  // The square needs a street all round it, the bridge one on each bank.
  if (
    square.some((i) =>
      board.near[i]!.some((n) => !paved.has(n) && !streets.has(n)),
    )
  )
    return undefined;
  if (sort === 'bridge' && bridges.length === 0) return undefined;

  const lots = new Set(Array.from(streets.keys()).flatMap(fronts));
  let score = 0;
  for (const i of lots) score += 1 - 0.4 * (hexGap(board, i, centre) / reach);
  let climbs = 0;
  for (const [i, ways] of streets)
    for (const n of ways) if (level[n] !== level[i]) climbs++;
  score -= climbs * 0.6;
  // A town on a bridge has houses on both banks.
  if (sort === 'bridge') {
    const dry = parts(board, (i) => !isWater(work, i));
    const banks = dry.map((bank) => bank.filter((i) => lots.has(i)).length);
    score += 1.5 * (banks.toSorted((x, y) => y - x)[1] ?? 0);
  }
  score -= streets.size * 0.3;
  return { sort, middle: centre, streets, square, score };
}

/** The sorts of town to try, the one the ground asks for first. */
function sortsFor(work: ISettlementWork, centre: number): Sort[] {
  const { draft, random, use, reach } = work;
  const { level, site } = draft;
  const rest: Sort[] =
    random.next() < 0.5 ? ['square', 'crossing'] : ['crossing', 'square'];
  if (random.next() < 0.3) rest.unshift('through');
  else rest.push('through');
  const first: Sort[] = [];
  const ground = around(work, centre, reach);
  if (isRiver(site) && ground.some((i) => isWater(work, i)))
    first.push('bridge');
  // On a slope or beside a road that is there one street runs along it.
  const steps = ground.filter((i) =>
    near(work, i, (n) => level[n]! > level[i]!),
  ).length;
  if (steps > ground.length * 0.4 || ground.some((i) => use[i] !== Use.Free))
    first.push('through');
  return Array.from(new Set([...first, ...rest]));
}

/** The best plan of the first sort of town that finds enough lots. */
function choosePlan(work: ISettlementWork): ITownPlan | undefined {
  const river = isRiver(work.draft.site);
  const centres = chooseCentres(work, 8, river);
  if (centres.length === 0) return undefined;
  const enough = leastHouses(work.draft.board.radius) * 1.5;
  let kept: ITownPlan | undefined;
  for (const sort of sortsFor(work, centres[0]!)) {
    let best: ITownPlan | undefined;
    for (let n = 0; n < PLANS; n++) {
      const plan = planTown(work, sort, centres[n % centres.length]!);
      if (plan && plan.score > (best?.score ?? 0)) best = plan;
    }
    if (best && best.score >= enough) return best;
    if (best && best.score > (kept?.score ?? 0)) kept = best;
  }
  return kept;
}

/** Buildings, floors and gardens of the town along streets that are laid. */
function buildHouses(
  work: ISettlementWork,
  middle: number,
  steps: IHouses['steps'],
): void {
  const { draft, reach, use } = work;
  const { board, site } = draft;
  const zone = around(work, middle, reach).filter((i) => isBetween(work, i));
  const roads = zone.filter((i) => use[i] === Use.Road);
  const deadEnds = roads.filter(
    (i) => board.near[i]!.filter((n) => use[n] !== Use.Free).length === 1,
  );
  fillLots(work, {
    lots: zone.filter((i) => lot(work, i)),
    first: new Set(
      deadEnds.flatMap((i) => {
        const lots = board.near[i]!.filter(
          (n) => zone.includes(n) && lot(work, n) && onStreet(work, n),
        );
        return lots.slice(0, 1);
      }),
    ),
    middle,
    reach,
    density: DENSITY,
    floors: { middle: 3, edge: 1 },
    strength: { middle: 60, edge: 25 },
    fewer: site.style === 'dry' ? 1 : 0,
    sizes: SIZES,
    steps,
  });
  layGardens(work, zone, !grows(site) ? 0 : site.style === 'open' ? 0.3 : 0.08);
}

/**
 * Builds a town and says what it lacks: buildings enough, a road that wheels
 * can drive to the edge behind each side, or ground that it shut in.
 *
 * @throws RangeError for a place under a seal, which needs builders of its own.
 */
export function buildTown(work: ISettlementWork): string[] {
  const { draft, use } = work;
  const { board, site } = draft;
  if (site.style === 'sealed')
    throw new RangeError('A town cannot be built under a seal.');
  const walking = () => stepsOn(hexesOf(draft), board.radius, 'walk');
  const before = mainGround(board, walking());
  const plan = choosePlan(work);
  if (!plan) return ['No streets fit on this ground.'];
  paveGround(work, plan.square);
  layStreets(work, plan.streets, ROAD_LEVEL_PAVED);
  work.centre = hexNearest(work, plan);
  layTrunks(work, {
    road: ROAD_LEVEL_PAVED,
    exits: board.radius < 8 ? 2 : 4,
    clearForks: true,
    apart: board.radius * 0.7,
  });
  linkTouching(work);
  grade(work);
  const steps = walking();
  const main = mainGround(board, steps);
  buildHouses(work, plan.middle, steps);

  const faults: string[] = [];
  const houses = use.filter((u) => u === Use.Building).length;
  const least = leastHouses(board.radius);
  if (houses < least)
    faults.push(`The town has ${houses} of ${least} hexes of buildings.`);
  if (!roadsReach(work, [board.radius, -board.radius]))
    faults.push('The town has no road to the edge behind each side.');
  if (
    work.links.some(([x, y]) => Math.abs(draft.level[x]! - draft.level[y]!) > 1)
  )
    faults.push('A road of the town is too steep.');
  if (Array.from(before).some((i) => !main.has(i)))
    faults.push('The town shuts in some ground.');
  return faults;
}

/** Notes for `grade` the road hexes that touch without a road between them. */
function linkTouching(work: ISettlementWork): void {
  const { near: beside, count } = work.draft.board;
  for (const i of range(count))
    if (isRoad(work, i))
      for (const n of beside[i]!)
        if (n > i && isRoad(work, n)) work.links.push([i, n]);
}

/** The street hex the roads out of the town start from. */
const hexNearest = (
  { draft: { board } }: ISettlementWork,
  { middle, streets }: ITownPlan,
): number =>
  Array.from(streets.keys()).reduce((best, i) =>
    hexGap(board, i, middle) < hexGap(board, best, middle) ? i : best,
  );
