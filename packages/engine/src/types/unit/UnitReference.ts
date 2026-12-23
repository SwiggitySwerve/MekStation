/**
 * Neutral, dependency-free unit reference normalization, assigned-set
 * membership, identity equality, and non-negative numeric stat helpers.
 *
 * Respects `UnitIndex.ts` canonical reference formatting (`<id>` for
 * BattleMechs, `<family>:<id>` otherwise) and preserves explicit `0` (with
 * `-0 -> +0` normalization) while keeping unavailable/invalid stats `null`.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `battlevalue/BVCalculator.java:232-242` (`processBaseBV` — legitimate `0` BV for carcass)
 *   - `verifier/TestInfantry.java:550-556` (`getWeight` — conventional infantry has no fixed chassis tonnage)
 *
 * Dependency-free by design: imports only `./UnitIndex` so pure UI components,
 * report parsers, and domain helpers never drag in client/API/Zustand/server
 * runtime initialization.
 *
 * @spec openspec/specs/unit-services/spec.md
 * @spec openspec/specs/battle-value-system/spec.md
 */

import {
  formatUnitReference,
  isUnitFamily,
  parseUnitReference,
  type UnitFamily,
} from './UnitIndex';

/**
 * Safely normalize a unit reference (with optional explicit family) to its
 * canonical string form (`<id>` for BattleMechs, `<family>:<id>` otherwise).
 * Returns `null` for malformed, blank, invalid-family, or conflicting
 * references without throwing so callers can isolate bad slots from valid
 * siblings.
 */
export function normalizeUnitReferenceSafe(
  reference: string,
  family?: UnitFamily,
): string | null {
  if (typeof reference !== 'string' || reference.trim().length === 0) {
    return null;
  }
  if (family !== undefined && !isUnitFamily(family)) {
    return null;
  }
  try {
    const parsed = parseUnitReference(reference, family);
    if (parsed.id.trim().length === 0) {
      return null;
    }
    return formatUnitReference(parsed.id, parsed.family);
  } catch {
    return null;
  }
}

/**
 * Build a set of canonical unit references from raw assignment IDs, skipping
 * malformed or blank entries without throwing.
 */
export function buildNormalizedUnitReferenceSet(
  unitIds: readonly string[],
): Set<string> {
  const normalized = new Set<string>();
  for (const unitId of unitIds) {
    const canonicalRef = normalizeUnitReferenceSafe(unitId);
    if (canonicalRef !== null) {
      normalized.add(canonicalRef);
    }
  }
  return normalized;
}

/**
 * Check whether `(unitId, family)` matches an entry in a normalized assigned
 * reference set. Normalizes explicit `battlemechs:` aliases while keeping
 * duplicate bare IDs in different families strictly isolated.
 */
export function isUnitReferenceAssigned(
  assignedSet: ReadonlySet<string>,
  unitId: string,
  family?: UnitFamily,
): boolean {
  const canonicalRef = normalizeUnitReferenceSafe(unitId, family);
  return canonicalRef !== null && assignedSet.has(canonicalRef);
}

/**
 * True when two unit references decode to the same canonical `(family, id)`
 * identity. Equates bare BattleMech refs with explicit `battlemechs:` aliases
 * and returns `false` on malformed references.
 */
export function sameNormalizedUnitIdentity(
  leftRef: string,
  rightRef: string,
): boolean {
  const left = normalizeUnitReferenceSafe(leftRef);
  const right = normalizeUnitReferenceSafe(rightRef);
  return left !== null && left === right;
}

/**
 * Validate a finite non-negative stat while preserving legitimate explicit `0`
 * (normalizing `-0` to `+0`) and rejecting `undefined`, `null`, `NaN`,
 * `Infinity`, non-numbers, and negative numbers as unavailable (`null`).
 *
 * MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `BVCalculator.java:232-242` (`processBaseBV` — legitimate `0` BV for carcass)
 * - `TestInfantry.java:550-556` (`getWeight` — conventional infantry has no fixed chassis tonnage)
 */
export function toKnownNonNegativeStat(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value === 0 ? 0 : value;
}
