import React from 'react';
import { useStore } from 'zustand';

import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

/**
 * Controls that change the campaign. A co-op guest never sees them, because a
 * guest changes nothing except by a proposal. With `to` the guest reads who can
 * instead: say it once for a list, and leave it out around each row's buttons.
 */
export function HostOnly({
  to,
  children,
}: {
  /** What only the host can do, as in "Only the host can `advance the day`." */
  readonly to?: string;
  readonly children?: React.ReactNode;
}): React.ReactElement | null {
  const guest = useStore(
    useCampaignStore(),
    ({ campaign }) => campaign?.coopSession?.mode === 'guest',
  );
  if (!guest) return <>{children}</>;
  if (!to) return null;
  return (
    <p className="text-text-theme-secondary text-sm" data-testid="host-only">
      Only the host can {to}.
    </p>
  );
}
