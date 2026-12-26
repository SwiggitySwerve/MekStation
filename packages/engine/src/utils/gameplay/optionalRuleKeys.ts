/** Optional rules are saved by name; older names differ only in punctuation. */
function optionalRuleKey(rule: string): string {
  return rule.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** Whether a rule is on under one of `keys` (lower case, no punctuation). */
export function hasOptionalRule(
  optionalRules: readonly string[] | undefined,
  ...keys: readonly string[]
): boolean {
  return (
    optionalRules?.some((rule) => keys.includes(optionalRuleKey(rule))) ?? false
  );
}

/** MegaMek's `playtest_2` option (OptionsConstants.PLAYTEST_2). */
export function hasPlaytest2Rule(
  optionalRules: readonly string[] | undefined,
): boolean {
  return hasOptionalRule(optionalRules, 'playtest2');
}

/** MegaMek's `playtest_3` option (OptionsConstants.PLAYTEST_3). */
export function hasPlaytest3Rule(
  optionalRules: readonly string[] | undefined,
): boolean {
  return hasOptionalRule(optionalRules, 'playtest3', 'tacopsplaytest3');
}
