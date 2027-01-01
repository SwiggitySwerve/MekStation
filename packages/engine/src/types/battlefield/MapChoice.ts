/** The value of the map picker: a map, and the planet it was chosen on. */
import type { SiteLevel } from '@/utils/gameplay/battlefield/levels';

import type { IBattlefieldRecipe, IWorksRequest, MapSide } from './Battlefield';
import type {
  CanyonFloor,
  CanyonRuns,
  ClimbHeight,
  ClimbRoad,
  MountainFlank,
} from './SiteProfile';

/** A planet on a day. */
export interface IMapPlace {
  /** The id of its star system. */
  readonly system: string;
  /** `YYYY-MM-DD`: who lives there and what they build changes. */
  readonly date: string;
}

/**
 * How much of woods and of hills the player asks for, where the mountain
 * stands, how the canyon runs, and who holds a climb, its height and road.
 */
export interface ISiteLevels {
  readonly woods: SiteLevel;
  readonly hills: SiteLevel;
  /** Read by a mountain side only. Absent: either. */
  readonly mountainOn?: MountainFlank;
  /** Read by a canyon on a rectangle only. Absent: as its shape has it. */
  readonly canyonRuns?: CanyonRuns;
  /** Read by a canyon on a rectangle only. Absent: narrow. */
  readonly canyonFloor?: CanyonFloor;
  /** Read by a mountain climb only. Absent: north, so the player attacks. */
  readonly high?: MapSide;
  /** Read by a mountain climb only. Absent: high. */
  readonly climbHeight?: ClimbHeight;
  /** Read by a mountain climb only. Absent: on. */
  readonly climbRoad?: ClimbRoad;
}

/**
 * The recipe holds a finished site and says nothing of planets, so the planet
 * stands beside it. What the player fixed is read from the site itself
 * (`siteChoice.ts`), but for the levels: a place where nothing grows does not
 * say how many woods were asked for, nor a valley on which flank a mountain.
 */
export interface IMapChoice {
  readonly recipe: IBattlefieldRecipe;
  /** Absent: no planet. */
  readonly place?: IMapPlace;
  /**
   * They count only while the site made with them is the recipe's. Absent: both
   * usual, or read from the site.
   */
  readonly levels?: ISiteLevels;
  /**
   * Works asked for where the map can have none, so that they come back with a
   * map that can. Elsewhere they are in the recipe.
   */
  readonly works?: IWorksRequest;
}
