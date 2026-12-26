import React from 'react';
import { useStore } from 'zustand';

import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

/**
 * Controls that change the campaign. A co-op guest never sees them, because a
 * guest changes nothing except by a proposal. With `to` the guest reads who can
 * instead: say it once for a list, and leave it out around each row's buttons.
 * Nobody sees them in a campaign that takes no more changes: the notice over
 * its pages says why (`CampaignRepairNotice`).
 */
export function HostOnly({
  to,
  evenDamaged = false,
  children,
}: {
  /** What only the host can do, as in "Only the host can `advance the day`." */
  readonly to?: string;
  /** For what a damaged campaign still offers, such as deleting it. */
  readonly evenDamaged?: boolean;
  readonly children?: React.ReactNode;
}): React.ReactElement | null {
  const guest = useStore(
    useCampaignStore(),
    ({ campaign }) => campaign?.coopSession?.mode === 'guest',
  );
  const campaignId = useStore(
    useCampaignStore(),
    ({ campaign }) => campaign?.id,
  );
  const isDamaged = useCampaignDamageStore(
    ({ damaged }) => campaignId !== undefined && !!damaged[campaignId],
  );
  if (!guest) return isDamaged && !evenDamaged ? null : <>{children}</>;
  if (!to) return null;
  return (
    <p className="text-text-theme-secondary text-sm" data-testid="host-only">
      Only the host can {to}.
    </p>
  );
}
