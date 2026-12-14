import type { RosterUnitSource } from '@/types/campaign/RosterUnitSource';

import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';

/**
 * A new custom campaign unit pins the saved revision it receives, so a
 * design that cannot prove that revision is refused instead of enrolling
 * as version 1. Canonical and source-less enrollments keep their existing
 * pinning; stored roster records are read elsewhere and are unaffected.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */
export function customEnrollmentRefusal(unit: {
  readonly name: string;
  readonly unitSource?: RosterUnitSource;
  readonly sourceVersion?: unknown;
}): string | null {
  if (unit.unitSource !== 'custom') return null;
  if (isSavedDesignVersion(unit.sourceVersion)) return null;
  return `"${unit.name}" has no valid saved version, so the campaign can't pin the revision it receives. Open it in the customizer, save it to the library, then add it again.`;
}
