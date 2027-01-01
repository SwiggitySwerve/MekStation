import { TerrainType } from '@/types/gameplay/TerrainTypes';
/**
 * The village: low houses close along one road and a few short lanes, with one
 * taller building in their midst and fields behind them. Four shapes, chosen by
 * the ground: on both banks of a river, along one street, round a green and at a
 * fork.
 */
import {
  ROAD_LEVEL_DIRT,
  ROAD_LEVEL_GRAVEL,
} from '@/utils/gameplay/movement/terrainRules';

import { hexGap } from '../board';
import { stepsOn } from '../crossing';
import { grows, hexesOf, parts, pick, range } from '../draft';
import { mainGround } from '../lanes';
import { isRiver } from '../water';
import { chooseCentres, isBetween } from './centre';
import { layFarms } from './farms';
import { layFields } from './fields';
import { GARDEN, fillLots, layGardens, onStreet } from './houses';
import {
  type RoadLevel,
  grade,
  layTrunks,
  linkTouching,
  wayFaults,
} from './roads';
import {
  type ISettlementWork,
  Use,
  around,
  isWater,
  lot,
  near,
  strip,
} from './site';
import {
  type IMesh,
  type IPiece,
  type Streets,
  firstBlock,
  layStreets,
  meshPieces,
  narrowest,
  nearestStreet,
  streetsOf,
} from './streets';

type Shape = 'banks' | 'street' | 'green' | 'fork';

/** Plans drawn for each shape that is tried. */
const PLANS = 24;
/** Most hexes of water the bridge of a village crosses. */
const SPAN = 4;
/** Most lanes off the road. */
const LANES = 3;

/** Fewest hexes of buildings that make a village, by the radius of the board. */
export const leastCottages = (radius: number): number => (radius < 8 ? 3 : 6);

interface IVillagePlan {
  readonly streets: Streets;
  readonly middle: number;
  readonly green: readonly number[];
  readonly score: number;
}

/** Whether a piece belongs to the shape whatever is drawn; the rest are lanes. */
const isMain = (shape: Shape, { family, i, j }: IPiece): boolean => {
  if (shape === 'green') return i + j >= -1 && i <= 0 && j <= 0;
  if (shape === 'fork') return i === 0 && j === 0;
  if (shape === 'banks' && family === 2) return i === 0 && j === 0;
  return family !== 2 && (j === 0 || (shape === 'banks' && j === -1));
};

/** One plan of a village around a hex, or nothing where its streets do not fit. */
function planVillage(
  work: ISettlementWork,
  shape: Shape,
  centre: number,
): IVillagePlan | undefined {
  const { draft, random, reach } = work;
  const { board, level } = draft;
  const inside = (i: number, inwards = 0) =>
    hexGap(board, i, centre) <= reach - inwards &&
    isBetween(work, i, 1 + inwards);
  const leg = () => 2 + random.nextInt(reach < 4 ? 1 : 2);
  let from = centre;
  let heading = random.nextInt(6);
  let bridge = 0;
  if (shape === 'banks') {
    const crossing = narrowest(work, centre, SPAN);
    if (!crossing) return undefined;
    from = crossing.bank;
    heading = (crossing.way + 2) % 6;
    bridge = crossing.wide + 1;
  }
  const drawn = new Map<string, number>();
  const mesh: IMesh = {
    from,
    heading,
    long: (family, line) => {
      if (bridge && family === 2 && line === 0) return bridge;
      if (family === 0 && shape !== 'fork') return 1;
      const name = `${family} ${line}`;
      if (!drawn.has(name)) drawn.set(name, leg());
      return drawn.get(name)!;
    },
  };
  const all = meshPieces(work, mesh, {
    may: (i) => inside(i) && !board.onEdge[i],
    span: isRiver(draft.site) ? SPAN : 0,
  });
  const main = all.filter((piece) => isMain(shape, piece));
  if (main.length < (shape === 'green' ? 6 : 3)) return undefined;
  const road = new Set(main.flatMap(({ path }) => path));
  const green = shape === 'green' ? firstBlock(work, mesh) : [];
  if (green.some((i) => i < 0 || !lot(work, i))) return undefined;
  // Lanes leave the road itself and cross no water.
  const lanes = all
    .filter(
      (piece) =>
        !isMain(shape, piece) &&
        !piece.wet &&
        (road.has(piece.path[0]!) || road.has(piece.path.at(-1)!)),
    )
    .map((piece) => ({ piece, at: random.next() }))
    .toSorted((x, y) => x.at - y.at)
    .slice(0, 1 + random.nextInt(LANES))
    .map(({ piece }) => piece);
  const planned = new Set([...main, ...lanes].flatMap(({ path }) => path));
  const fronts = (i: number) =>
    board.near[i]!.filter(
      (n) =>
        inside(n) &&
        lot(work, n) &&
        !planned.has(n) &&
        !green.includes(n) &&
        Math.abs(level[n]! - level[i]!) <= 1,
    );
  const streets = streetsOf(
    [...main, ...lanes],
    from,
    (i) => fronts(i).length > 0,
  );
  if (streets.size === 0) return undefined;
  const lots = new Set(Array.from(streets.keys()).flatMap(fronts));
  let score = lots.size - 0.3 * streets.size;
  for (const [i, ways] of streets)
    for (const n of ways) if (level[n] !== level[i]) score -= 0.5;
  if (shape === 'banks') {
    const sides = parts(board, (i) => !isWater(work, i))
      .map((bank) => bank.filter((i) => lots.has(i)).length)
      .toSorted((x, y) => y - x);
    score += 1.5 * (sides[1] ?? 0);
  }
  return { streets, middle: centre, green, score };
}

/** The shapes to try, the one the ground asks for first. */
function shapesFor(work: ISettlementWork, centre: number): Shape[] {
  const { draft, random, reach } = work;
  const wet = around(work, centre, reach).some((i) => isWater(work, i));
  const rest = (['street', 'green', 'fork'] as const)
    .map((shape) => ({ shape, at: random.next() }))
    .toSorted((x, y) => x.at - y.at)
    .map(({ shape }) => shape);
  return isRiver(draft.site) && wet ? ['banks', ...rest] : rest;
}

/** The best plan of the first shape that finds enough lots. */
function choosePlan(work: ISettlementWork): IVillagePlan | undefined {
  const centres = chooseCentres(work, 8, isRiver(work.draft.site));
  if (centres.length === 0) return undefined;
  const enough = leastCottages(work.draft.board.radius) * 1.6;
  let kept: IVillagePlan | undefined;
  for (const shape of shapesFor(work, centres[0]!)) {
    let best: IVillagePlan | undefined;
    for (let n = 0; n < PLANS; n++) {
      const plan = planVillage(work, shape, centres[n % centres.length]!);
      if (plan && plan.score > (best?.score ?? 0)) best = plan;
    }
    if (best && best.score >= enough) return best;
    if (best && best.score > (kept?.score ?? 0)) kept = best;
  }
  return kept;
}

/**
 * Makes the building nearest to the midst of all houses the church or hall: one
 * floor above every other.
 */
function raiseHall(work: ISettlementWork): void {
  const { board, built } = work.draft;
  const houses = range(board.count).filter((i) => work.use[i] === Use.Building);
  if (houses.length === 0) return;
  const sum = (i: number) =>
    houses.reduce((total, h) => total + hexGap(board, i, h), 0);
  const midst = houses.reduce((best, i) => (sum(i) < sum(best) ? i : best));
  const floorsOf = (i: number) => built.get(i)![0]!.level;
  const top = Math.max(...houses.map(floorsOf)) + 1;
  const { buildingId } = built.get(midst)![0]!;
  for (const i of houses) {
    const [house] = built.get(i)!;
    if (house!.buildingId === buildingId)
      built.set(i, [{ ...house!, level: top, constructionFactor: 40 }]);
  }
}

/**
 * Builds a village and says what it lacks: houses enough, or ways to drive and
 * walk.
 *
 * @throws RangeError for a place under a seal, which needs builders of its own.
 */
export function buildVillage(work: ISettlementWork): string[] {
  const { draft, random, reach, use } = work;
  const { board, site, built } = draft;
  if (site.style === 'sealed')
    throw new RangeError('A village cannot be built under a seal.');
  const walking = () => stepsOn(hexesOf(draft), board.radius, 'walk');
  const before = mainGround(board, walking());
  const plan = choosePlan(work);
  if (!plan) return ['No streets fit on this ground.'];
  const { streets, middle, green } = plan;
  const road = pick<RoadLevel>(random, [ROAD_LEVEL_DIRT, ROAD_LEVEL_GRAVEL]);
  layStreets(work, streets, road);
  for (const i of green) {
    strip(work, i);
    use[i] = Use.Kept;
  }
  // The old tree of the green.
  if (green.length > 0 && grows(site)) built.set(pick(random, green), GARDEN);
  work.centre = nearestStreet(work, streets, middle);
  layTrunks(work, {
    road,
    exits: board.radius < 8 ? 2 : 3,
    clearForks: true,
    apart: board.radius * 0.7,
  });
  linkTouching(work);
  grade(work);

  const zone = around(work, middle, reach).filter((i) => isBetween(work, i));
  const lots = zone.filter((i) => lot(work, i));
  fillLots(work, {
    lots,
    first: new Set(
      lots
        .filter(
          (i) => near(work, i, (n) => green.includes(n)) && onStreet(work, i),
        )
        .slice(0, 1),
    ),
    middle,
    reach,
    density: 0.62,
    floors: { middle: 1.7, edge: 1 },
    strength: { middle: 33, edge: 19 },
    fewer: site.style === 'dry' ? 1 : 0,
    sizes: [1, 1, 2],
    steps: walking(),
  });
  raiseHall(work);
  layGardens(work, zone, !grows(site) ? 0 : site.style === 'open' ? 0.3 : 0.08);

  const far = (i: number) => hexGap(board, i, middle);
  if (board.radius >= 12)
    layFarms(work, {
      count: board.radius < 17 ? 1 : 2,
      may: (i) => far(i) > reach + 3,
      apart: [8],
    });
  // Behind the houses, not between them.
  layFields(work, {
    may: (i) =>
      far(i) <= reach + 5 &&
      !(far(i) <= reach && near(work, i, (n) => use[n] === Use.Road)),
    share: 0.76,
    fallow: 0.1,
    orchards: 0.12,
    wide: [2, 3],
    long: [4, 5, 6],
  });

  const houses = Array.from(use).filter((u) => u === Use.Building).length;
  const least = leastCottages(board.radius);
  return [
    ...(houses < least
      ? [`The village has ${houses} of ${least} hexes of buildings.`]
      : []),
    ...wayFaults(work, 'village', before),
  ];
}
