/** A recipe as a short text a player can copy, and back. */
import { z } from 'zod';

import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import {
  type BattlefieldRadius,
  type IBattlefieldRecipe,
  type IBattlefieldRequest,
  type IBattlefieldSize,
  type IWorksRequest,
  WORKS_KINDS,
} from '@/types/battlefield/Battlefield';
import { sizeOf, storedSize } from '@/utils/gameplay/boardShape';
import { isOfferedSize } from '@/utils/gameplay/mapRadii';

import { GENERATOR_VERSION } from './generatorVersion';
import { canMake, canyonRunsOn, sizeRefusal, worksRefusal } from './pairs';
import { mapSeedSchema, siteProfileSchema, toldAs } from './siteSchema';
import {
  LANDFORM_WORDS,
  SETTLEMENT_WORDS,
  WATER_WORDS,
  some,
} from './siteWords';

export const worksRequestSchema: z.ZodType<IWorksRequest> = z.strictObject({
  kind: z.enum(WORKS_KINDS),
  holder: z.enum(['north', 'south']),
});

export const battlefieldRecipeSchema: z.ZodType<IBattlefieldRecipe> = z
  .strictObject({
    site: siteProfileSchema,
    seed: mapSeedSchema,
    radius: z.custom<BattlefieldRadius>(Number.isInteger),
    halfWidth: z.number().optional(),
    generatorVersion: z.literal(GENERATOR_VERSION),
    works: worksRequestSchema.optional(),
  })
  .refine((recipe) => isOfferedSize(sizeOf(recipe)))
  // A canyon on a hexagon has no such choice.
  .refine(
    ({ site, halfWidth }) =>
      halfWidth !== undefined ||
      (site.canyonRuns === undefined && site.canyonFloor === undefined),
    toldAs(
      'Only a canyon on a long or wide map has a direction and a floor to choose. This map code asks for them on a hexagon.',
    ),
  )
  // What is usual is left out, so that a map has one code.
  .refine(
    ({ site: { canyonRuns, canyonFloor }, ...size }) =>
      size.halfWidth === undefined ||
      (canyonFloor !== 'narrow' &&
        (canyonRuns === undefined ||
          canyonRuns !== canyonRunsOn(sizeOf(size)))),
    toldAs(
      'This map code names the usual direction or floor of its canyon. A code leaves out what is usual.',
    ),
  )
  .refine(
    ({ site: { high, climbHeight, climbRoad } }) =>
      high !== 'north' && climbHeight !== 'high' && climbRoad !== 'on',
    toldAs(
      'This map code names the usual side, height or road of its mountain climb. A code leaves out what is usual.',
    ),
  );

const PREFIX = 'mekmap1-';
const NOT_A_CODE =
  'This is not a complete map code. Paste all of it, from mekmap1- on.';
const OTHER_VERSION =
  'This map code was made by another version of the map generator. It cannot be drawn here.';

/**
 * What any battle but a sandbox's says of a map with works: nobody there would
 * be told who holds them, or that they were left out.
 */
export const WORKS_ELSEWHERE =
  'Ramparts can only be laid in the sandbox for now.';

/**
 * Why a site cannot be made at this size, or not with the works asked for, or
 * nothing: `canMake` says which landform, water and settlement go together,
 * `sizeRefusal` and `worksRefusal` on which boards.
 */
export function siteRefusal(
  site: ISiteProfile,
  request: IBattlefieldSize & Pick<IBattlefieldRequest, 'works'>,
): string | undefined {
  const { landform, water, settlement } = site;
  const size = sizeOf(request);
  const asked = !canMake(landform, water)
    ? `${some(LANDFORM_WORDS[landform])} ${water === 'none' ? 'without water' : `with ${some(WATER_WORDS[water])}`}`
    : !canMake(landform, water, settlement)
      ? settlement === 'none'
        ? 'no settlement'
        : `${some(SETTLEMENT_WORDS[settlement])} with ${some(LANDFORM_WORDS[landform])}`
      : undefined;
  return asked
    ? `This map code asks for ${asked}, which cannot be made yet.`
    : (sizeRefusal(size, site) ?? (request.works && worksRefusal(site, size)));
}

/**
 * The same map at another size: both numbers of the old one are replaced. A
 * canyon on a hexagon loses what only a rectangle can have.
 */
export function withSize<T extends IBattlefieldRequest>(
  request: T,
  size: IBattlefieldSize,
): T {
  const { halfWidth: _old, site, ...rest } = request;
  const { canyonRuns: _runs, canyonFloor: _floor, ...bare } = site;
  return {
    ...rest,
    site: size.halfWidth === undefined ? bare : site,
    ...storedSize(size),
  } as T;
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

/**
 * `mekmap1-` and base64url of the recipe's JSON, its keys in a fixed order.
 * Works are in it only where there are some.
 */
export function recipeText({
  site,
  seed,
  radius,
  halfWidth,
  generatorVersion,
  works,
}: IBattlefieldRecipe): string {
  const json = JSON.stringify(
    // JSON leaves out the half width a hexagon does not have.
    { site, seed, radius, halfWidth, generatorVersion, works },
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
  if (!parsed.success) {
    const { issues } = parsed.error;
    const isTold = issues.every(
      (issue) => issue.code === 'custom' && issue.params?.told,
    );
    return { error: isTold ? issues[0]!.message : NOT_A_CODE };
  }
  const { site } = parsed.data;
  const refusal = siteRefusal(site, parsed.data);
  return refusal ? { error: refusal } : { recipe: parsed.data };
}
