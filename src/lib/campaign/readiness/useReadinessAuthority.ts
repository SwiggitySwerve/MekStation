import { useEffect, useState } from 'react';

import { readCampaignLaunchHead } from '@/lib/campaign/encounter/readCampaignLaunchHead';
import {
  SNAPSHOT_READINESS_AUTHORITY,
  type ReadinessAuthority,
} from '@/lib/campaign/readiness/selectUnitReadiness';

const LOADING: ReadinessAuthority = Object.freeze({
  kind: 'loading',
});

/** What the server says about which units may deploy, read once. */
export async function readReadinessAuthority(
  campaignId: string,
): Promise<ReadinessAuthority> {
  const head = await readCampaignLaunchHead(campaignId);
  return head.kind === 'unavailable'
    ? { kind: 'blocked', reason: 'Readiness authority is unavailable.' }
    : (head.readinessAuthority ?? SNAPSHOT_READINESS_AUTHORITY);
}

/** Read-only authority, refreshed when the owning campaign snapshot changes. */
export function useReadinessAuthority(
  campaignId: string | undefined,
  refreshKey?: unknown,
): ReadinessAuthority {
  const [loaded, setLoaded] = useState<{
    campaignId: string;
    refreshKey: unknown;
    authority: ReadinessAuthority;
  }>();
  useEffect(() => {
    if (!campaignId) return;
    let cancelled = false;
    void readReadinessAuthority(campaignId).then((authority) => {
      if (cancelled) return;
      setLoaded({ campaignId, refreshKey, authority });
    });
    return () => {
      cancelled = true;
    };
  }, [campaignId, refreshKey]);
  if (!campaignId) return SNAPSHOT_READINESS_AUTHORITY;
  return loaded?.campaignId === campaignId && loaded.refreshKey === refreshKey
    ? loaded.authority
    : LOADING;
}
