/** What a stored sandbox setup must look like before a battle is made of it. */
import { z } from 'zod';

import type { IMapPlace } from '@/types/battlefield/MapChoice';
import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import {
  CANYON_FLOORS,
  CANYON_RUNS,
  CLIMB_HEIGHTS,
  CLIMB_ROADS,
  MAP_ENDS,
  MOUNTAIN_FLANKS,
} from '@/types/battlefield/SiteProfile';
import { TerrainPreset } from '@/types/encounter';
import {
  battleSeedSchema,
  mapNumberSchema,
} from '@/types/gameplay/BattleLimits';
import { SITE_LEVELS } from '@/utils/gameplay/battlefield/levels';
import {
  battlefieldRecipeSchema,
  worksRequestSchema,
} from '@/utils/gameplay/battlefield/recipe';
import { importedBoardSchema } from '@/utils/gameplay/importedBoard';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

/** Whether a battle can be made of a setup: both sides have a unit. */
export function hasBothSides(setup: {
  readonly player: readonly unknown[];
  readonly opponent: readonly unknown[];
}): boolean {
  return setup.player.length > 0 && setup.opponent.length > 0;
}

/** The planet and the day a map was chosen on. */
export const mapPlaceSchema: z.ZodType<IMapPlace> = z.strictObject({
  system: z.string().min(1),
  date: z.iso.date(),
});

/** Up to four units, none with a pilot. */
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
  .max(4);

/** A setup still being chosen, where a side may be empty. */
export const sandboxDraftSchema: z.ZodType<ISandboxSetup> = z.strictObject({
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
    z.strictObject({ kind: z.literal('river-tunnel') }),
    z.strictObject({
      kind: z.literal('generated'),
      recipe: battlefieldRecipeSchema,
      place: mapPlaceSchema.optional(),
      levels: z
        .strictObject({
          woods: z.enum(SITE_LEVELS),
          hills: z.enum(SITE_LEVELS),
          mountainOn: z.enum(MOUNTAIN_FLANKS).optional(),
          canyonRuns: z.enum(CANYON_RUNS).optional(),
          canyonFloor: z.enum(CANYON_FLOORS).optional(),
          high: z.enum(MAP_ENDS).optional(),
          climbHeight: z.enum(CLIMB_HEIGHTS).optional(),
          climbRoad: z.enum(CLIMB_ROADS).optional(),
        })
        .optional(),
      works: worksRequestSchema.optional(),
    }),
  ]),
  seed: battleSeedSchema,
  resets: z
    .strictObject({
      unitLost: z.enum(['nothing', 'respawn', 'restart']),
      eachTurn: z.strictObject({
        damage: z.boolean(),
        heat: z.boolean(),
        ammo: z.boolean(),
      }),
    })
    .optional(),
  finishCrippled: z.boolean().optional(),
  recent: z.array(z.string().min(1)).max(8).optional(),
});
/** A setup a battle can be made of. */
export const sandboxSetupSchema = sandboxDraftSchema.refine(hasBothSides);
