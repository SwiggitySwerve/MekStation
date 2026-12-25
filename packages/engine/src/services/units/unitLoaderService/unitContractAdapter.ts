import { UnitContract } from '@/types/contracts';

import type { IRawSerializedUnit } from './types';

/** Validated compatibility adapter for typed BattleMech configuration mapping. */
import { unitContractIssues } from './unitContractIssues';
import { UnitContractParseError } from './unitContractParseError';

// `parseUnit` throws this when `UnitContract` rejects input; the class lives in
// its own module so callers needing only the type skip the zod contract.
export { UnitContractParseError };

/**
 * Parse arbitrary JSON through `UnitContract` and return the
 * boundary-shape unit usable by `UnitLoaderService.mapToUnitState`.
 *
 * Throws `UnitContractParseError` on validation failure. Successful
 * parses produce a value compatible with `IRawSerializedUnit`: the
 * Zod-inferred shape is a structural subset (every required field plus
 * permissive optionals), and the `[key: string]: unknown` catchall on
 * `IRawSerializedUnit` accepts any extra fields the schema allows.
 *
 * @param json    Untyped input — typically `JSON.parse(...)` output, a
 *                fetched response body, or imported JSON.
 * @param sourceLabel Human-readable label used in error messages
 *                    ("Atlas AS7-D.json", "POST /api/custom-units/123",
 *                    etc.). Defaults to "<json input>".
 */
export function parseUnit(
  json: unknown,
  sourceLabel = '<json input>',
): IRawSerializedUnit {
  const result = UnitContract.safeParse(json);
  if (!result.success) {
    const issues = unitContractIssues(result.error.issues);
    throw new UnitContractParseError(issues, sourceLabel);
  }
  // Zod's inferred type is a permissive structural subset of
  // IRawSerializedUnit; the index signature makes the cast safe at this
  // boundary because we've just proven the runtime shape conforms.
  return result.data as IRawSerializedUnit;
}
