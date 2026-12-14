const PLAYTEST_3_C3_OPTIONAL_RULES = new Set([
  'playtest_3',
  'playtest-3',
  'playtest3',
]);

// MegaMek 48fcb2f64, TWRulesC3.java:91 and CoreRulesC3.java:101.
export function hasPlaytest3C3SpotterLineOfSightRule(
  optionalRules: readonly string[] | undefined,
): boolean {
  return (
    optionalRules?.some((rule) =>
      PLAYTEST_3_C3_OPTIONAL_RULES.has(rule.toLowerCase()),
    ) ?? false
  );
}
