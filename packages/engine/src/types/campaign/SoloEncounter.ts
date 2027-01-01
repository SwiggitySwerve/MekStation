/**
 * Owner credentials travel separately. A request contains only identifiers,
 * reviewed evidence and an optimistic concurrency token.
 */
import { z } from 'zod';

import { environmentalConditionsSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import {
  CUSTOM_OBJECTIVE_MAX_LENGTH,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';
import {
  battleRadiusSchema,
  battleSeedSchema,
  battleTurnLimitSchema,
  mapNumberSchema,
} from '@/types/gameplay/BattleLimits';
import { battlefieldOriginSchema } from '@/utils/gameplay/battlefield/origin';
import { importedBoardSchema } from '@/utils/gameplay/importedBoard';
import { minefieldSettingSchema } from '@/utils/gameplay/minefields/minefieldSetting';
import { encounterMissionSchema } from '@/utils/gameplay/objectives/missionCondition';

import { soloHeadSchema, soloRequestIdSchema } from './SoloCampaign';

const missionScenario = {
  missionId: soloRequestIdSchema,
  scenarioId: soloRequestIdSchema,
};
export const soloScenarioSchema = z.strictObject({
  ...missionScenario,
  name: z.string().trim().min(1),
});
export const soloEncounterSelectionSchema = z.strictObject({
  ...missionScenario,
  encounterId: soloRequestIdSchema,
  forceId: soloRequestIdSchema,
  /** Omit for the original whole-force deployment. */
  rosterUnitIds: z
    .array(soloRequestIdSchema)
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length, 'Repeated roster unit')
    .optional(),
});
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const soloLaunchSchema = z.strictObject({
  campaignId: soloRequestIdSchema,
  selection: soloEncounterSelectionSchema,
  launchId: soloRequestIdSchema,
  expected: soloHeadSchema,
  rulesDigest: digest,
  rosterDigest: digest,
  scenarioDigest: digest,
});
export type SoloEncounterSelection = z.infer<
  typeof soloEncounterSelectionSchema
>;
export type SoloLaunch = z.infer<typeof soloLaunchSchema>;

/** Only conditions the interactive engine resolves may be selected. */
export const soloBattleSettingsSchema = z.object({
  rngSeed: battleSeedSchema.optional(),
  mapConfig: z.object({
    radius: battleRadiusSchema,
    terrain: z.enum(TerrainPreset),
    mapNumber: mapNumberSchema.optional(),
    playerDeploymentZone: z.literal('south'),
    opponentDeploymentZone: z.literal('north'),
    conditions: environmentalConditionsSchema.optional(),
    minefields: minefieldSettingSchema.optional(),
    board: importedBoardSchema.optional(),
    // Only a label: one that cannot be read is dropped alone.
    origin: battlefieldOriginSchema.optional().catch(undefined),
  }),
  victoryConditions: z
    .array(
      z.object({
        type: z.literal(
          [
            VictoryConditionType.DestroyAll,
            VictoryConditionType.Cripple,
            VictoryConditionType.Retreat,
            VictoryConditionType.TurnLimit,
            VictoryConditionType.Mission,
            VictoryConditionType.Custom,
          ],
          { error: 'Unsupported solo victory condition' },
        ),
        turnLimit: battleTurnLimitSchema(1).optional(),
        threshold: z.number().int().min(1).max(100).optional(),
        mission: encounterMissionSchema.optional(),
        description: z.string().max(CUSTOM_OBJECTIVE_MAX_LENGTH).optional(),
      }),
    )
    .min(1)
    .refine(
      (conditions) =>
        new Set(conditions.map((item) => item.type)).size === conditions.length,
      'Duplicate victory condition',
    ),
});
