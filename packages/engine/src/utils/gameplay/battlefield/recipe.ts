/** A recipe as a short text a player can copy, and back. */
import { z } from 'zod';

import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { GENERATOR_VERSION } from './generatorVersion';
import { canMake, sizeRefusal } from './pairs';
import { mapSeedSchema, siteProfileSchema } from './siteSchema';
import {
  LANDFORM_WORDS,
  SETTLEMENT_WORDS,
  WATER_WORDS,
  some,
} from './siteWords';

export const battlefieldRecipeSchema: z.ZodType<IBattlefieldRecipe> =
  z.strictObject({
    site: siteProfileSchema,
    seed: mapSeedSchema,
    radius: z.literal([...SUPPORTED_MAP_RADII]),
    generatorVersion: z.literal(GENERATOR_VERSION),
  });

const PREFIX = 'mekmap1-';
const NOT_A_CODE =
  'This is not a complete map code. Paste all of it, from mekmap1- on.';
const OTHER_VERSION =
  'This map code was made by another version of the map generator. It cannot be drawn here.';

/**
 * Why a site cannot be made at this radius, or nothing: `canMake` says which
 * landform, water and settlement go together, `sizeRefusal` how small a map of
 * the landform and settlement may be.
 */
export function siteRefusal(
  { landform, water, settlement }: ISiteProfile,
  radius: number,
): string | undefined {
  const asked = !canMake(landform, water)
    ? `${some(LANDFORM_WORDS[landform])} ${water === 'none' ? 'without water' : `with ${some(WATER_WORDS[water])}`}`
    : !canMake(landform, water, settlement)
      ? settlement === 'none'
        ? 'no settlement'
        : `${some(SETTLEMENT_WORDS[settlement])} with ${some(LANDFORM_WORDS[landform])}`
      : undefined;
  return asked
    ? `This map code asks for ${asked}, which cannot be made yet.`
    : sizeRefusal(landform, radius, settlement);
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
  const refusal = siteRefusal(site, radius);
  return refusal ? { error: refusal } : { recipe: parsed.data };
}
