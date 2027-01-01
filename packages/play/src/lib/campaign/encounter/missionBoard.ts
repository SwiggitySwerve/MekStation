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
import { settlementDroppedText } from '@/utils/gameplay/battlefield/siteWords';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import type { IGeneratedBoard } from './generatedBoard';

import { battleSetup } from './buildEncounterFromScenario';

export interface IMissionBoard {
  readonly board: IImportedBoard;
  readonly origin: IBattlefieldOrigin;
  /** Said when another version of the generator made the site's offer. */
  readonly changed?: string;
  /** Said when the site's settlement did not fit. */
  readonly dropped?: string;
}

/** All the player should be told about a map, if anything. */
export const mapNote = ({
  dropped,
  changed,
}: IMissionBoard): string | undefined =>
  [dropped, changed].filter(Boolean).join(' ') || undefined;

/** Why there is no generated map, in a sentence for the player. */
export interface INoMissionBoard {
  readonly failed: string;
}

/** A map made before the launch, and what it was made for. */
export interface IMadeMissionMap {
  /** `mapQuestion` */
  readonly question: string;
  readonly answer: IMissionBoard | INoMissionBoard;
}

const CHANGED =
  'MekStation makes maps differently since this battle was offered, so its map can look different.';

/** The generator is large, so a page loads it only for a map. */
export const loadGenerator = (): Promise<typeof import('./generatedBoard')> =>
  import('./generatedBoard');

/** A generated map with what should be said about it. */
const told = (
  { settlementDropped, ...map }: IGeneratedBoard,
  offered: number,
  now: number,
): IMissionBoard => ({
  ...map,
  ...(offered !== now && { changed: CHANGED }),
  ...(settlementDropped && {
    dropped: settlementDroppedText(map.origin.recipe.site),
  }),
});

/** What the map of a battle is made from. */
type IBattleGround = Pick<IContractBattle, 'site'> &
  Parameters<typeof battleSetup>[0];

/** Everything the map of `battle` for `units` on the players' side follows from. */
function askedOf(battle: IBattleGround, units: number, hidden = false) {
  const { mapConfig, victoryConditions } = battleSetup(battle, units);
  return {
    hidden,
    /** The smallest size maps are made in that is no smaller than the battle's. */
    radius: SUPPORTED_MAP_RADII.find((size) => size >= mapConfig.radius),
    mission: victoryConditions.find(({ mission }) => mission)?.mission,
    instead: `The battle is on ${titleWords(mapConfig.terrain)} ground instead.`,
  };
}

/**
 * A text that is the same for two battles exactly when they have the same map,
 * or the same reason for none; undefined for a battle without a site.
 */
export function mapQuestion(
  battle: IBattleGround,
  units: number,
  hidden?: boolean,
): string | undefined {
  if (!battle.site) return undefined;
  const asked = askedOf(battle, units, hidden);
  // The count matters only where it is the reason for no map.
  return JSON.stringify([battle.site, asked, !asked.radius && units]);
}

/** The radius of the map of `battle`; undefined where none is large enough. */
export const missionBoardRadius = (
  battle: IBattleGround,
  units: number,
): number | undefined => askedOf(battle, units).radius;

/** What stands for a map whose making broke off. */
export const brokenMap = (
  battle: IBattleGround,
  units: number,
): INoMissionBoard => ({
  failed: `The map of this site could not be drawn. ${askedOf(battle, units).instead}`,
});

/**
 * The generated map of `battle` for `units` on the players' side, or why there
 * is none; undefined for a battle without a site. A `map` made for exactly this
 * is the answer; any other is not looked at.
 */
export async function missionBoard(
  battle: IBattleGround,
  units: number,
  {
    hidden,
    map,
  }: { readonly hidden?: boolean; readonly map?: IMadeMissionMap } = {},
): Promise<IMissionBoard | INoMissionBoard | undefined> {
  const { site } = battle;
  if (!site) return undefined;
  if (map && map.question === mapQuestion(battle, units, hidden))
    return map.answer;
  const { instead, ...asked } = askedOf(battle, units, hidden);
  const { radius } = asked;
  if (!radius)
    return {
      failed: `A map for ${units} units is too large to generate from this site. ${instead}`,
    };
  const { generatedBoard, GENERATOR_VERSION } = await loadGenerator();
  const made = generatedBoard({
    ...asked,
    site: site.profile,
    seed: site.seed,
    radius,
  });
  if (!made) return { failed: `No map of this site could be made. ${instead}` };
  return told(made, site.generatorVersion, GENERATOR_VERSION);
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
  const { board, origin } = made;
  return {
    mapConfig: { ...mapConfig, radius: board.radius, board, origin },
    note: mapNote(made),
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
  return told(made, recipe.generatorVersion, GENERATOR_VERSION);
}
