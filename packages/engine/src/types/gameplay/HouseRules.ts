/**
 * @spec openspec/specs/campaign-presets/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 */
import { z } from 'zod';

import type { ICampaignOptionMeta } from '@/types/campaign/options/campaignOptionMeta';

type RuleMetadata = Pick<
  ICampaignOptionMeta,
  'label' | 'description' | 'type'
> & {
  readonly scope: 'attacking BattleMech' | 'target BattleMech';
  readonly calculation: string;
};

function choice<
  const T extends readonly [number | string, ...(number | string)[]],
>(metadata: RuleMetadata, choices: T, defaultValue: NoInfer<T[number]>) {
  return Object.freeze({
    ...metadata,
    choices: Object.freeze(choices),
    defaultValue,
    schema: z.literal(choices),
  });
}

/**
 * Approved and frozen in December 2026; the reasons are in
 * docs/CAMPAIGN-HOUSE-RULES.md. The keys are persistent IDs. Never edit v1: new
 * defaults require another version.
 */
export const MEKSTATION_V1 = Object.freeze({
  baseId: 'mekstation',
  baseVersion: 1,
  definitions: Object.freeze({
    rangedPenaltyPerWound: choice(
      {
        label: 'Ranged penalty per pilot wound',
        description:
          'Add this amount per effective wound to ranged attacks. Base gunnery and piloting are unchanged.',
        scope: 'attacking BattleMech',
        calculation: 'calculatePilotWoundModifier',
        type: 'number',
      },
      [0, 1],
      1,
    ),
    hullDownCover: choice(
      {
        label: 'Hull-down in partial cover',
        description:
          'Replace the ordinary +1 with +2, or stack both for +3. Without partial cover neither applies.',
        scope: 'target BattleMech',
        calculation: 'resolveTargetCoverDefenseModifiers',
        type: 'enum',
      },
      ['replace', 'stack'],
      'replace',
    ),
  }),
});

const { baseId, baseVersion, definitions } = MEKSTATION_V1;
export const houseRuleKeys = Object.freeze(
  Object.keys(definitions) as (keyof typeof definitions)[],
);
const reservedFlags = new Set(houseRuleKeys.map((key) => key.toLowerCase()));

/** Opaque existing flags, including terrain IDs, have no authority over typed choices. */
export function validateBattleFlags(flags: readonly string[]): void {
  for (const flag of flags) {
    const name = flag
      .split(/[:=]/, 1)[0]
      .replace(/[-_\s]/g, '')
      .toLowerCase();
    if (reservedFlags.has(name))
      throw new Error(`optionalRules cannot set a battle choice: ${flag}`);
  }
}

const base = { baseId: z.literal(baseId), baseVersion: z.literal(baseVersion) };
const values = z.strictObject({
  rangedPenaltyPerWound: definitions.rangedPenaltyPerWound.schema,
  hullDownCover: definitions.hullDownCover.schema,
});
export type HouseRuleValues = Readonly<z.infer<typeof values>>;
export const DEFAULT_HOUSE_RULES: HouseRuleValues = Object.freeze({
  rangedPenaltyPerWound: definitions.rangedPenaltyPerWound.defaultValue,
  hullDownCover: definitions.hullDownCover.defaultValue,
});

const overrides = values
  .partial()
  .superRefine((input, ctx) => {
    for (const key of houseRuleKeys) {
      if (Object.hasOwn(input, key) && input[key] === undefined)
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Omit an inherited choice',
        });
    }
  })
  .readonly();
export const houseRulesDraftSchema = z.strictObject({ ...base, overrides });
export const campaignHouseRulesSchema = houseRulesDraftSchema
  .extend({
    revision: z.int().positive(),
  })
  .readonly();
export const recordedHouseRulesSchema = z
  .strictObject({
    ...base,
    sourceRevision: z.int().nonnegative(),
    values: values.readonly(),
  })
  .readonly();

export type HouseRulesDraft = z.infer<typeof houseRulesDraftSchema>;
export type CampaignHouseRules = z.infer<typeof campaignHouseRulesSchema>;
export type RecordedHouseRules = z.infer<typeof recordedHouseRulesSchema>;

/** Starting a campaign creates its first revision only on save. */
export const DEFAULT_HOUSE_RULES_DRAFT: HouseRulesDraft = Object.freeze({
  baseId,
  baseVersion,
  overrides: Object.freeze({}),
});

/** Zero identifies a standalone battle without a campaign revision. */
export const STANDALONE_HOUSE_RULES: RecordedHouseRules = Object.freeze({
  baseId,
  baseVersion,
  sourceRevision: 0,
  values: DEFAULT_HOUSE_RULES,
});

/** A historical calculation can never be selected or serialized as a new choice. */
export const HISTORICAL_RANGED_RULES = Object.freeze({
  rangedPenaltyPerWound: 1,
  hullDownCover: 'legacy-open',
} as const);
export type RangedRules = HouseRuleValues | typeof HISTORICAL_RANGED_RULES;
