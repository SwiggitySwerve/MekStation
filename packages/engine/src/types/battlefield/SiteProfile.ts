/** What the battlefield generator knows about a place. */
import type { TerrainType } from '@/types/gameplay/TerrainTypes';

export const SITE_CLIMATES = [
  'temperate',
  'wet',
  'tropical',
  'dry',
  'desert',
  'scorched',
  'cold',
  'frozen',
  'airless',
  'toxic',
  'volcanic',
] as const;
export type SiteClimate = (typeof SITE_CLIMATES)[number];

export const LANDFORMS = [
  'plain',
  'hills',
  'mountains',
  'valley',
  'canyon',
  'coast',
  'islands',
  'crater_field',
  'mountain_side',
] as const;
export type Landform = (typeof LANDFORMS)[number];

/** The flank a mountain side stands on, as the player in the south looks north. */
export const MOUNTAIN_FLANKS = ['left', 'right'] as const;
export type MountainFlank = (typeof MOUNTAIN_FLANKS)[number];

/**
 * How the canyon of a long or wide map runs: from one force to the other, or
 * between them.
 */
export const CANYON_RUNS = ['along', 'across'] as const;
export type CanyonRuns = (typeof CANYON_RUNS)[number];
export const CANYON_FLOORS = ['narrow', 'wide'] as const;
export type CanyonFloor = (typeof CANYON_FLOORS)[number];

export const SITE_WATERS = [
  'none',
  'dry_bed',
  'lake',
  'river',
  'sea',
  'frozen_lake',
  'frozen_river',
  'frozen_sea',
] as const;
export type SiteWater = (typeof SITE_WATERS)[number];

export const SETTLEMENTS = [
  'none',
  'outpost',
  'farmland',
  'village',
  'town',
  'city',
  'industrial',
  'spaceport',
] as const;
export type Settlement = (typeof SETTLEMENTS)[number];

/** Which building shapes a settlement uses. */
export const BUILDING_STYLES = ['open', 'dry', 'frozen', 'sealed'] as const;
export type BuildingStyle = (typeof BUILDING_STYLES)[number];

export const LATITUDES = [
  'equatorial',
  'tropical',
  'temperate',
  'polar',
] as const;
export type Latitude = (typeof LATITUDES)[number];

/**
 * Where a value comes from. `planet_unpublished`: MegaMek's data has it, but
 * names no published book. `assumed`: a usual value, neither recorded nor drawn.
 */
export const VALUE_SOURCES = [
  'planet',
  'planet_unpublished',
  'choice',
  'drawn',
  'assumed',
] as const;
export type ValueSource = (typeof VALUE_SOURCES)[number];

export interface IGroundCover {
  readonly terrain: TerrainType;
  /** Share of the dry hexes, 0 to 1. */
  readonly share: number;
  /** 2 is deep snow. Absent: 1. */
  readonly level?: 1 | 2;
}

/**
 * Everything the generator needs to know about a place. Only what a single
 * landform has is optional, so that the codes of the others stay as they were.
 */
export interface ISiteProfile {
  readonly version: 1;
  readonly climate: SiteClimate;
  readonly latitude: Latitude;
  /** Ordinary temperature at the site. Becomes hot or cold only for a battle. */
  readonly celsius: number;
  readonly landform: Landform;
  readonly water: SiteWater;
  /** 0 flat to 1 steep. */
  readonly relief: number;
  /** 0 to 1. Wet ground and trees away from the water. */
  readonly moisture: number;
  /** What grows. `none` whenever `vegetation` is 0. */
  readonly plants: 'none' | 'woods' | 'jungle';
  /** Share of the dry hexes to give trees, 0 to 1. */
  readonly vegetation: number;
  readonly groundCover: readonly IGroundCover[];
  /** Of a mountain side only. Absent: either, drawn with the map. */
  readonly mountainOn?: MountainFlank;
  /** Of a canyon on a rectangle only. Absent: as its shape has it. */
  readonly canyonRuns?: CanyonRuns;
  /** Of a canyon on a rectangle only. Absent: narrow. */
  readonly canyonFloor?: CanyonFloor;
  readonly settlement: Settlement;
  readonly style: BuildingStyle;
  /** Airless ground: no plants and no open water, whatever the climate says. */
  readonly airless: boolean;
  /** For the screens. The generator never reads it. */
  readonly sources: Readonly<Partial<Record<SiteValue, ValueSource>>>;
}

export type SiteValue = Exclude<keyof ISiteProfile, 'version' | 'sources'>;
