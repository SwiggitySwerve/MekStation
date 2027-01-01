/** The value of the map picker: a map, and the planet it was chosen on. */
import type { IBattlefieldRecipe } from './Battlefield';

/** A planet on a day. */
export interface IMapPlace {
  /** The id of its star system. */
  readonly system: string;
  /** `YYYY-MM-DD`: who lives there and what they build changes. */
  readonly date: string;
}

/**
 * The recipe holds a finished site and says nothing of planets, so the planet
 * stands beside it. What the player fixed is read from the site itself
 * (`siteChoice.ts`).
 */
export interface IMapChoice {
  readonly recipe: IBattlefieldRecipe;
  /** Absent: no planet. */
  readonly place?: IMapPlace;
}
