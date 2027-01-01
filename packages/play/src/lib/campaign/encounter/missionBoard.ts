/**
 * The map of a contract battle that names its site, for a solo and a hosted
 * battle alike. The offer keeps the site and a map number; the hexes are made
 * once the units are chosen, and stored with the encounter.
 */
import type { IBattlefieldOrigin } from '@/types/battlefield/Battlefield';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IImportedBoard, IMapConfiguration } from '@/types/encounter';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { titleWords } from '@/utils/formatting/titleWords';
import { SETTLEMENT_WORDS } from '@/utils/gameplay/battlefield/siteWords';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import type { IGeneratedBoard } from './generatedBoard';

import { battleSetup } from './buildEncounterFromScenario';

export interface IMissionBoard {
  readonly board: IImportedBoard;
  readonly origin: IBattlefieldOrigin;
  /** What the player should be told about the map, if anything. */
  readonly note?: string;
}

/** Why there is no generated map, in a sentence for the player. */
interface INoMissionBoard {
  readonly failed: string;
}

const CHANGED =
  'MekStation makes maps differently since this battle was offered, so its map can look different.';

const loadGenerator = () => import('./generatedBoard');

/**
 * A generated map, with a note when its settlement did not fit or another
 * version of the generator made the site's offer.
 */
function withNote(
  { settlementDropped, ...map }: IGeneratedBoard,
  offered: number,
  now: number,
): IMissionBoard {
  const note = [
    ...(settlementDropped
      ? [
          `The ${SETTLEMENT_WORDS[map.origin.recipe.site.settlement]} did not fit, so the map has no buildings.`,
        ]
      : []),
    ...(offered !== now ? [CHANGED] : []),
  ].join(' ');
  return { ...map, ...(note && { note }) };
}

/** What the map of a battle is made from. */
type IBattleGround = Pick<IContractBattle, 'site'> &
  Parameters<typeof battleSetup>[0];

/**
 * The generated map of `battle` for `units` on the players' side, or why there
 * is none; undefined for a battle without a site. The size is the smallest one
 * maps are made in that is no smaller than the battle's own.
 */
export async function missionBoard(
  battle: IBattleGround,
  units: number,
  { hidden }: { readonly hidden?: boolean } = {},
): Promise<IMissionBoard | INoMissionBoard | undefined> {
  const { site } = battle;
  if (!site) return undefined;
  const { mapConfig, victoryConditions } = battleSetup(battle, units);
  const instead = `The battle is on ${titleWords(mapConfig.terrain)} ground instead.`;
  const radius = SUPPORTED_MAP_RADII.find((size) => size >= mapConfig.radius);
  if (!radius)
    return {
      failed: `A map for ${units} units is too large to generate from this site. ${instead}`,
    };
  const { generatedBoard, GENERATOR_VERSION } = await loadGenerator();
  const made = generatedBoard({
    site: site.profile,
    seed: site.seed,
    radius,
    mission: victoryConditions.find(({ mission }) => mission)?.mission,
    hidden,
  });
  if (!made) return { failed: `No map of this site could be made. ${instead}` };
  return withNote(made, site.generatorVersion, GENERATOR_VERSION);
}

/**
 * `mapConfig` with the generated map of the battle's site, as it is where there
 * is none, and what the player should be told about the map.
 */
export async function onItsSite(
  mapConfig: IMapConfiguration,
  ...asked: Parameters<typeof missionBoard>
): Promise<{ readonly mapConfig: IMapConfiguration; readonly note?: string }> {
  const made = await missionBoard(...asked);
  if (!made) return { mapConfig };
  if ('failed' in made) return { mapConfig, note: made.failed };
  const { board, origin, note } = made;
  return {
    mapConfig: { ...mapConfig, radius: board.radius, board, origin },
    note,
  };
}

/** Said when a map cannot be made anew for other start rows. */
export const MAP_STAYS =
  'No map of this site could be made for those start rows, so the map stays as it was.';

/**
 * The generated map `board` made anew from its own number for other start rows,
 * or why there is none; undefined for a board that is not the map its origin
 * names.
 */
export async function movedStartsBoard(
  { board, origin }: Pick<IMapConfiguration, 'board' | 'origin'>,
  {
    hidden,
    mission,
  }: { readonly hidden?: boolean; readonly mission?: EncounterMission },
): Promise<IMissionBoard | INoMissionBoard | undefined> {
  if (!board || !origin) return undefined;
  const { generatedBoard, GENERATOR_VERSION, originOf } = await loadGenerator();
  const recipe = originOf(board, origin)?.recipe;
  if (!recipe) return undefined;
  const made = generatedBoard({ ...recipe, mission, hidden });
  if (!made) return { failed: MAP_STAYS };
  return withNote(made, recipe.generatorVersion, GENERATOR_VERSION);
}
