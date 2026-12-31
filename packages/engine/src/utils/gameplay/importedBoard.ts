/**
 * The check on a board an encounter or a hosted match carries. The browser
 * builds it from a file, so the server reads it with this before it stores or
 * uses it.
 */
import { z } from 'zod';

import type { IImportedBoard } from '@/types/encounter';

import { hexTerrainSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';
import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';

export const BOARD_NAME_LIMIT = 100;
export const BOARD_SIDE_LIMIT = 1000;
const HEIGHT_LIMIT = 100;

const height = z.number().int().min(-HEIGHT_LIMIT).max(HEIGHT_LIMIT);
const count = z.number().int().min(0);
const side = z.number().int().min(1).max(BOARD_SIDE_LIMIT);
const names = z.array(z.string().max(BOARD_NAME_LIMIT)).max(50);

const boardHexSchema = hexTerrainSchema.extend({
  elevation: height,
  features: z
    .array(
      hexTerrainSchema.shape.features.element.extend({
        level: z.number().min(0).max(HEIGHT_LIMIT),
        buildingId: z.string().max(BOARD_NAME_LIMIT).optional(),
        fuelTankId: z.string().max(BOARD_NAME_LIMIT).optional(),
        fuelTankMagnitude: count.max(BOARD_SIDE_LIMIT).optional(),
        cliffTopExits: z
          .array(z.number().int().min(0).max(5))
          .max(6)
          .optional(),
      }),
    )
    .max(20),
});

export const importedBoardSchema: z.ZodType<IImportedBoard> = z
  .strictObject({
    name: z.string().min(1).max(BOARD_NAME_LIMIT),
    radius: z.literal([...SUPPORTED_MAP_RADII]),
    halfWidth: z.never(SANDBOX_ONLY).optional(),
    width: side,
    height: side,
    hexesOutside: count,
    hexes: z
      .array(boardHexSchema)
      .max(3 * 17 * 18 + 1, 'the board has too many hexes'),
    leftOut: names,
    simplified: names,
  })
  .refine(
    ({ radius, hexes }) =>
      hexes.every(
        ({ coordinate }) =>
          Number.isInteger(coordinate.q) &&
          Number.isInteger(coordinate.r) &&
          hexDistance(coordinate, { q: 0, r: 0 }) <= radius,
      ),
    { message: 'a hex lies outside the map', path: ['hexes'] },
  );

/** Why `board` cannot be used, or undefined when it can. */
export function importedBoardError(board: unknown): string | undefined {
  const issues = importedBoardSchema.safeParse(board).error?.issues;
  // Said before anything else a rectangle has that a hexagon may not.
  if (issues?.some(({ path }) => path[0] === 'halfWidth')) return SANDBOX_ONLY;
  const issue = issues?.[0];
  return (
    issue &&
    `The board cannot be used (${issue.path.join('.') || 'board'}: ${issue.message}).`
  );
}

/**
 * What a player is told of a stored board that cannot be read. The reason
 * `importedBoardError` gives is for the log.
 */
export const UNREADABLE_BOARD =
  "This version of MekStation cannot read this encounter's map. Choose another terrain or load another board.";

/** A launch refused because the encounter's stored board cannot be used. */
export class UnusableBoardError extends Error {}

/**
 * Throws what was said of an unreadable stored board, and for a rectangle.
 * Every route that starts a battle from an encounter calls this: without its
 * board the encounter would be fought on open ground, and without its half
 * width on a hexagon.
 */
export function assertUsableBoard({
  board,
  boardError,
}: {
  readonly board?: Pick<IImportedBoard, 'halfWidth'> | null;
  readonly boardError?: string;
}): void {
  if (boardError) throw new UnusableBoardError(boardError);
  if (board?.halfWidth !== undefined)
    throw new UnusableBoardError(SANDBOX_ONLY);
}
