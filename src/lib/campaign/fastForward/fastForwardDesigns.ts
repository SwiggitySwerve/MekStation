import type { CustomUnitDefinitionReader } from '@/engine/types';
import type {
  IAssignedDesignAdmissions,
  IAssignedDesignEntry,
} from '@/lib/campaign/readiness/assignedDesignVerdict';
import type { CanonicalCombatCatalogSnapshot } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import type {
  AssignedDesignResult,
  AssignedDesignUnit,
} from '@/types/campaign/AssignedDesign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { CustomCombatSnapshot } from '@/types/contracts/CustomCombatSnapshot';

import { verifyAssignedCombatDesign } from '@/lib/campaign/readiness/assignedDesignVerdict';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
import { readServerCustomCombatDefinitionVersion } from '@/services/units/serverCustomCombatDefinition';

interface IFastForwardDesigns {
  readonly assignedDesigns?: IAssignedDesignAdmissions;
  readonly catalog: CanonicalCombatCatalogSnapshot;
  readonly readCampaignDesign: (
    unit: AssignedDesignUnit,
  ) => AssignedDesignResult;
  readonly campaignDefinitionReader: (
    unit: Pick<IRosterUnitProjection, 'unitId'>,
  ) => CustomUnitDefinitionReader;
}

export interface IFastForwardDesignSources {
  readonly readAssigned: (
    campaignId: string,
    unit: AssignedDesignUnit,
  ) => AssignedDesignResult;
}

const DEFAULT_SOURCES: IFastForwardDesignSources = {
  readAssigned: (campaignId, unit) => readAssignedDesign(campaignId, unit),
};

/**
 * Resolve every roster unit's construction before any pilot, force or
 * encounter write. A unit with a campaign assignment fights its immutable
 * copy, never the library's or catalog's current design; a refused or
 * unreadable assignment stops the launch here. Only an unbound unit keeps
 * the legacy library/catalog resolution.
 *
 * The battle builder receives the same assignments admitted here, keyed by
 * roster id so two instances can deploy different copies of one design.
 */
export function prepareFastForwardDesigns(
  campaignId: string,
  roster: readonly IRosterUnitProjection[],
  catalog: CanonicalCombatCatalogSnapshot,
  useBundledIndex: boolean,
  sources: IFastForwardDesignSources = DEFAULT_SOURCES,
): IFastForwardDesigns {
  const snapshots = new Map<string, CustomCombatSnapshot>();
  const admitted = new Map<string, IAssignedDesignEntry>();
  const assignments = new Map<string, AssignedDesignResult>();
  for (const unit of roster) {
    const { unitId, unitRef, unitSource, sourceVersion } = unit;
    if (assignments.has(unitId))
      throw new Error(`Duplicate roster unit ${unitId}.`);
    const assigned = sources.readAssigned(campaignId, {
      unitId,
      unitRef,
      unitSource,
      sourceVersion,
    });
    assignments.set(unitId, assigned);
    switch (assigned.kind) {
      case 'refused':
        throw new Error(assigned.message);
      case 'bound': {
        const verdict = verifyAssignedCombatDesign(unitRef, assigned);
        if (verdict.kind === 'refused')
          throw new Error(
            `Assigned design for ${unitId} is not a valid combat definition. ${verdict.message}`,
          );
        admitted.set(unitId, { unit, verdict });
        break;
      }
      case 'unbound': {
        const legacy = readLegacyCustom(unit, catalog, useBundledIndex);
        if (!legacy) break;
        snapshots.set(unitId, legacy);
        admitted.set(unitId, { unit, verdict: { kind: 'bound' } });
        break;
      }
      default: {
        const exhaustive: never = assigned;
        throw new Error(`Unknown assignment ${String(exhaustive)}.`);
      }
    }
  }
  return {
    catalog,
    // Only the bundled index needs supplementing. A caller's catalog is authoritative.
    ...(useBundledIndex
      ? { assignedDesigns: { campaignId, units: admitted } }
      : {}),
    readCampaignDesign: ({ unitId }) => {
      const copy = assignments.get(unitId);
      if (!copy) throw new Error(`Roster unit ${unitId} was not admitted.`);
      return JSON.parse(JSON.stringify(copy)) as AssignedDesignResult;
    },
    // Only unbound custom units use the legacy library reader.
    campaignDefinitionReader:
      ({ unitId }) =>
      () => {
        const snapshot = snapshots.get(unitId);
        return snapshot === undefined
          ? null
          : (JSON.parse(JSON.stringify(snapshot)) as CustomCombatSnapshot);
      },
  };
}

/** Pre-1.2.2 resolution for a roster unit with no campaign assignment. */
function readLegacyCustom(
  unit: IRosterUnitProjection,
  catalog: CanonicalCombatCatalogSnapshot,
  useBundledIndex: boolean,
): CustomCombatSnapshot | null {
  const { unitRef, sourceVersion } = unit;
  if (
    catalog.status !== 'ready' ||
    unit.unitSource !== 'custom' ||
    !unitRef ||
    !isCustomCombatReference(unitRef)
  )
    return null;
  // Caller-supplied catalogs remain authoritative. The bundled index only
  // lists canonical designs, so supplement it with proven assigned revisions.
  if (!useBundledIndex && !catalog.customCombatRefs?.has(unitRef)) return null;
  if (sourceVersion === undefined) {
    throw new Error(
      `Saved unit ${unitRef} has no assigned version for fast-forward combat.`,
    );
  }
  const saved = readServerCustomCombatDefinitionVersion(unitRef, sourceVersion);
  if (!saved)
    throw new Error(
      `Saved unit ${unitRef} version ${sourceVersion} is unavailable for combat.`,
    );
  return saved;
}
