/** A recipe as a short text a player can copy, and back. */
import { z } from 'zod';

import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';

import {
  type ISiteProfile,
  type Landform,
  type Settlement,
  type SiteWater,
  BUILDING_STYLES,
  LANDFORMS,
  LATITUDES,
  SETTLEMENTS,
  SITE_CLIMATES,
  SITE_WATERS,
  VALUE_SOURCES,
} from '@/types/battlefield/SiteProfile';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { GENERATOR_VERSION } from './generate';
import { LEAST_RADIUS, TOO_SMALL, TRIAL_SITES } from './trialSites';

const share = z.number().min(0).max(1);

/** The terrain a code may ask to be laid on the ground. */
const COVER_TERRAIN = [
  TerrainType.Rough,
  TerrainType.Rubble,
  TerrainType.Sand,
  TerrainType.Mud,
  TerrainType.Snow,
  TerrainType.Swamp,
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
  settlement: z.enum(SETTLEMENTS),
  style: z.enum(BUILDING_STYLES),
  airless: z.boolean(),
};

export const battlefieldRecipeSchema: z.ZodType<IBattlefieldRecipe> =
  z.strictObject({
    site: z.strictObject({
      version: z.literal(1),
      ...siteValues,
      sources: z.partialRecord(
        z.enum(Object.keys(siteValues) as (keyof typeof siteValues)[]),
        z.enum(VALUE_SOURCES),
      ),
    }),
    seed: z.number().int().min(0).max(0xffffffff),
    radius: z.literal([...SUPPORTED_MAP_RADII]),
    generatorVersion: z.literal(GENERATOR_VERSION),
  });

const PREFIX = 'mekmap1-';
const NOT_A_CODE =
  'This is not a complete map code. Paste all of it, from mekmap1- on.';
const OTHER_VERSION =
  'This map code was made by another version of the map generator. It cannot be drawn here.';

const LANDFORM_WORDS: Record<Landform, string> = {
  plain: 'a plain',
  hills: 'hills',
  mountains: 'mountains',
  valley: 'a valley',
  canyon: 'a canyon',
  coast: 'a coast',
  islands: 'islands',
  crater_field: 'a crater field',
};
const WATER_WORDS: Record<SiteWater, string> = {
  none: 'without water',
  dry_bed: 'with a dry bed',
  lake: 'with a lake',
  river: 'with a river',
  sea: 'with a sea',
  frozen_lake: 'with a frozen lake',
  frozen_river: 'with a frozen river',
  frozen_sea: 'with a frozen sea',
};
const SETTLEMENT_WORDS: Record<Settlement, string> = {
  none: 'no settlement',
  outpost: 'an outpost',
  farmland: 'farmland',
  village: 'a village',
  town: 'a town',
  city: 'a city',
  industrial: 'an industrial area',
  spaceport: 'a spaceport',
};

/**
 * Why a site cannot be made, or nothing: its landform with its water, and its
 * settlement, must be a pair that `TRIAL_SITES` offers.
 */
export function siteRefusal({
  landform,
  water,
  settlement,
}: ISiteProfile): string | undefined {
  const offered = TRIAL_SITES[landform]?.[water];
  const asked = !offered
    ? `${LANDFORM_WORDS[landform]} ${WATER_WORDS[water]}`
    : settlement !== offered.settlement
      ? SETTLEMENT_WORDS[settlement]
      : undefined;
  return asked && `This map code asks for ${asked}, which cannot be made yet.`;
}

/** For JSON: the keys of every object in the recipe by name, lists as they are. */
const keysByName = (key: string, value: unknown): unknown =>
  key !== '' &&
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
      )
    : value;

/** `mekmap1-` and base64url of the recipe's JSON, its keys in a fixed order. */
export function recipeText({
  site,
  seed,
  radius,
  generatorVersion,
}: IBattlefieldRecipe): string {
  const json = JSON.stringify(
    { site, seed, radius, generatorVersion },
    keysByName,
  );
  const bytes = String.fromCharCode(...new TextEncoder().encode(json));
  return `${PREFIX}${btoa(bytes).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}`;
}

/** The value in a map code, or nothing where the text is none. */
function decoded(text: string): unknown {
  if (!text.startsWith(PREFIX)) return undefined;
  const base64 = text
    .slice(PREFIX.length)
    .replaceAll('-', '+')
    .replaceAll('_', '/');
  try {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    // Not base64, or not JSON.
    return undefined;
  }
}

/** The recipe of a map code, or a sentence that says why it cannot be used. */
export function readRecipe(
  text: string,
): { readonly recipe: IBattlefieldRecipe } | { readonly error: string } {
  const value = decoded(text.trim());
  const version = (value as { generatorVersion?: unknown } | null | undefined)
    ?.generatorVersion;
  // Another version may have other fields, so this is asked first.
  if (typeof version === 'number' && version !== GENERATOR_VERSION)
    return { error: OTHER_VERSION };
  const parsed = battlefieldRecipeSchema.safeParse(value);
  if (!parsed.success) return { error: NOT_A_CODE };
  const { site, radius } = parsed.data;
  const refusal =
    siteRefusal(site) ??
    (radius < (LEAST_RADIUS[site.landform] ?? 0)
      ? TOO_SMALL[site.landform]
      : undefined);
  return refusal ? { error: refusal } : { recipe: parsed.data };
}
