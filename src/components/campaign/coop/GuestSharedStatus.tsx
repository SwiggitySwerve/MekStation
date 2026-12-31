import React, { useRef } from 'react';

import type { ICampaignLifecyclePosture } from '@/lib/campaign/lifecycle/campaignLifecycleState';

import { PageStatusLink } from '@/components/common/PageStatusLink';
import { guestConnectionStatus } from '@/lib/campaign/lifecycle/campaignLifecycleState';
import { LIFECYCLE_MARK } from '@/lib/lifecycle/lifecycleState';

import { CampaignSyncStateBanner } from './CampaignSyncStateBanner';

/** The heading over the guest's status, for the link that leads back to it. */
export const SHARED_STATUS_ID = 'campaign-shared-status';

/**
 * How well a guest's window follows the host: the full sentence here, a few
 * words in the app header once this has scrolled behind it. Whether the host
 * saved is not known here, so neither says it.
 */
export function GuestSharedStatus({
  posture,
}: {
  readonly posture: ICampaignLifecyclePosture;
}): React.ReactElement {
  const line = useRef<HTMLDivElement>(null);
  const { label, state } = guestConnectionStatus(posture);
  return (
    <div ref={line}>
      <CampaignSyncStateBanner posture={posture} prominent />
      <PageStatusLink
        watch={line}
        targetId={SHARED_STATUS_ID}
        label={label}
        name={`Shared status: ${label}. View sharing details.`}
        {...LIFECYCLE_MARK[state]}
      />
    </div>
  );
}
