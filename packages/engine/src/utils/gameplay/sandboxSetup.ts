/** What a stored sandbox setup must look like before a battle is made of it. */
import { z } from 'zod';

import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import { TerrainPreset } from '@/types/encounter';
import {
  battleSeedSchema,
  mapNumberSchema,
} from '@/types/gameplay/BattleLimits';
import { importedBoardSchema } from '@/utils/gameplay/importedBoard';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

/** One to four units, none with a pilot. */
const sideSchema = z
  .array(
    z.strictObject({
      unitId: z.string().min(1),
      designation: z.string(),
      tonnage: z.number(),
      bv: z.number(),
      pilot: z.null(),
    }),
  )
  .min(1)
  .max(4);

export const sandboxSetupSchema: z.ZodType<ISandboxSetup> = z.strictObject({
  version: z.literal(1),
  player: sideSchema,
  opponent: sideSchema,
  map: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('preset'),
      terrain: z.enum(TerrainPreset),
      radius: z.literal([...SUPPORTED_MAP_RADII]),
      mapNumber: mapNumberSchema.optional(),
    }),
    z.strictObject({ kind: z.literal('board'), board: importedBoardSchema }),
  ]),
  seed: battleSeedSchema,
});
