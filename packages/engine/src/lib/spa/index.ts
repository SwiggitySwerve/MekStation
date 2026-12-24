/**
 * Unified SPA loader and query API.
 *
 * Public entry point for the canonical SPA catalog. Provides id lookup
 * (with legacy-alias resolution), category / pipeline / source filters,
 * and predicates consumers use for random selection and UI filtering.
 */

import type {
  ISPADefinition,
  SPACategory,
  SPAPipeline,
  SPASource,
} from '@/types/spa/SPADefinition';

import { RETIRED_PILOT_ABILITIES } from '@/types/pilot/SpecialAbilities';
import { SPA_MISSING_SYSTEM_LABELS } from '@/types/spa/SPADefinition';

import {
  CANONICAL_SPA_CATALOG,
  CANONICAL_SPA_LIST,
  SPA_LEGACY_ALIASES,
} from './canonicalCatalog';

// Precompute alias map for O(1) legacy-id resolution.
const LEGACY_ID_MAP: ReadonlyMap<string, string> = new Map(
  SPA_LEGACY_ALIASES.map((a) => [a.legacyId, a.canonicalId]),
);

/**
 * Resolve an SPA id. Returns the canonical id if the input is already
 * canonical; otherwise looks up the legacy alias table; returns null if
 * the id is unknown in either form.
 */
export function resolveSPAId(rawId: string): string | null {
  if (CANONICAL_SPA_CATALOG[rawId]) return rawId;
  return LEGACY_ID_MAP.get(rawId) ?? null;
}

/**
 * Look up a definition by id. Accepts canonical or legacy ids and returns
 * null when the id is unknown — callers that want to throw should assert.
 */
export function getSPADefinition(rawId: string): ISPADefinition | null {
  const canonicalId = resolveSPAId(rawId);
  if (!canonicalId) return null;
  return CANONICAL_SPA_CATALOG[canonicalId] ?? null;
}

/** True when a pilot may be given this ability; owners of the rest keep them. */
export function isOfferedSPA(spa: ISPADefinition): boolean {
  return spa.missingSystem === undefined;
}

/**
 * The definition to show for an ability a pilot owns: the catalog entry, or a
 * stand-in for a removed ability so a saved pilot still reads by name.
 */
export function getOwnedSPADefinition(rawId: string): ISPADefinition | null {
  const retiredName = Object.hasOwn(RETIRED_PILOT_ABILITIES, rawId)
    ? RETIRED_PILOT_ABILITIES[rawId]
    : undefined;
  if (retiredName === undefined) {
    return getSPADefinition(rawId);
  }
  return {
    id: rawId,
    displayName: retiredName,
    description: 'An old ability that was removed from the game.',
    category: 'miscellaneous',
    source: 'Legacy',
    xpCost: null,
    isFlaw: false,
    isOriginOnly: false,
    pipelines: [],
    requiresDesignation: false,
  };
}

/**
 * What to tell the owner of an ability that does nothing in battle: a short
 * mark for tight places and a sentence with the reason. Null when this rule has
 * nothing to say about the id.
 */
export function spaNoEffect(rawId: string): {
  readonly mark: 'No Effect' | 'No Effect Yet';
  readonly note: string;
} | null {
  if (Object.hasOwn(RETIRED_PILOT_ABILITIES, rawId)) {
    return {
      mark: 'No Effect',
      note: 'No effect in battle: this ability was removed from the game.',
    };
  }
  const system = getSPADefinition(rawId)?.missingSystem;
  return system
    ? {
        mark: 'No Effect Yet',
        note: `No effect in battle yet: the game has no ${SPA_MISSING_SYSTEM_LABELS[system]}.`,
      }
    : null;
}

/**
 * Why nobody can be given this stored id now; null when this rule allows it.
 * Unknown ids are left to the caller.
 */
export function spaOfferRefusal(rawId: string): string | null {
  const spa = getOwnedSPADefinition(rawId);
  if (!spa) return null;
  if (Object.hasOwn(RETIRED_PILOT_ABILITIES, rawId)) {
    return `${spa.displayName} was removed from the game.`;
  }
  return spa.missingSystem
    ? `${spa.displayName} cannot be taken yet: the game has no ${SPA_MISSING_SYSTEM_LABELS[spa.missingSystem]}.`
    : null;
}

/** All SPA definitions in catalog order. */
export function getAllSPAs(): readonly ISPADefinition[] {
  return CANONICAL_SPA_LIST;
}

/** Filter the catalog by category. */
export function getSPAsByCategory(
  category: SPACategory,
): readonly ISPADefinition[] {
  return CANONICAL_SPA_LIST.filter((spa) => spa.category === category);
}

/** Filter the catalog by source rulebook. */
export function getSPAsBySource(source: SPASource): readonly ISPADefinition[] {
  return CANONICAL_SPA_LIST.filter((spa) => spa.source === source);
}

/** Filter the catalog by the combat pipeline an SPA affects. */
export function getSPAsForPipeline(
  pipeline: SPAPipeline,
): readonly ISPADefinition[] {
  return CANONICAL_SPA_LIST.filter((spa) => spa.pipelines.includes(pipeline));
}

/** All purchasable SPAs (xpCost is non-null) excluding flaws. */
export function getPurchasableSPAs(): readonly ISPADefinition[] {
  return CANONICAL_SPA_LIST.filter((spa) => spa.xpCost !== null && !spa.isFlaw);
}

/** All flaws — separated so they can be weighted independently in rolls. */
export function getFlaws(): readonly ISPADefinition[] {
  return CANONICAL_SPA_LIST.filter((spa) => spa.isFlaw);
}

/** All origin-only abilities — not available via normal advancement. */
export function getOriginOnlySPAs(): readonly ISPADefinition[] {
  return CANONICAL_SPA_LIST.filter((spa) => spa.isOriginOnly);
}

/**
 * Why an origin-only ability, a flaw or an ability without an experience price
 * cannot be taken by a pilot who is past creation; null when this rule allows
 * it.
 */
export function spaCreationRefusal(
  spa: ISPADefinition,
  inCreation: boolean,
): string | null {
  if (inCreation) return null;
  if (spa.isOriginOnly || spa.xpCost === null) {
    return `${spa.displayName} can only be taken at pilot creation`;
  }
  return spa.isFlaw ? 'Flaws can only be taken at pilot creation' : null;
}

/** True when every id in `abilities` resolves to a canonical SPA. */
export function areSPAIdsValid(abilities: readonly string[]): boolean {
  return abilities.every((id) => resolveSPAId(id) !== null);
}

/** Map a list of (possibly legacy) ids to their canonical forms, dropping unknowns. */
export function canonicalizeSPAIds(
  abilities: readonly string[],
): readonly string[] {
  const out: string[] = [];
  for (const id of abilities) {
    const canon = resolveSPAId(id);
    if (canon) out.push(canon);
  }
  return out;
}

/** Membership query for a canonical target; preserves exact legacy ids. */
export function hasSPA(
  abilities: readonly string[],
  canonicalId: string,
): boolean {
  if (abilities.includes(canonicalId)) return true;
  const canonicalized = canonicalizeSPAIds(abilities);
  return canonicalized.includes(canonicalId);
}

// Re-export the raw data structures for consumers that need them.
export {
  CANONICAL_SPA_CATALOG,
  CANONICAL_SPA_LIST,
  SPA_LEGACY_ALIASES,
} from './canonicalCatalog';
export type {
  ISPADefinition,
  ISPAIdAlias,
  SPACategory,
  SPAPipeline,
  SPASource,
  SPADesignationType,
  SPAMissingSystem,
} from '@/types/spa/SPADefinition';
