/**
 * The one table of climates and the other numbers a site is drawn from
 * (`climate.ts`).
 */
import {
  type IGroundCover,
  type ISiteProfile,
  type Landform,
  type Latitude,
  type Settlement,
  type SiteClimate,
  type SiteWater,
  SETTLEMENTS,
} from '@/types/battlefield/SiteProfile';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

export type Weights<K extends string> = Partial<Record<K, number>>;

interface IClimate {
  /** °C and moisture (percent) at which the draw gives this climate; the first row of `DRAWN` that fits wins. Absent: never by these. */
  readonly when?: {
    readonly celsius: readonly [number, number];
    readonly moisture: readonly [number, number];
  };
  /**
   * For coast and islands 1 means allowed; their weight comes from the planet's
   * water. So it does for a mountain climb, which is never drawn.
   */
  readonly landforms: Weights<Landform>;
  readonly waters: Weights<SiteWater>;
  readonly plants: ISiteProfile['plants'];
  /** Most plant cover, percent of the hexes. */
  readonly vegetation: number;
  readonly ground: readonly IGroundCover[];
  readonly settlements: readonly Settlement[];
}

const EVERY: readonly Settlement[] = SETTLEMENTS;
const NO_FARMS = EVERY.filter((s) => s !== 'farmland');
const SEALED: readonly Settlement[] = [
  'none',
  'outpost',
  'industrial',
  'spaceport',
];
const { Rough, Rubble, Sand, Mud, Swamp, Snow, Ice } = TerrainType;
const LAND = {
  plain: 35,
  hills: 30,
  valley: 15,
  mountains: 15,
  canyon: 5,
  mountain_side: 10,
  mountain_climb: 1,
  coast: 1,
  islands: 1,
} as const;

export const CLIMATE_TABLE: Readonly<Record<SiteClimate, IClimate>> = {
  scorched: {
    when: { celsius: [51, 1000], moisture: [0, 100] },
    landforms: {
      plain: 30,
      hills: 25,
      mountains: 15,
      canyon: 30,
      mountain_side: 10,
      mountain_climb: 1,
      coast: 1,
    },
    waters: { none: 60, dry_bed: 40, sea: 1 },
    plants: 'none',
    vegetation: 0,
    ground: [
      { terrain: Rough, share: 0.25 },
      { terrain: Sand, share: 0.2 },
    ],
    settlements: SEALED,
  },
  frozen: {
    when: { celsius: [-273, -6], moisture: [0, 100] },
    landforms: {
      plain: 40,
      hills: 25,
      valley: 10,
      mountains: 25,
      mountain_side: 15,
      mountain_climb: 1,
      coast: 1,
      islands: 1,
    },
    waters: { none: 45, frozen_lake: 30, frozen_river: 25, frozen_sea: 1 },
    plants: 'woods',
    vegetation: 6,
    ground: [
      { terrain: Snow, level: 1, share: 0.4 },
      { terrain: Snow, level: 2, share: 0.15 },
      { terrain: Ice, share: 0.06 },
      { terrain: Rough, share: 0.05 },
    ],
    settlements: NO_FARMS,
  },
  cold: {
    when: { celsius: [-5, 4], moisture: [0, 100] },
    landforms: LAND,
    waters: {
      none: 40,
      lake: 30,
      river: 30,
      frozen_lake: 30,
      frozen_river: 30,
      sea: 1,
    },
    plants: 'woods',
    vegetation: 35,
    ground: [
      { terrain: Snow, level: 1, share: 0.25 },
      { terrain: Rough, share: 0.06 },
      { terrain: Mud, share: 0.04 },
    ],
    settlements: NO_FARMS,
  },
  desert: {
    when: { celsius: [18, 50], moisture: [0, 19] },
    landforms: {
      plain: 40,
      hills: 20,
      mountains: 15,
      canyon: 25,
      mountain_side: 10,
      mountain_climb: 1,
      coast: 1,
    },
    waters: { none: 65, dry_bed: 30, river: 5, sea: 1 },
    plants: 'woods',
    vegetation: 3,
    ground: [
      { terrain: Sand, share: 0.45 },
      { terrain: Rough, share: 0.12 },
    ],
    settlements: NO_FARMS,
  },
  dry: {
    when: { celsius: [5, 50], moisture: [0, 34] },
    landforms: { ...LAND, canyon: 20 },
    waters: { none: 50, dry_bed: 25, river: 20, lake: 5, sea: 1 },
    plants: 'woods',
    vegetation: 12,
    ground: [
      { terrain: Rough, share: 0.12 },
      { terrain: Sand, share: 0.08 },
    ],
    settlements: EVERY,
  },
  tropical: {
    when: { celsius: [25, 50], moisture: [50, 100] },
    landforms: LAND,
    waters: { none: 25, river: 50, lake: 25, sea: 1 },
    plants: 'jungle',
    vegetation: 55,
    ground: [
      { terrain: Swamp, share: 0.08 },
      { terrain: Mud, share: 0.05 },
      { terrain: Rough, share: 0.03 },
    ],
    settlements: EVERY,
  },
  wet: {
    when: { celsius: [5, 24], moisture: [70, 100] },
    landforms: LAND,
    waters: { none: 20, river: 45, lake: 35, sea: 1 },
    plants: 'woods',
    vegetation: 45,
    ground: [
      { terrain: Swamp, share: 0.12 },
      { terrain: Mud, share: 0.1 },
      { terrain: Rough, share: 0.03 },
    ],
    settlements: EVERY,
  },
  temperate: {
    when: { celsius: [5, 50], moisture: [0, 100] },
    landforms: LAND,
    waters: { none: 40, river: 35, lake: 25, sea: 1 },
    plants: 'woods',
    vegetation: 35,
    ground: [{ terrain: Rough, share: 0.05 }],
    settlements: EVERY,
  },
  airless: {
    landforms: {
      crater_field: 50,
      plain: 15,
      hills: 15,
      mountains: 10,
      canyon: 10,
      mountain_side: 5,
      mountain_climb: 1,
    },
    waters: { none: 1 },
    plants: 'none',
    vegetation: 0,
    ground: [{ terrain: Rough, share: 0.2 }],
    settlements: SEALED,
  },
  toxic: {
    landforms: {
      plain: 30,
      hills: 25,
      mountains: 15,
      canyon: 15,
      crater_field: 15,
      mountain_side: 10,
      mountain_climb: 1,
      coast: 1,
    },
    waters: { none: 60, lake: 15, river: 10, dry_bed: 15, sea: 1 },
    plants: 'none',
    vegetation: 0,
    ground: [
      { terrain: Rough, share: 0.18 },
      { terrain: Mud, share: 0.06 },
    ],
    settlements: SEALED,
  },
  volcanic: {
    landforms: {
      mountains: 50,
      mountain_side: 30,
      mountain_climb: 1,
      hills: 30,
      valley: 10,
      crater_field: 10,
      islands: 1,
    },
    waters: { none: 80, lake: 10, river: 10, sea: 1 },
    plants: 'woods',
    vegetation: 5,
    ground: [
      { terrain: Rough, share: 0.35 },
      { terrain: Rubble, share: 0.05 },
    ],
    settlements: ['none', 'outpost', 'village', 'industrial'],
  },
};

/**
 * °C and moisture (percent) of a chosen climate where there is no planet, both
 * ends included. They are the values at which a planet's draw gives it, cut to
 * what a battle is likely to meet.
 */
export const CHOSEN: Readonly<
  Record<
    SiteClimate,
    {
      readonly celsius: readonly [number, number];
      readonly moisture: readonly [number, number];
    }
  >
> = {
  scorched: { celsius: [51, 130], moisture: [0, 100] },
  frozen: { celsius: [-43, -6], moisture: [0, 100] },
  cold: { celsius: [-5, 4], moisture: [0, 100] },
  desert: { celsius: [18, 45], moisture: [0, 19] },
  dry: { celsius: [5, 45], moisture: [20, 34] },
  tropical: { celsius: [25, 40], moisture: [50, 100] },
  wet: { celsius: [5, 24], moisture: [70, 100] },
  temperate: { celsius: [5, 24], moisture: [35, 69] },
  airless: { celsius: [11, 55], moisture: [0, 0] },
  toxic: { celsius: [11, 55], moisture: [0, 100] },
  volcanic: { celsius: [11, 55], moisture: [0, 100] },
};

/** The climates a temperature and moisture can give, the first that fits first. */
export const DRAWN: readonly SiteClimate[] = [
  'scorched',
  'frozen',
  'cold',
  'desert',
  'dry',
  'tropical',
  'wet',
  'temperate',
];

/** Offsets: MekHQ LatitudeBand.java:46-52. Weights: ours, since battles are fought where people live; MekHQ draws 1, 2, 2, 2. */
export const BANDS: Readonly<
  Record<Latitude, { readonly weight: number; readonly celsius: number }>
> = {
  equatorial: { weight: 2, celsius: 0 },
  tropical: { weight: 3, celsius: -8 },
  temperate: { weight: 4, celsius: -20 },
  polar: { weight: 1, celsius: -40 },
};

/** Relief of each landform, percent, before a draw of up to 10 either way. */
export const RELIEF: Readonly<Record<Landform, number>> = {
  plain: 12,
  hills: 42,
  valley: 60,
  canyon: 70,
  mountains: 85,
  coast: 25,
  islands: 35,
  crater_field: 35,
  mountain_side: 50,
  mountain_climb: 70,
};

/** How often each settlement comes where it may come. */
export const SETTLEMENT_WEIGHTS: Readonly<Record<Settlement, number>> = {
  none: 30,
  outpost: 6,
  farmland: 20,
  village: 16,
  town: 14,
  city: 7,
  industrial: 5,
  spaceport: 2,
};

/** Quartiles of the 3,178 temperatures and 3,175 water shares recorded for main planets, ends at 1 and 99 percent. */
export const USUAL_CELSIUS = [11, 26, 32, 36, 55];
export const USUAL_WATER = [13, 35, 44, 57, 96];
/** Settled places that are no ground: the battle is on a moon or rock nearby. */
export const NO_GROUND: readonly (string | undefined)[] = [
  'gas_giant',
  'ice_giant',
  'belt',
];
