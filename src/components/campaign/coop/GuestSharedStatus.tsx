import React, { useRef } from 'react';

import type { ICampaignLifecyclePosture } from '@/lib/campaign/lifecycle/campaignLifecycleState';

import { PageStatusLink } from '@/components/common/PageStatusLink';
import { AppIcon } from '@/components/ui/AppIcon';
import { guestConnectionStatus } from '@/lib/campaign/lifecycle/campaignLifecycleState';
import { LIFECYCLE_MARK } from '@/lib/lifecycle/lifecycleState';

import { CampaignSyncStateBanner } from './CampaignSyncStateBanner';

/** The title of the guest's status, for the link that leads back to it. */
const SHARED_STATUS_ID = 'campaign-shared-status';

/**
 * How well a guest's window follows the host, in the place and shape of the
 * host's save bar: a few words as the title, the full sentence under it, and
 * the same words in the app header once the title has scrolled behind it.
 * Whether the host saved is not known here, so none of them says it.
 */
export function GuestSharedStatus({
  posture,
  children,
}: {
  /** Absent while nothing is known of the connection. */
  readonly posture?: ICampaignLifecyclePosture;
  /** Who saves, the shared figures and what a guest may do, in columns. */
  readonly children?: React.ReactNode;
}): React.ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  const status = posture && guestConnectionStatus(posture);
  const mark = status && LIFECYCLE_MARK[status.state];
  return (
    <section
      aria-label="Shared Status"
      data-testid="campaign-coop-route-surface-guest-dashboard-banner"
      className={`mb-6 grid min-w-0 grid-cols-1 items-start gap-x-8 gap-y-3 border-t-2 pt-3 text-sm ${mark?.edge ?? 'border-edge-box'} ${children ? 'min-[640px]:grid-cols-2 min-[1200px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_376px]' : ''}`}
    >
      <div className="min-w-0">
        <h3
          ref={heading}
          id={SHARED_STATUS_ID}
          tabIndex={-1}
          className="text-text-theme-primary text-card flex items-center gap-2"
        >
          {mark && (
            <AppIcon name={mark.icon} size="inline" className={mark.color} />
          )}
          {status?.label ?? 'Shared Status'}
        </h3>
        {posture && <CampaignSyncStateBanner posture={posture} titled />}
      </div>
      {status && mark && (
        <PageStatusLink
          watch={heading}
          targetId={SHARED_STATUS_ID}
          label={status.label}
          name={`Shared status: ${status.label}. View sharing details.`}
          icon={mark.icon}
          color={mark.color}
        />
      )}
      {children}
    </section>
  );
}
