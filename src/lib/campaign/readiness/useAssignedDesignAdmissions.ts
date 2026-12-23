import { useEffect, useMemo, useState } from 'react';

import type { CanonicalCombatCatalogSnapshot } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import type { AssignedDesignUnit } from '@/types/campaign/AssignedDesign';

import {
  type IAssignedDesignAdmissions,
  needsAssignedDesign,
  pendingAssignedDesignAdmissions,
  resolveAssignedDesignAdmissions,
} from '@/lib/campaign/readiness/assignedDesignAdmission';

type RequestKey = string;

function requestOf(key: RequestKey): {
  readonly campaignId: string;
  readonly units: readonly AssignedDesignUnit[];
} {
  const [campaignId, units] = JSON.parse(key) as [string, AssignedDesignUnit[]];
  return { campaignId, units };
}

/**
 * Stored-copy verdicts for the roster units a ready catalog no longer
 * lists (task 1.2.2). Listed units are never read, so a roster costs one
 * parallel request per catalog miss. Until those reads settle the misses
 * are `pending`, which readiness shows as loading.
 *
 * Display only: launch actions re-read the copies with
 * `resolveAssignedDesignAdmissions` so the server revalidates them against
 * the stored campaign at launch time.
 */
export function useAssignedDesignAdmissions(
  campaignId: string | undefined,
  units: readonly AssignedDesignUnit[],
  catalog: CanonicalCombatCatalogSnapshot | undefined,
): IAssignedDesignAdmissions | undefined {
  // One string carries every identity read, so equal rosters never reread.
  const key = useMemo((): RequestKey | undefined => {
    if (!campaignId) return undefined;
    const needed = units
      .filter((unit) => needsAssignedDesign(unit, catalog))
      .map(({ unitId, unitRef, unitSource, sourceVersion }) => ({
        unitId,
        unitRef,
        unitSource,
        sourceVersion,
      }));
    return needed.length > 0 ? JSON.stringify([campaignId, needed]) : undefined;
  }, [campaignId, units, catalog]);
  const [loaded, setLoaded] = useState<{
    readonly key: RequestKey;
    readonly admissions: IAssignedDesignAdmissions;
  }>();

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void resolveAssignedDesignAdmissions(requestOf(key)).then((admissions) => {
      if (!cancelled) setLoaded({ key, admissions });
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const pending = useMemo(() => {
    if (!key) return undefined;
    const request = requestOf(key);
    return pendingAssignedDesignAdmissions(request.campaignId, request.units);
  }, [key]);
  if (!key) return undefined;
  return loaded?.key === key ? loaded.admissions : pending;
}
