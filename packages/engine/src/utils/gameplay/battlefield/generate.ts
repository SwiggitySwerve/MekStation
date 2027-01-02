/**
 * The only way to make a map. A returned map meets every guarantee; when none
 * can be made the faults say why.
 */
import type {
  BattlefieldResult,
  IBattlefieldFigures,
  IBattlefieldRecipe,
  IBattlefieldRequest,
  IGeneratorNeeds,
  IGuaranteeFault,
  IWorksRequest,
} from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { MissionSide } from '@/types/scenario/BattleMission';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IHexTerrain, TerrainType } from '@/types/gameplay/TerrainTypes';
import { sizeOf, storedSize } from '@/utils/gameplay/boardShape';

import { boardOf, coordOf } from './board';
import { hasClimbRoad, layClimbRoad } from './climbRoad';
import { layConvoyRoad } from './convoyWay';
import { crossingGround } from './crossing';
import {
  type IBattlefieldDraft,
  DRY,
  hexesOf,
  icedStarts,
  rangeOf,
  wetHexes,
} from './draft';
import { uneven } from './evenness';
import {
  battlefieldFigures,
  climbFigures,
  figureWarnings,
  startsInSight,
} from './figures';
import { GENERATOR_VERSION } from './generatorVersion';
import { makeGround } from './ground';
import { guaranteeFaults } from './guarantees';
import { joinRows, openLanes } from './lanes';
import { mixSeed } from './mixSeed';
import { canMake, isClimb, sizeRefusal, worksRefusal } from './pairs';
import { layOutSettlement } from './settlement';
import { type ISettlementWork, newWork } from './settlement/site';
import { ridgeFaults } from './shapes/mountains';
import { clearRocks } from './slopes';
import { isLake, waterFaults } from './water';
import { digTrenches, layWorks } from './works';

export { GENERATOR_VERSION };

/** One attempt at a map. */
export interface ITry {
  /** Finished only once `faults` has run. */
  readonly draft: IBattlefieldDraft;
  readonly uneven: boolean;
  /** A hexagon of a frozen site with ice over water on a start row. */
  readonly iced?: boolean;
  /** Finishes the map and says what it lacks. To be called once. */
  faults(): readonly IGuaranteeFault[];
  /**
   * Asked of a try without faults: how much too much the forces see of each
   * other where they start, 0 where that is fine and 1 at most.
   */
  readonly exposed?: () => number;
  /**
   * Whether the finished map favours one side, asked once it has no fault. Only
   * a town asks: it can stand in one side's way.
   */
  readonly lopsided?: () => boolean;
  /**
   * Digs the trenches asked for. Called on the try that was taken, so that the
   * trees they clear cannot change which one that is: its other works lie as
   * without trenches.
   */
  readonly dig?: () => void;
}

/**
 * Of a climb a try is to be avoided where this share of the pairs of start hexes
 * or more see each other, which happens where little grows on the slope.
 */
const MOST_IN_SIGHT = 0.4;

/** How many tries a map gets with its site. */
const TRIES = 8;
/** And with works, as small hills with a dry bed have room for them in one try of six. */
const WORKS_TRIES = 24;

/** The step of `mixSeed` for the stream of a settlement. */
const SETTLEMENT = 0x5e7;

/**
 * How much a try is to be avoided before it is finished: ice on a start row
 * before unevenness. A lopsided town adds as much as unevenness.
 */
const drawbacks = ({ iced, uneven }: ITry): number =>
  (iced ? 2 : 0) + (uneven ? 1 : 0);

/**
 * The first try without a fault or drawback, else the first of those without a
 * fault that have the least to be avoided, and of these the least exposed.
 */
export function pickTry(
  makeTry: (k: number) => ITry,
  most = TRIES,
): { found?: ITry; tries: number; last: readonly IGuaranteeFault[] } {
  // Uneven and iced starts are preferences and no conditions: as a condition 105 of 25,065
  // measured seeds had no map, as a preference 6 had none, all of them coast at
  // radius 5, which is not offered.
  let kept: { readonly attempt: ITry; readonly toAvoid: number } | undefined;
  let last: readonly IGuaranteeFault[] = [];
  for (let k = 0; k < most; k++) {
    const attempt = makeTry(k);
    // Only a try with less to be avoided can still win over the kept one.
    if (kept && drawbacks(attempt) >= kept.toAvoid) continue;
    last = attempt.faults();
    if (last.length > 0) continue;
    const toAvoid =
      drawbacks(attempt) +
      (attempt.lopsided?.() ? 1 : 0) +
      (attempt.exposed?.() ?? 0);
    if (toAvoid === 0) return { found: attempt, tries: k + 1, last };
    if (!kept || toAvoid < kept.toAvoid) kept = { attempt, toAvoid };
  }
  return { ...(kept && { found: kept.attempt }), tries: most, last };
}

/** The step of a try's seed that makes the random stream of its works. */
const WORKS_STREAM = 0x3a7;
/** And that of its trenches. */
const TRENCH_STREAM = 0x7d1;

/** Lays the works of a try, or says that they do not fit. */
function worksFaults(
  work: ISettlementWork,
  works: IWorksRequest | undefined,
  random: () => SeededRandom,
): readonly IGuaranteeFault[] {
  if (!works) return [];
  const { draft } = work;
  const before = hexesOf(draft);
  const laid = layWorks(work, works, random());
  if (!laid)
    return [{ guarantee: 'works', text: 'There is no room for the ramparts.' }];
  draft.works = { ...laid, before };
  return [];
}

/** Try `k` of a request: the ground now, lanes and guarantees when asked. */
function tryOf(
  request: IBattlefieldRequest,
  { rows, convoy }: IGeneratorNeeds,
  k: number,
): ITry {
  const { site, seed, works } = request;
  const size = sizeOf(request);
  const random = new SeededRandom(mixSeed(seed, k));
  const draft = makeGround(site, size, random, rows);
  const stream = (step: number) =>
    new SeededRandom(mixSeed(mixSeed(seed, k), step));
  let work: ISettlementWork | undefined;
  return {
    draft,
    uneven: uneven(draft) > 1,
    // Down the length of a rectangle a river crosses both start rows in every
    // try, so there is nothing to choose.
    iced: size.halfWidth === undefined && icedStarts(draft) > 0,
    faults: () => {
      openLanes(draft);
      joinRows(draft);
      // A lane through the walls may leave a hex of them standing alone.
      if (draft.walls && size.halfWidth !== undefined) clearRocks(draft, 3);
      // Roads and houses draw from their own stream and share one network.
      work = newWork(draft, stream(SETTLEMENT));
      const drivable = convoy
        ? layConvoyRoad(work, sideBeforeTurn(convoy, site))
        : hasClimbRoad(draft.site) && layClimbRoad(work);
      // And one through a slope, or its road, a smaller rock.
      if (isClimb(draft.site)) clearRocks(draft, 2);
      const place = layOutSettlement(work);
      const unfit = worksFaults(work, works, () => stream(WORKS_STREAM));
      if (unfit.length > 0) return [...place, ...unfit];
      // Levelling a road can cut a bank below its water, so this comes after.
      const water = Array.from(new Set(waterFaults(draft)), (what) => ({
        guarantee: 'water' as const,
        text: `The water breaks a rule of nature: ${what}.`,
      }));
      // Beside a range there may be no room: then this try gives no lake.
      const dry =
        rangeOf(draft) && isLake(draft.site) && wetHexes(draft).length === 0;
      const road =
        !drivable || drivable()
          ? []
          : [
              {
                guarantee: 'wheeled_route' as const,
                text: convoy
                  ? 'The convoy cannot drive its road.'
                  : 'Wheels cannot drive the road up.',
              },
            ];
      return [
        ...water,
        ...place,
        ...(dry
          ? [
              {
                guarantee: 'water' as const,
                text: 'There is no room for a lake.',
              },
            ]
          : []),
        ...ridgeFaults(draft),
        ...guaranteeFaults(hexesOf(draft), size, draft.board.rows),
        ...road,
      ];
    },
    ...(isClimb(site) && {
      exposed: () => {
        const ground = crossingGround(hexesOf(draft), size, draft.board.rows);
        const share = startsInSight(ground);
        return share < MOST_IN_SIGHT ? 0 : share;
      },
    }),
    dig: () => {
      if (work && draft.works && works?.kind === 'ramparts_and_trenches')
        digTrenches(work, draft.works, works, stream(TRENCH_STREAM));
    },
    ...(site.settlement !== 'none' && {
      lopsided: () =>
        figureWarnings(figuresOf(draft, hexesOf(draft), draft.board.rows))
          .length > 0,
    }),
  };
}

/** The hexes of a draft, moved so that the lowest dry ground is level 0. */
function hexesFromZero(draft: IBattlefieldDraft): IHexTerrain[] {
  let lowest = Infinity;
  for (let i = 0; i < draft.board.count; i++)
    if (draft.depth[i] === DRY) lowest = Math.min(lowest, draft.level[i]!);
  return hexesOf(draft).map((hex) => ({
    ...hex,
    elevation: hex.elevation - lowest,
  }));
}

/**
 * The map turned half round where the site has its top in the south: the same
 * ground with the ends changed, so that two battles on it can be compared.
 */
const turned = (hexes: IHexTerrain[], { high }: ISiteProfile): IHexTerrain[] =>
  high === 'south'
    ? hexes
        .map(({ coordinate: { q, r }, ...hex }) => ({
          // Taken from 0, so that no 0 turns into -0.
          coordinate: { q: 0 - q, r: 0 - r },
          ...hex,
        }))
        .reverse()
    : hexes;

/** The side whose start row holds a row of the draft once the map is turned. */
const sideBeforeTurn = (
  side: MissionSide,
  { high }: ISiteProfile,
): MissionSide =>
  high !== 'south' ? side : side === 'player' ? 'opponent' : 'player';

/**
 * The finished hexes with each rampart named. Done last, as nothing that makes
 * or judges a map asks for the name; works were laid on cleared ground.
 */
function withRamparts(
  { works }: IBattlefieldDraft,
  hexes: readonly IHexTerrain[],
): IHexTerrain[] {
  const ramparts = new Set(works?.ramparts);
  return hexes.map((hex, i) =>
    ramparts.has(i)
      ? { ...hex, features: [{ type: TerrainType.Rampart, level: 1 }] }
      : hex,
  );
}

/**
 * The figures of a finished map. The three that compare the sides are of the
 * ground without its works: these favour their holder on purpose.
 */
function figuresOf(
  { board, works }: IBattlefieldDraft,
  hexes: readonly IHexTerrain[],
  rows: IGeneratorNeeds['rows'],
): IBattlefieldFigures {
  const figures = battlefieldFigures(hexes, board.size, rows);
  if (!works) return figures;
  const { walkDifference, coverDifference, heightDifference, behind } =
    battlefieldFigures(works.before, board.size, rows);
  return {
    ...figures,
    walkDifference,
    coverDifference,
    heightDifference,
    behind,
  };
}

/** What can be left out of a request that gives no map, in this order. */
const LEAVE_OUT = [
  {
    part: 'works',
    asked: ({ works }: IBattlefieldRequest) => works !== undefined,
    without: (request: IBattlefieldRequest): IBattlefieldRequest => ({
      ...request,
      works: undefined,
    }),
  },
  {
    part: 'settlement',
    asked: ({ site }: IBattlefieldRequest) => site.settlement !== 'none',
    without: (request: IBattlefieldRequest): IBattlefieldRequest => ({
      ...request,
      site: { ...request.site, settlement: 'none' },
    }),
  },
] as const;

/**
 * Makes the map of a request: up to 8 tries with all it asks for, 24 with works,
 * and, where those give none, 8 without the works, then 8 without its settlement
 * too. The same request and needs give the same answer. `onTry` hears the faults
 * of each try that was finished.
 */
export function generateBattlefield(
  request: IBattlefieldRequest,
  needs: IGeneratorNeeds = {},
  onTry?: (faults: readonly IGuaranteeFault[]) => void,
): BattlefieldResult {
  const { site, seed, works } = request;
  const size = sizeOf(request);
  const recipe: IBattlefieldRecipe = {
    site,
    seed,
    ...storedSize(request),
    generatorVersion: GENERATOR_VERSION,
    ...(works && { works }),
  };
  const refusal = canMake(site.landform)
    ? (sizeRefusal(size, site) ?? (works && worksRefusal(site, size)))
    : `No ${site.landform} map can be made yet.`;
  if (refusal !== undefined)
    return {
      ok: false,
      recipe,
      faults: [{ guarantee: 'board_format', text: refusal }],
    };
  const triesOf = (of: IBattlefieldRequest) =>
    pickTry(
      (k) => {
        const attempt = tryOf(of, needs, k);
        return {
          ...attempt,
          faults: () => {
            const faults = attempt.faults();
            onTry?.(faults);
            return faults;
          },
        };
      },
      of.works ? WORKS_TRIES : TRIES,
    );

  let asked = request;
  let picked = triesOf(asked);
  let { tries } = picked;
  const dropped = new Set<(typeof LEAVE_OUT)[number]['part']>();
  for (const { part, asked: has, without } of LEAVE_OUT) {
    if (picked.found || !has(asked)) continue;
    dropped.add(part);
    asked = without(asked);
    picked = triesOf(asked);
    tries += picked.tries;
  }
  if (!picked.found) return { ok: false, recipe, faults: picked.last };

  picked.found.dig?.();
  const { draft, uneven } = picked.found;
  const hexes = turned(hexesFromZero(draft), site);
  const figures = {
    ...figuresOf(draft, hexes, needs.rows),
    ...(isClimb(site) && climbFigures(hexes, size, needs.rows)),
  };
  const undug =
    draft.works !== undefined &&
    works?.kind === 'ramparts_and_trenches' &&
    !hexes.some(({ features }) =>
      features.some(({ type }) => type === TerrainType.Trench),
    );
  const at = (hexesOfPart: readonly number[]) =>
    hexesOfPart.map((i) => coordOf(draft.board, i));
  return {
    ok: true,
    battlefield: {
      recipe,
      hexes: withRamparts(draft, hexes),
      figures,
      // Of a climb the height is the point of the map and told as such.
      warnings: figureWarnings(figures).filter(
        (name) => name !== 'heightDifference' || !isClimb(site),
      ),
      tries,
      uneven,
      settlementDropped: dropped.has('settlement'),
      ...(draft.works && {
        works: {
          bunkers: at(draft.works.bunkers),
          gaps: at(draft.works.gaps),
        },
      }),
      ...(dropped.has('works') && { worksDropped: true as const }),
      ...(undug && { trenchesDropped: true as const }),
    },
  };
}

const made = new WeakMap<IBattlefieldRecipe, Map<string, BattlefieldResult>>();

/**
 * The map of a recipe object for these needs (`undefined` for a plain picture),
 * made the first time it is asked for: a picture, a check and a battle of one
 * recipe share it. Nobody may change it.
 */
export function battlefieldOf(
  recipe: IBattlefieldRecipe,
  needs: IGeneratorNeeds | undefined,
): BattlefieldResult {
  const ofRecipe = made.get(recipe) ?? new Map<string, BattlefieldResult>();
  made.set(recipe, ofRecipe);
  const { north, south } = needs?.rows ?? boardOf(sizeOf(recipe)).rows;
  const key = JSON.stringify([north, south, needs?.convoy]);
  const known = ofRecipe.get(key) ?? generateBattlefield(recipe, needs);
  ofRecipe.set(key, known);
  return known;
}
