/** What a stored sandbox setup must look like before a battle is made of it. */
import { z } from 'zod';

import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import { TerrainPreset } from '@/types/encounter';
import {
  battleSeedSchema,
  mapNumberSchema,
} from '@/types/gameplay/BattleLimits';
import { battlefieldRecipeSchema } from '@/utils/gameplay/battlefield/recipe';
import { importedBoardSchema } from '@/utils/gameplay/importedBoard';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

/** Up to four units, none with a pilot, and no fewer than `fewest`. */
const sideSchema = (fewest: number) =>
  z
    .array(
      z.strictObject({
        unitId: z.string().min(1),
        designation: z.string(),
        tonnage: z.number(),
        bv: z.number(),
        pilot: z.null(),
      }),
    )
    .min(fewest)
    .max(4);

const setupSchema = (fewest: number): z.ZodType<ISandboxSetup> =>
  z.strictObject({
    version: z.literal(1),
    player: sideSchema(fewest),
    opponent: sideSchema(fewest),
    map: z.discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('preset'),
        terrain: z.enum(TerrainPreset),
        radius: z.literal([...SUPPORTED_MAP_RADII]),
        mapNumber: mapNumberSchema.optional(),
      }),
      z.strictObject({ kind: z.literal('board'), board: importedBoardSchema }),
      z.strictObject({
        kind: z.literal('generated'),
        recipe: battlefieldRecipeSchema,
      }),
    ]),
    seed: battleSeedSchema,
    resets: z
      .strictObject({
        unitLost: z.enum(['nothing', 'restart']),
        eachTurn: z.strictObject({
          damage: z.boolean(),
          heat: z.boolean(),
          ammo: z.boolean(),
        }),
      })
      .optional(),
  });

/** A setup a battle can be made of: both sides have a unit. */
export const sandboxSetupSchema = setupSchema(1);
/** A setup still being chosen, where a side may be empty. */
export const sandboxDraftSchema = setupSchema(0);
