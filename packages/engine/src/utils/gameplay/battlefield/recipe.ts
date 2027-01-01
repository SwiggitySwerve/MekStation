/** A recipe as a short text a player can copy, and back. */
import { z } from 'zod';

import type {
  BattlefieldRadius,
  IBattlefieldRecipe,
  IBattlefieldRequest,
  IBattlefieldSize,
} from '@/types/battlefield/Battlefield';

import {
  type ISiteProfile,
  BUILDING_STYLES,
  LANDFORMS,
  LATITUDES,
  MOUNTAIN_FLANKS,
  SETTLEMENTS,
  SITE_CLIMATES,
  SITE_WATERS,
  VALUE_SOURCES,
} from '@/types/battlefield/SiteProfile';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { sizeOf, storedSize } from '@/utils/gameplay/boardShape';
import { isOfferedSize } from '@/utils/gameplay/mapRadii';

import { GENERATOR_VERSION } from './generate';
import { canMake, sizeRefusal } from './pairs';
import {
  LANDFORM_WORDS,
  SETTLEMENT_WORDS,
  WATER_WORDS,
  some,
} from './siteWords';

const share = z.number().min(0).max(1);

/** The terrain a code may ask to be laid on the ground. */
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
  settlement: z.enum(SETTLEMENTS),
  style: z.enum(BUILDING_STYLES),
  airless: z.boolean(),
};

export const battlefieldRecipeSchema: z.ZodType<IBattlefieldRecipe> = z
  .strictObject({
    site: z.strictObject({
      version: z.literal(1),
      ...siteValues,
      sources: z.partialRecord(
        z.enum(Object.keys(siteValues) as (keyof typeof siteValues)[]),
        z.enum(VALUE_SOURCES),
      ),
    }),
    seed: z.number().int().min(0).max(0xffffffff),
    radius: z.custom<BattlefieldRadius>(Number.isInteger),
    halfWidth: z.number().optional(),
    generatorVersion: z.literal(GENERATOR_VERSION),
  })
  .refine((recipe) => isOfferedSize(sizeOf(recipe)))
  .refine(
    ({ site }) =>
      site.mountainOn === undefined || site.landform === 'mountain_side',
  );

const PREFIX = 'mekmap1-';
const NOT_A_CODE =
  'This is not a complete map code. Paste all of it, from mekmap1- on.';
const OTHER_VERSION =
  'This map code was made by another version of the map generator. It cannot be drawn here.';

/**
 * Why a site cannot be made, or nothing: `canMake` says which landform, water
 * and settlement go together.
 */
export function siteRefusal({
  landform,
  water,
  settlement,
}: ISiteProfile): string | undefined {
  const asked = !canMake(landform, water)
    ? `${some(LANDFORM_WORDS[landform])} ${water === 'none' ? 'without water' : `with ${some(WATER_WORDS[water])}`}`
    : !canMake(landform, water, settlement)
      ? settlement === 'none'
        ? 'no settlement'
        : some(SETTLEMENT_WORDS[settlement])
      : undefined;
  return asked && `This map code asks for ${asked}, which cannot be made yet.`;
}

/** The same map at another size: both numbers of the old one are replaced. */
export function withSize<T extends IBattlefieldRequest>(
  request: T,
  size: IBattlefieldSize,
): T {
  const { halfWidth: _old, ...rest } = request;
  return { ...rest, ...storedSize(size) } as T;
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
  halfWidth,
  generatorVersion,
}: IBattlefieldRecipe): string {
  const json = JSON.stringify(
    // JSON leaves out the half width a hexagon does not have.
    { site, seed, radius, halfWidth, generatorVersion },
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
  const { site } = parsed.data;
  const refusal = siteRefusal(site) ?? sizeRefusal(sizeOf(parsed.data), site);
  return refusal ? { error: refusal } : { recipe: parsed.data };
}
