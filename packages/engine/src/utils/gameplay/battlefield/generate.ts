/**
 * The only way to make a map. A returned map meets every guarantee; when none
 * can be made the faults say why.
 */
import type {
  BattlefieldResult,
  IBattlefieldRecipe,
  IBattlefieldRequest,
  IGeneratorNeeds,
  IGuaranteeFault,
} from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { sizeOf, storedSize } from '@/utils/gameplay/boardShape';

import { boardOf } from './board';
import { layConvoyRoad } from './convoyWay';
import {
  type IBattlefieldDraft,
  DRY,
  hexesOf,
  icedStarts,
  wetHexes,
} from './draft';
import { uneven } from './evenness';
import { battlefieldFigures, figureWarnings } from './figures';
import { GENERATOR_VERSION } from './generatorVersion';
import { makeGround } from './ground';
import { guaranteeFaults } from './guarantees';
import { joinRows, openLanes } from './lanes';
import { mixSeed } from './mixSeed';
import { canMake, sizeRefusal } from './pairs';
import { layOutSettlement } from './settlement';
import { newWork } from './settlement/site';
import { ridgeFaults } from './shapes/mountains';
import { isLake, waterFaults } from './water';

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
   * Whether the finished map favours one side, asked once it has no fault. Only
   * a town asks: it can stand in one side's way.
   */
  readonly lopsided?: () => boolean;
}

/** How many tries a map gets with its site. */
const TRIES = 8;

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
 * fault that have the least to be avoided.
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
    const toAvoid = drawbacks(attempt) + (attempt.lopsided?.() ? 1 : 0);
    if (toAvoid === 0) return { found: attempt, tries: k + 1, last };
    if (!kept || toAvoid < kept.toAvoid) kept = { attempt, toAvoid };
  }
  return { ...(kept && { found: kept.attempt }), tries: most, last };
}

/** Try `k` of a site: the ground now, lanes and guarantees when asked. */
function tryOf(
  site: ISiteProfile,
  request: IBattlefieldRequest,
  { rows, convoy }: IGeneratorNeeds,
  k: number,
): ITry {
  const size = sizeOf(request);
  const random = new SeededRandom(mixSeed(request.seed, k));
  const draft = makeGround(site, size, random, rows);
  return {
    draft,
    uneven: uneven(draft) > 1,
    // Down the length of a rectangle a river crosses both start rows in every
    // try, so there is nothing to choose.
    iced: size.halfWidth === undefined && icedStarts(draft) > 0,
    faults: () => {
      openLanes(draft);
      joinRows(draft);
      // Roads and houses draw from their own stream and share one network.
      const work = newWork(
        draft,
        new SeededRandom(mixSeed(mixSeed(request.seed, k), SETTLEMENT)),
      );
      const drivable = convoy && layConvoyRoad(work, convoy);
      const place = layOutSettlement(work);
      // Levelling a road can cut a bank below its water, so this comes after.
      const water = Array.from(new Set(waterFaults(draft)), (what) => ({
        guarantee: 'water' as const,
        text: `The water breaks a rule of nature: ${what}.`,
      }));
      // Beside a range there may be no room: then this try gives no lake.
      const dry =
        draft.ridge && isLake(draft.site) && wetHexes(draft).length === 0;
      const road =
        !drivable || drivable()
          ? []
          : [
              {
                guarantee: 'wheeled_route' as const,
                text: 'The convoy cannot drive its road.',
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
    ...(site.settlement !== 'none' && {
      lopsided: () =>
        figureWarnings(
          battlefieldFigures(hexesOf(draft), size, draft.board.rows),
        ).length > 0,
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
 * Makes the map of a request: up to 8 tries with the site and, where that
 * gives none and the site has a settlement, 8 more without it. The same
 * request and needs give the same answer. `onTry` hears the faults of each try
 * that was finished.
 */
export function generateBattlefield(
  request: IBattlefieldRequest,
  needs: IGeneratorNeeds = {},
  onTry?: (faults: readonly IGuaranteeFault[]) => void,
): BattlefieldResult {
  const { site, seed } = request;
  const size = sizeOf(request);
  const recipe: IBattlefieldRecipe = {
    site,
    seed,
    ...storedSize(request),
    generatorVersion: GENERATOR_VERSION,
  };
  const refusal = canMake(site.landform)
    ? sizeRefusal(size, site, needs.convoy !== undefined)
    : `No ${site.landform} map can be made yet.`;
  if (refusal !== undefined)
    return {
      ok: false,
      recipe,
      faults: [{ guarantee: 'board_format', text: refusal }],
    };
  const triesOf = (of: ISiteProfile) =>
    pickTry((k) => {
      const attempt = tryOf(of, request, needs, k);
      return {
        ...attempt,
        faults: () => {
          const faults = attempt.faults();
          onTry?.(faults);
          return faults;
        },
      };
    });

  let picked = triesOf(site);
  let { tries } = picked;
  const settlementDropped = !picked.found && site.settlement !== 'none';
  if (settlementDropped) {
    picked = triesOf({ ...site, settlement: 'none' });
    tries += picked.tries;
  }
  if (!picked.found) return { ok: false, recipe, faults: picked.last };

  const hexes = hexesFromZero(picked.found.draft);
  const figures = battlefieldFigures(hexes, size, needs.rows);
  return {
    ok: true,
    battlefield: {
      recipe,
      hexes,
      figures,
      warnings: figureWarnings(figures),
      tries,
      uneven: picked.found.uneven,
      settlementDropped,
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
