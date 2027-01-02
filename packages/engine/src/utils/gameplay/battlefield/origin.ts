/** Where the hexes of a stored board came from, and when that may be said. */
import { z } from 'zod';

import type {
  IBattlefield,
  IBattlefieldOrigin,
  IBattlefieldRecipe,
} from '@/types/battlefield/Battlefield';
import type { IImportedBoard, IMapConfiguration } from '@/types/encounter';

import { sha256Sync, toCanonicalJson } from '@/utils/events/hashUtils';
import { sizeOf, storedSize } from '@/utils/gameplay/boardShape';

import { asImportedBoard } from './asBoard';
import { GENERATOR_VERSION } from './generate';
import { battlefieldRecipeSchema } from './recipe';

/** What makes a stored board the map it is. */
type MapBoard = Pick<IImportedBoard, 'radius' | 'halfWidth' | 'hexes'>;

/** The name a generated map's board is stored under. */
export const generatedMapName = (seed: number): string =>
  `Generated Map ${seed}`;

/**
 * Eight hex digits over the size and the hexes, taken sorted by q, then r,
 * their features by type, so that neither order nor JSON key order counts.
 */
export function hashHexes(board: MapBoard): string {
  const sorted = [...board.hexes]
    .sort(
      (a, b) =>
        a.coordinate.q - b.coordinate.q || a.coordinate.r - b.coordinate.r,
    )
    .map((hex) => ({
      ...hex,
      features: [...hex.features].sort((a, b) => a.type.localeCompare(b.type)),
    }));
  return sha256Sync(
    toCanonicalJson({ ...storedSize(board), hexes: sorted }),
  ).slice(0, 8);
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
    sizeOf(recipe),
    generatedMapName(recipe.seed),
  );
  return { board, origin: { recipe, hexesHash: hashHexes(board) } };
}

/**
 * A recipe of any positive generator version, so that a saved map keeps its
 * label after the generator changes. Its other fields must be a recipe's of
 * today; `battlefieldRecipeSchema` alone would refuse every other version. None
 * has works: a map made anew for other start rows would lose them.
 */
const savedRecipeSchema = z.custom<IBattlefieldRecipe>((value) => {
  const recipe = value as Partial<IBattlefieldRecipe> | null | undefined;
  const version = recipe?.generatorVersion;
  return (
    Number.isInteger(version) &&
    version! > 0 &&
    !recipe?.works &&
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
 * size than `board`, or `board` has other hexes.
 */
export function originOf(
  board: MapBoard,
  origin: unknown,
): IBattlefieldOrigin | undefined {
  const { data } = battlefieldOriginSchema.safeParse(origin);
  return data &&
    data.recipe.radius === board.radius &&
    data.recipe.halfWidth === board.halfWidth &&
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
