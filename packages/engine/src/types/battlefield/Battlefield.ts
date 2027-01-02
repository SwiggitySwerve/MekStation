/** A generated battlefield: what asks for it, what it must have and what comes back. */
import type { IHexTerrain } from '@/types/gameplay';
import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';
import type {
  EncounterMission,
  MissionSide,
} from '@/types/scenario/BattleMission';
import type {
  RECTANGLE_SIZES,
  SUPPORTED_MAP_RADII,
} from '@/utils/gameplay/mapRadii';

import type { ISiteProfile } from './SiteProfile';

/** The radius of any size on offer, hexagon or rectangle. */
export type BattlefieldRadius =
  | (typeof SUPPORTED_MAP_RADII)[number]
  | (typeof RECTANGLE_SIZES)[keyof typeof RECTANGLE_SIZES]['radius'];

/** The size of a map, as a recipe stores it. */
export interface IBattlefieldSize {
  readonly radius: BattlefieldRadius;
  /**
   * Half the width of a rectangle (`IBoardSize`); absent for a hexagon. A new
   * size replaces both numbers: `withSize`.
   */
  readonly halfWidth?: number;
}

/** The side of a map's two that starts in the rows below 0, or above. */
export type MapSide = 'north' | 'south';

/** The field works a map can be asked for; bunkers come with both. */
export const WORKS_KINDS = ['ramparts', 'ramparts_and_trenches'] as const;

/** Field works a map is asked to have. */
export interface IWorksRequest {
  readonly kind: (typeof WORKS_KINDS)[number];
  /** The side that starts behind them. */
  readonly holder: MapSide;
}

/**
 * The field works on a map, each hex in one list only. Ramparts and infantry
 * trenches are in none: their hexes say so themselves.
 */
export interface IFieldWorks {
  readonly bunkers: readonly IHexCoordinate[];
  /** Hexes of the line left open: where a lane or road crosses, and others. */
  readonly gaps: readonly IHexCoordinate[];
}

/** All that is needed to make a map. */
export interface IBattlefieldRequest extends IBattlefieldSize {
  readonly site: ISiteProfile;
  /** 0 to 4294967295. */
  readonly seed: number;
  /** Absent: none. */
  readonly works?: IWorksRequest;
}

/** The start row of each side, as a value of `r`. The north side's is below 0. */
export interface IStartRows {
  readonly north: number;
  readonly south: number;
}

/** What the generator has to know of the battle beyond its recipe. */
export interface IGeneratorNeeds {
  /** Where the sides start; the usual rows unless given. */
  readonly rows?: IStartRows;
  /** The side whose trucks need a road from their row to the far edge. */
  readonly convoy?: MissionSide;
}

/** What a battle needs besides its map. */
export interface IBattlefieldNeeds {
  readonly radius: number;
  readonly halfWidth?: number;
  readonly mission?: EncounterMission;
  /** Row of each side; hidden deployment and convoys move them. */
  readonly rows: IStartRows;
}

/** The final grid of a battle, the same for the picture, the setup and the launch. */
export interface IPreparedBattlefield {
  readonly radius: number;
  readonly halfWidth?: number;
  readonly hexes: readonly IHexTerrain[];
  /** Faults of a board the player loaded. They warn; a generated map has none. */
  readonly faults: readonly IGuaranteeFault[];
}

/** A request with the generator that answers it. The same recipe gives the same hexes. */
export interface IBattlefieldRecipe extends IBattlefieldRequest {
  readonly generatorVersion: number;
}

/**
 * What a map must have before anybody sees it. In the order they are checked.
 * `ridge` is asked of mountains only, `settlement` of a site with one, `works` of
 * a map asked to have them.
 */
export const GUARANTEES = [
  'works',
  'water',
  'ridge',
  'buildings',
  'settlement',
  'start_room',
  'walker_routes',
  'tracked_route',
  'wheeled_route',
  'hover_route',
  'board_format',
] as const;
export type Guarantee = (typeof GUARANTEES)[number];

export interface IGuaranteeFault {
  readonly guarantee: Guarantee;
  /** For a person, e.g. "Your side has 9 of 12 start hexes for wheels." */
  readonly text: string;
}

export const GROUND_MOVES = ['walk', 'tracked', 'wheeled', 'hover'] as const;
export type GroundMove = (typeof GROUND_MOVES)[number];
export type PerMove = Readonly<Record<GroundMove, number>>;

/** Measured and shown. None of them ever refuses a map. */
export interface IBattlefieldFigures {
  /** Start hexes of the north and of the south side. */
  readonly startHexes: { readonly north: PerMove; readonly south: PerMove };
  /** Ways across that share no hex, counted up to 3. */
  readonly routes: PerMove;
  /** Movement points of the cheapest way across. */
  readonly crossing: PerMove;
  /** How much longer one side's walk to the middle is, 0 to 1 of the longer. */
  readonly walkDifference: number;
  /** Difference in the share of hexes with cover, 0 to 1. */
  readonly coverDifference: number;
  /** Difference in mean height, in levels. */
  readonly heightDifference: number;
  /** Share of the sampled lines of sight that are blocked, 0 to 1. */
  readonly sightBlocked: number;
  /** Shortest range at which half the lines are blocked. 15 when none is. */
  readonly halfBlockedRange: number;
  /**
   * Share of the pairs of opposing start hexes that see each other, 0 to 1.
   * Measured on rectangles only.
   */
  readonly startsInSight?: number;
  /**
   * Levels from the lower start row to the higher one, by the middle hex of each
   * in order of height. Of a mountain climb only.
   */
  readonly startRise?: number;
  /**
   * The cheapest way from the lower start row up to the higher one, where
   * `crossing` is that of the dearer direction. Of a mountain climb only.
   */
  readonly wayUp?: PerMove;
  /**
   * For each warned figure the side it leaves worse off: the longer walk, less
   * cover, lower ground. Says nothing where the figure is 0. On a map with
   * works these three figures are those of the ground without them.
   */
  readonly behind: Readonly<
    Record<'walkDifference' | 'coverDifference' | 'heightDifference', MapSide>
  >;
}

/** The three figures the sandbox warns about, and from where. */
export const FIGURE_WARNINGS = {
  walkDifference: 0.5,
  coverDifference: 0.35,
  heightDifference: 1.5,
} as const satisfies Partial<Record<keyof IBattlefieldFigures, number>>;
export type FigureWarning = keyof typeof FIGURE_WARNINGS;

/**
 * Says where the hexes of `mapConfig.board` came from. Sits beside the board,
 * never inside it (`importedBoardSchema` is strict), counts only while
 * `hexesHash` matches the board, and is never sent in hosted settings. An
 * older app does not read it and keeps it when it saves, even beside another
 * board; the hash then refuses the label.
 */
export interface IBattlefieldOrigin {
  readonly recipe: IBattlefieldRecipe;
  /** Eight hex digits, from `hashHexes`. */
  readonly hexesHash: string;
}

export interface IBattlefield {
  readonly recipe: IBattlefieldRecipe;
  /** Every hex of the board, plain ones too. Lowest dry ground is level 0. */
  readonly hexes: readonly IHexTerrain[];
  readonly figures: IBattlefieldFigures;
  readonly warnings: readonly FigureWarning[];
  /** Attempts used, those with what was left out counted too. */
  readonly tries: number;
  /** One side has more height, woods or water than is allowed; no try was better. */
  readonly uneven: boolean;
  /** The settlement did not fit, so the ground stands without it. */
  readonly settlementDropped: boolean;
  /** The works laid; absent when none were asked for or they were dropped. */
  readonly works?: IFieldWorks;
  /** The works did not fit, so the ground stands without them. Else absent. */
  readonly worksDropped?: true;
  /** The ramparts were laid, but no trench asked for with them fitted. Else absent. */
  readonly trenchesDropped?: true;
}

export type BattlefieldResult =
  | { readonly ok: true; readonly battlefield: IBattlefield }
  | {
      readonly ok: false;
      /** Reported so that the case can be repeated. */
      readonly recipe: IBattlefieldRecipe;
      /** The faults of the last try. */
      readonly faults: readonly IGuaranteeFault[];
    };
