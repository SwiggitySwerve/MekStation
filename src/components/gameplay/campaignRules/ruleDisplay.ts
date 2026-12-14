/**
 * Presentation helpers shared by the battle-rule editor and summary. Rule
 * definitions, validation and the default comparison stay in their owners.
 *
 * @spec openspec/specs/campaign-presets/spec.md
 */
import {
  houseRuleKeys,
  MEKSTATION_V1,
  type HouseRulesDraft,
  type HouseRuleValues,
} from '@/types/gameplay/HouseRules';
import {
  reviewHouseRules,
  resolveHouseRules,
  type IHouseRuleIssue,
  type IHouseRuleReview,
} from '@/utils/gameplay/houseRules';

export type HouseRuleKey = keyof HouseRuleValues;
export type HouseRuleChoice = HouseRuleValues[HouseRuleKey];

export const ruleKeys: readonly HouseRuleKey[] = houseRuleKeys;
type RuleDefinitions = typeof MEKSTATION_V1.definitions;
export const ruleDefinition = (
  key: HouseRuleKey,
): RuleDefinitions[HouseRuleKey] => MEKSTATION_V1.definitions[key];

export function formatBaseName(baseId: string, baseVersion: number): string {
  const name = baseId === MEKSTATION_V1.baseId ? 'MekStation' : baseId;
  return `${name} v${baseVersion}`;
}

/** Shows numbers as signed modifiers and choice IDs as words. */
export function formatRuleValue(value: unknown): string {
  if (typeof value === 'number') return value > 0 ? `+${value}` : String(value);
  if (typeof value === 'string' && value.length > 0)
    return value.charAt(0).toUpperCase() + value.slice(1);
  return 'Not set';
}

export function formatChangeCount(count: number): string {
  if (count === 0) return 'Using defaults';
  return count === 1 ? '1 house rule' : `${count} house rules`;
}

/** Only the draft fields, so a revision or recorded values never pass through. */
export function draftOf(value: HouseRulesDraft): HouseRulesDraft {
  return {
    baseId: value.baseId,
    baseVersion: value.baseVersion,
    overrides: { ...value.overrides },
  };
}

export type DraftReview =
  | { readonly ok: true; readonly review: IHouseRuleReview }
  | { readonly ok: false; readonly errors: readonly IHouseRuleIssue[] };

/**
 * Reviews a draft through the campaign resolver. A draft has no revision yet;
 * the placeholder only satisfies the schema and cannot affect the values.
 */
export function reviewDraft(value: HouseRulesDraft): DraftReview {
  const input = { ...draftOf(value), revision: 1 };
  const resolved = resolveHouseRules(input);
  if (!resolved.ok) return { ok: false, errors: resolved.errors };
  return { ok: true, review: reviewHouseRules(input) };
}

/** The field key an issue belongs to, if it is a known rule. */
export function issueRuleKey(issue: IHouseRuleIssue): HouseRuleKey | undefined {
  const [scope, key] = issue.field.split('.');
  return scope === 'overrides' && ruleKeys.includes(key as HouseRuleKey)
    ? (key as HouseRuleKey)
    : undefined;
}
