/**
 * The only way to make a map. A returned map meets every guarantee; when none
 * can be made the faults say why.
 */
import type {
  BattlefieldResult,
  IBattlefieldRecipe,
  IBattlefieldRequest,
  IGuaranteeFault,
} from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';

import { SeededRandom } from '@/simulation/core/SeededRandom';

import { type IBattlefieldDraft, DRY, hexesOf, wetHexes } from './draft';
import { uneven } from './evenness';
import { battlefieldFigures, figureWarnings } from './figures';
import { canMake, makeGround } from './ground';
import { guaranteeFaults } from './guarantees';
import { joinRows, openLanes } from './lanes';
import { mixSeed } from './mixSeed';
import { ridgeFaults } from './shapes/mountains';
import { LEAST_RADIUS } from './trialSites';
import { isLake, waterFaults } from './water';

/** Raised when a change moves any hex of a map that may have been stored. */
export const GENERATOR_VERSION = 1;

/** One attempt at a map. */
export interface ITry {
  /** Finished only once `faults` has run. */
  readonly draft: IBattlefieldDraft;
  readonly uneven: boolean;
  /** Finishes the map and says what it lacks. To be called once. */
  faults(): readonly IGuaranteeFault[];
}

/** How many tries a map gets with its site. */
export const TRIES = 8;

/** The first even try without a fault, else the first uneven one without. */
export function pickTry(
  makeTry: (k: number) => ITry,
  most = TRIES,
): { found?: ITry; tries: number; last: readonly IGuaranteeFault[] } {
  // Uneven is a preference and no condition: as a condition 105 of 25,065
  // measured seeds had no map, as a preference 6 had none, all of them coast at
  // radius 5, which is not offered.
  let kept: ITry | undefined;
  let last: readonly IGuaranteeFault[] = [];
  for (let k = 0; k < most; k++) {
    const attempt = makeTry(k);
    // Only an even try can still win over the kept one.
    if (attempt.uneven && kept) continue;
    last = attempt.faults();
    if (last.length > 0) continue;
    if (!attempt.uneven) return { found: attempt, tries: k + 1, last };
    kept = attempt;
  }
  return { ...(kept && { found: kept }), tries: most, last };
}

/** Try `k` of a site: the ground now, lanes and guarantees when asked. */
function tryOf(
  site: ISiteProfile,
  { seed, radius }: IBattlefieldRequest,
  k: number,
): ITry {
  const draft = makeGround(site, radius, new SeededRandom(mixSeed(seed, k)));
  return {
    draft,
    uneven: uneven(draft) > 1,
    faults: () => {
      openLanes(draft);
      joinRows(draft);
      const water = Array.from(new Set(waterFaults(draft)), (what) => ({
        guarantee: 'water' as const,
        text: `The water breaks a rule of nature: ${what}.`,
      }));
      // Beside a range there may be no room: then this try gives no lake.
      const dry =
        draft.ridge && isLake(draft.site) && wetHexes(draft).length === 0;
      return [
        ...water,
        ...(dry
          ? [
              {
                guarantee: 'water' as const,
                text: 'There is no room for a lake.',
              },
            ]
          : []),
        ...ridgeFaults(draft),
        ...guaranteeFaults(hexesOf(draft), radius),
      ];
    },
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
 * request gives the same answer. `onTry` hears the faults of each try that was
 * finished.
 *
 * @throws RangeError for a radius below the landform's least.
 */
export function generateBattlefield(
  request: IBattlefieldRequest,
  onTry?: (faults: readonly IGuaranteeFault[]) => void,
): BattlefieldResult {
  const { site, seed, radius } = request;
  if (radius < (LEAST_RADIUS[site.landform] ?? 0))
    throw new RangeError(`No ${site.landform} map of radius ${radius}`);
  const recipe: IBattlefieldRecipe = {
    site,
    seed,
    radius,
    generatorVersion: GENERATOR_VERSION,
  };
  if (!canMake(site.landform))
    return {
      ok: false,
      recipe,
      faults: [
        {
          guarantee: 'board_format',
          text: `No ${site.landform} map can be made yet.`,
        },
      ],
    };
  const triesOf = (of: ISiteProfile) =>
    pickTry((k) => {
      const attempt = tryOf(of, request, k);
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
  const figures = battlefieldFigures(hexes, radius);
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

const made = new WeakMap<IBattlefieldRecipe, BattlefieldResult>();

/**
 * The map of a recipe object, made the first time it is asked for: a picture, a
 * check and a battle of one recipe share it. Nobody may change it.
 */
export function battlefieldOf(recipe: IBattlefieldRecipe): BattlefieldResult {
  const known = made.get(recipe) ?? generateBattlefield(recipe);
  made.set(recipe, known);
  return known;
}
