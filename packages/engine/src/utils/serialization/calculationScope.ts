/**
 * The BV calculation-scope rules of `docs/data/portable-unit-contract.md`,
 * which the JSON Schema leaves open. `npm run units:validate` and the corpus
 * contract test both read them here.
 */

/** Text for each way a unit document's stored calculation contradicts its scope. */
export function calculationScopeIssues(
  facts: Readonly<Record<string, unknown>>,
): string[] {
  const { calculationScope: scope, final, offensive } = facts;
  if (scope === undefined || scope === null) return [];
  if (scope === 'complete')
    return typeof final === 'number' && final >= 0
      ? []
      : ['a complete calculation requires final, a non-negative number'];
  if (scope === 'defensive-only')
    return (final ?? offensive ?? null) === null
      ? []
      : ['a defensive-only calculation has no final or offensive BV'];
  return [
    `unknown calculationScope ${JSON.stringify(scope)}; use complete or defensive-only`,
  ];
}
