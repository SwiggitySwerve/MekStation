/** Where the hexes of a stored board came from, and when that may be said. */
import { z } from 'zod';

import type {
  IBattlefield,
  IBattlefieldOrigin,
  IBattlefieldRecipe,
} from '@/types/battlefield/Battlefield';
import type { IImportedBoard, IMapConfiguration } from '@/types/encounter';

import { sha256Sync, toCanonicalJson } from '@/utils/events/hashUtils';

import { asImportedBoard } from './asBoard';
import { GENERATOR_VERSION } from './generate';
import { battlefieldRecipeSchema } from './recipe';

/** The name a generated map's board is stored under. */
export const generatedMapName = (seed: number): string =>
  `Generated Map ${seed}`;

/**
 * Eight hex digits over the radius and the hexes, taken sorted by q, then r,
 * their features by type, so that neither order nor JSON key order counts.
 */
export function hashHexes({
  radius,
  hexes,
}: Pick<IImportedBoard, 'radius' | 'hexes'>): string {
  const sorted = [...hexes]
    .sort(
      (a, b) =>
        a.coordinate.q - b.coordinate.q || a.coordinate.r - b.coordinate.r,
    )
    .map((hex) => ({
      ...hex,
      features: [...hex.features].sort((a, b) => a.type.localeCompare(b.type)),
    }));
  return sha256Sync(toCanonicalJson({ radius, hexes: sorted })).slice(0, 8);
}

export interface IStoredMap {
  readonly board: IImportedBoard;
  readonly origin: IBattlefieldOrigin;
}

/** A generated map as an encounter stores it. */
export function storedMapOf({
  recipe,
  hexes,
}: Pick<IBattlefield, 'recipe' | 'hexes'>): IStoredMap {
  const board = asImportedBoard(
    hexes,
    recipe.radius,
    generatedMapName(recipe.seed),
  );
  return { board, origin: { recipe, hexesHash: hashHexes(board) } };
}

/**
 * A recipe of any positive generator version, so that a saved map keeps its
 * label after the generator changes. Its other fields must be a recipe's of
 * today; `battlefieldRecipeSchema` alone would refuse every other version.
 */
const savedRecipeSchema = z.custom<IBattlefieldRecipe>((value) => {
  const recipe = value as Partial<IBattlefieldRecipe> | null | undefined;
  const version = recipe?.generatorVersion;
  return (
    Number.isInteger(version) &&
    version! > 0 &&
    battlefieldRecipeSchema.safeParse({
      ...recipe,
      generatorVersion: GENERATOR_VERSION,
    }).success
  );
});

export const battlefieldOriginSchema: z.ZodType<IBattlefieldOrigin> =
  z.strictObject({
    recipe: savedRecipeSchema,
    hexesHash: z.string().regex(/^[0-9a-f]{8}$/),
  });

/**
 * `origin`, or nothing where it cannot be read, its recipe is for another
 * radius than `board`, or `board` has other hexes.
 */
export function originOf(
  board: Pick<IImportedBoard, 'radius' | 'hexes'>,
  origin: unknown,
): IBattlefieldOrigin | undefined {
  const { data } = battlefieldOriginSchema.safeParse(origin);
  return data &&
    data.recipe.radius === board.radius &&
    data.hexesHash === hashHexes(board)
    ? data
    : undefined;
}

/**
 * Whether a battle with these map settings is on a generated map: its board
 * still has the hexes of its origin. Such a battle starts its units on dry,
 * open ground (`preferOpenStarts`); a preset or loaded board does not.
 */
export const isGeneratedBoard = ({
  board,
  origin,
}: Pick<IMapConfiguration, 'board' | 'origin'>): boolean =>
  !!board && !!origin && originOf(board, origin) !== undefined;
