/**
 * @spec openspec/specs/campaign-presets/spec.md
 * @spec openspec/specs/encounter-system/spec.md
 */
import {
  campaignHouseRulesSchema,
  DEFAULT_HOUSE_RULES,
  houseRuleKeys,
  MEKSTATION_V1,
  type CampaignHouseRules,
  type HouseRuleValues,
  type RecordedHouseRules,
} from '@/types/gameplay/HouseRules';
import { hashState } from '@/utils/events/hashUtils';

export interface IHouseRuleIssue {
  readonly field: string;
  readonly message: string;
}

type Resolution =
  | {
      readonly ok: true;
      readonly selection: CampaignHouseRules;
      readonly recorded: RecordedHouseRules;
    }
  | { readonly ok: false; readonly errors: readonly IHouseRuleIssue[] };

/** Accept the whole input or leave it untouched for correction. */
export function resolveHouseRules(input: unknown): Resolution {
  const parsed = campaignHouseRulesSchema.safeParse(input);
  if (!parsed.success) {
    const errors = parsed.error.issues.flatMap((issue) => {
      const paths =
        issue.code === 'unrecognized_keys'
          ? issue.keys.map((key) => [...issue.path, key])
          : [issue.path];
      return paths.map((path) => ({
        field: path.join('.') || 'selection',
        message: issue.message,
      }));
    });
    return { ok: false, errors };
  }
  const { baseId, baseVersion, revision, overrides } = parsed.data;
  const values = Object.freeze({ ...DEFAULT_HOUSE_RULES, ...overrides });
  const sparse = Object.fromEntries(
    houseRuleKeys
      .filter((key) => values[key] !== DEFAULT_HOUSE_RULES[key])
      .map((key) => [key, values[key]]),
  );
  return {
    ok: true,
    selection: Object.freeze({
      baseId,
      baseVersion,
      revision,
      overrides: Object.freeze(sparse),
    }),
    recorded: Object.freeze({
      baseId,
      baseVersion,
      sourceRevision: revision,
      values,
    }),
  };
}

export class InvalidHouseRulesError extends Error {
  constructor(readonly errors: readonly IHouseRuleIssue[]) {
    super(errors.map((issue) => `${issue.field}: ${issue.message}`).join(', '));
  }
}

export interface IHouseRuleReview {
  readonly selection: CampaignHouseRules;
  readonly recorded: RecordedHouseRules;
  readonly digest: string;
  readonly changes: readonly {
    readonly key: keyof HouseRuleValues;
    readonly label: string;
    readonly defaultValue: HouseRuleValues[keyof HouseRuleValues];
    readonly value: HouseRuleValues[keyof HouseRuleValues];
  }[];
}

export function reviewHouseRules(input: unknown): IHouseRuleReview {
  const result = resolveHouseRules(input);
  if (!result.ok) throw new InvalidHouseRulesError(result.errors);
  const { baseId, baseVersion, values } = result.recorded;
  const changes = houseRuleKeys
    .filter((key) => values[key] !== DEFAULT_HOUSE_RULES[key])
    .map((key) => ({
      key,
      label: MEKSTATION_V1.definitions[key].label,
      defaultValue: DEFAULT_HOUSE_RULES[key],
      value: values[key],
    }));
  return {
    selection: result.selection,
    recorded: result.recorded,
    changes,
    digest: hashState({ baseId, baseVersion, values }),
  };
}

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

/** Legacy launch and encounter requests cannot redefine a typed setting. */
export function battlePatchError(input: unknown): string | undefined {
  if (!input || typeof input !== 'object') return;
  if (
    Object.hasOwn(input, 'houseRules') ||
    houseRuleKeys.some((key) => Object.hasOwn(input, key))
  )
    return 'House rules can only be set on a campaign';
  if (!('optionalRules' in input) || input.optionalRules === undefined) return;
  const flags = input.optionalRules;
  if (!Array.isArray(flags) || !flags.every((flag) => typeof flag === 'string'))
    return 'Expected scenario flags';
  try {
    validateBattleFlags(flags);
  } catch (error) {
    return error instanceof Error ? error.message : 'Invalid scenario flags';
  }
}
