/**
 * Browser assigned-design admission for campaign readiness and launch
 * (preserve-design-and-campaign-unit-identity task 1.2.2).
 *
 * A roster unit whose library design was deleted, or whose canonical ref
 * left the catalog, still has the construction the campaign stored for
 * it. This module reads that copy through `fetchAssignedDesign` - which
 * checks the identity against the server's stored roster - and checks it
 * with the combat parsers. The resulting verdicts are keyed by roster
 * `unitId` with the identity they were read for, so one bound instance
 * never admits a different instance that shares its ref.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */

import type {
  AssignedDesignResult,
  AssignedDesignUnit,
} from '@/types/campaign/AssignedDesign';

import { refMatchesRecordedSource } from '@/lib/campaign/readiness/rosterDesignReference';
import { fetchAssignedDesign } from '@/services/campaignPersistence/fetchAssignedDesign';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';

import type { CanonicalCombatCatalogSnapshot } from './canonicalCatalogAdmission';

import {
  verifyAssignedCombatDesign,
  type AssignedDesignVerdict,
  type IAssignedDesignAdmissions,
  type IAssignedDesignEntry,
} from './assignedDesignVerdict';

export type {
  AssignedDesignVerdict,
  IAssignedDesignAdmissions,
} from './assignedDesignVerdict';

export type AssignedDesignReader = (
  campaignId: string,
  unit: AssignedDesignUnit,
) => Promise<AssignedDesignResult>;

function identityOf(unit: AssignedDesignUnit): AssignedDesignUnit {
  const { unitId, unitRef, unitSource, sourceVersion } = unit;
  return { unitId, unitRef, unitSource, sourceVersion };
}

/**
 * True when a ready catalog would refuse this unit only because its ref is
 * not listed. Only these units need their stored copy for readiness;
 * loading/unavailable catalogs, missing refs and source mismatches keep
 * their catalog refusals.
 */
export function needsAssignedDesign(
  unit: AssignedDesignUnit,
  catalog: CanonicalCombatCatalogSnapshot | undefined,
): boolean {
  const { unitRef } = unit;
  if (catalog?.status !== 'ready' || !unit.unitId || !unitRef) return false;
  const parsed = parseRosterUnitSource(unit.unitSource);
  if (parsed.kind === 'invalid') return false;
  if (!refMatchesRecordedSource(unitRef, unit.unitSource)) return false;
  return parsed.source === 'custom'
    ? catalog.customCombatRefs?.has(unitRef) !== true
    : !catalog.unitRefs.has(unitRef);
}

function verdictFor(
  unit: AssignedDesignUnit,
  result: AssignedDesignResult,
): AssignedDesignVerdict | undefined {
  switch (result.kind) {
    case 'bound':
      return verifyAssignedCombatDesign(unit.unitRef, result);
    case 'refused':
      return { kind: 'refused', message: result.message };
    case 'unbound':
      return undefined;
    default: {
      const exhaustive: never = result;
      return exhaustive;
    }
  }
}

/**
 * Read each unit's stored copy in parallel and verify it. A thrown read is
 * a refusal, and so is a unit id listed twice: neither copy can be trusted
 * to be the one the roster means.
 */
export async function resolveAssignedDesignAdmissions({
  campaignId,
  units,
  read = fetchAssignedDesign,
}: {
  readonly campaignId: string;
  readonly units: readonly AssignedDesignUnit[];
  readonly read?: AssignedDesignReader;
}): Promise<IAssignedDesignAdmissions> {
  const counts = new Map<string, number>();
  for (const unit of units)
    counts.set(unit.unitId, (counts.get(unit.unitId) ?? 0) + 1);
  const unique = units.filter(
    (unit, index) =>
      units.findIndex((other) => other.unitId === unit.unitId) === index,
  );
  const entries = await Promise.all(
    unique.map(async (unit): Promise<[string, IAssignedDesignEntry] | null> => {
      const identity = identityOf(unit);
      if ((counts.get(unit.unitId) ?? 0) > 1)
        return [
          unit.unitId,
          {
            unit: identity,
            verdict: {
              kind: 'refused',
              message: `Roster unit ${unit.unitId} is listed more than once.`,
            },
          },
        ];
      let result: AssignedDesignResult;
      try {
        result = await read(campaignId, identity);
      } catch (error) {
        result = {
          kind: 'refused',
          message: `assigned design request failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        };
      }
      const verdict = verdictFor(identity, result);
      return verdict ? [unit.unitId, { unit: identity, verdict }] : null;
    }),
  );
  return {
    campaignId,
    units: new Map(
      entries.filter(
        (entry): entry is [string, IAssignedDesignEntry] => entry !== null,
      ),
    ),
  };
}

/** Placeholder verdicts while the copies for these units are read. */
export function pendingAssignedDesignAdmissions(
  campaignId: string,
  units: readonly AssignedDesignUnit[],
): IAssignedDesignAdmissions {
  return {
    campaignId,
    units: new Map(
      units.map((unit) => [
        unit.unitId,
        { unit: identityOf(unit), verdict: { kind: 'pending' } },
      ]),
    ),
  };
}

/**
 * Launch-time read of every deploying unit's stored copy. Launch actions
 * call this after their catalog read and before any launch request or
 * write, so the server revalidates each identity against the stored
 * campaign now rather than trusting a readiness view's earlier answer. The
 * first refusal throws.
 */
export async function readLaunchAssignedDesigns(
  campaignId: string,
  units: readonly (AssignedDesignUnit & { readonly unitName?: string })[],
  read?: AssignedDesignReader,
): Promise<IAssignedDesignAdmissions> {
  const admissions = await resolveAssignedDesignAdmissions({
    campaignId,
    units,
    ...(read ? { read } : {}),
  });
  for (const unit of units) {
    const verdict = admissions.units.get(unit.unitId)?.verdict;
    if (verdict?.kind === 'refused')
      throw new Error(
        `${unit.unitName ?? unit.unitId}'s assigned design could not be verified: ${verdict.message}`,
      );
  }
  return admissions;
}
