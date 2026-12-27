/**
 * Name Mappings Contract Adapter
 *
 * Bridges the cross-language `NameMappingsContract` (boundary shape
 * parsed from `public/data/equipment/name-mappings.json` via Zod) to the
 * in-memory `NameMappingsSource` shape consumed by
 * `loadNameMappings`. Mirrors the `parseUnit` pattern from
 * `packages/engine/src/services/units/unitLoaderService/unitContractAdapter.ts`.
 *
 * Parsing through the JSON-Schema-derived Zod contract makes drift in the
 * alias dictionary fail loudly with a Zod issue path instead of a silent BV
 * miscalculation.
 *
 * @see packages/engine/src/types/contracts/index.ts — NameMappingsContract source of truth
 * @see packages/engine/src/utils/construction/equipmentBVCatalogData.ts — main consumer
 */

import { NameMappingsContract } from '@/types/contracts';

import type { NameMappingsSource } from './types';

/**
 * Parse arbitrary JSON through `NameMappingsContract` and return the
 * boundary-shape mapping usable by `loadNameMappings`.
 *
 * Throws an `Error` on validation failure.
 *
 * @param json    Untyped input — typically the imported
 *                `name-mappings.json` module.
 * @param sourceLabel Human-readable label used in error messages.
 *                    Defaults to `"name-mappings.json"`.
 */
export function parseNameMappings(
  json: unknown,
  sourceLabel = 'name-mappings.json',
): NameMappingsSource {
  const result = NameMappingsContract.safeParse(json);
  if (!result.success) {
    const summary = result.error.issues
      .slice(0, 5)
      .map((issue) => `  ${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('\n');
    throw new Error(
      `parseNameMappings: NameMappingsContract.safeParse failed for ${sourceLabel}:\n${summary}`,
    );
  }
  // Strip the legacy nested `mappings` block — it's a `Record<string,
  // string>` and isn't assignable to NameMappingsSource's
  // `string | undefined`-valued catchall. `loadNameMappings` ignores it
  // anyway (it iterates top-level keys only), so dropping it here
  // preserves the historical consumer behavior verbatim while keeping
  // the in-memory shape narrow.
  const { mappings: _legacyMappings, ...flat } = result.data;
  void _legacyMappings;
  return flat as NameMappingsSource;
}
