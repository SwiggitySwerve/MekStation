/**
 * Reads a stored site. It imports no part of the generator, because every
 * saved campaign is read with it.
 */
import { z } from 'zod';

import type { IBattleSite } from '@/types/campaign/ContractBattle';

import {
  type ISiteProfile,
  BUILDING_STYLES,
  CANYON_FLOORS,
  CANYON_RUNS,
  CLIMB_HEIGHTS,
  CLIMB_ROADS,
  LANDFORMS,
  LATITUDES,
  MAP_ENDS,
  MOUNTAIN_FLANKS,
  SETTLEMENTS,
  SITE_CLIMATES,
  SITE_WATERS,
  VALUE_SOURCES,
} from '@/types/battlefield/SiteProfile';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

const share = z.number().min(0).max(1);

/** The terrain a stored site may ask to be laid on the ground. */
const COVER_TERRAIN = [
  TerrainType.Rough,
  TerrainType.Rubble,
  TerrainType.Sand,
  TerrainType.Mud,
  TerrainType.Snow,
  TerrainType.Swamp,
  TerrainType.Ice,
] as const;

const siteValues = {
  climate: z.enum(SITE_CLIMATES),
  latitude: z.enum(LATITUDES),
  celsius: z.number(),
  landform: z.enum(LANDFORMS),
  water: z.enum(SITE_WATERS),
  relief: share,
  moisture: share,
  plants: z.enum(['none', 'woods', 'jungle']),
  vegetation: share,
  groundCover: z
    .array(
      z.strictObject({
        terrain: z.enum(COVER_TERRAIN),
        share,
        level: z.literal([1, 2]).optional(),
      }),
    )
    .max(20),
  mountainOn: z.enum(MOUNTAIN_FLANKS).optional(),
  canyonRuns: z.enum(CANYON_RUNS).optional(),
  canyonFloor: z.enum(CANYON_FLOORS).optional(),
  high: z.enum(MAP_ENDS).optional(),
  climbHeight: z.enum(CLIMB_HEIGHTS).optional(),
  climbRoad: z.enum(CLIMB_ROADS).optional(),
  settlement: z.enum(SETTLEMENTS),
  style: z.enum(BUILDING_STYLES),
  airless: z.boolean(),
};

/**
 * A rule of a site or a recipe that a map code may break though it is whole.
 * `readRecipe` shows the player the sentence.
 */
export const toldAs = (error: string) => ({ error, params: { told: true } });

export const siteProfileSchema: z.ZodType<ISiteProfile> = z
  .strictObject({
    version: z.literal(1),
    ...siteValues,
    sources: z.partialRecord(
      z.enum(Object.keys(siteValues) as (keyof typeof siteValues)[]),
      z.enum(VALUE_SOURCES),
    ),
  })
  // Only a mountain side has a flank to name.
  .refine(
    ({ mountainOn, landform }) =>
      mountainOn === undefined || landform === 'mountain_side',
  )
  // And only a canyon a way to run and a floor; `recipe.ts` asks its board.
  .refine(
    ({ canyonRuns, canyonFloor, landform }) =>
      (canyonRuns === undefined && canyonFloor === undefined) ||
      landform === 'canyon',
    toldAs(
      'Only a canyon has a direction and a floor to choose. This map code asks for them on another landform.',
    ),
  )
  // And only a climb a top at one end, a height and a road.
  .refine(
    ({ high, climbHeight, climbRoad, landform }) =>
      (high ?? climbHeight ?? climbRoad) === undefined ||
      landform === 'mountain_climb',
    toldAs(
      'Only a mountain climb has a top, a height and a road to choose. This map code asks for them on another landform.',
    ),
  );

/** The map number: an unsigned 32-bit integer. */
export const mapSeedSchema = z.number().int().min(0).max(0xffffffff);

/** The site of a contract battle, drawn by any version of the generator. */
export const battleSiteSchema: z.ZodType<IBattleSite> = z.strictObject({
  profile: siteProfileSchema,
  seed: mapSeedSchema,
  siteNumber: z.number().int().min(0),
  generatorVersion: z.number().int().min(1),
});
