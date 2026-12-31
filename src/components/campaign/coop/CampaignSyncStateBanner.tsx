/**
 * Persistent synchronization posture for a shared campaign.
 *
 * Rendered whenever the guest surface is on screen, including while
 * everything is fine. A banner that appears only when something is wrong
 * teaches a player that its absence means nothing in particular; one
 * that is always present makes "up to date" a fact they can check rather
 * than assume.
 *
 * It states the posture and nothing about the campaign's contents - no
 * counts, no "N events behind". Those numbers exist on the replica, but
 * putting a distance on screen for a SCOPED view rebuilds the inference
 * channel that scoping closes: a guest comparing their lag against
 * activity they can see would learn how much was withheld.
 *
 * The strip carries BOTH names: `data-sync-state` is the campaign
 * replica's own vocabulary, which e2e specs read, and `data-state` is the
 * lifecycle vocabulary shared with the tactical and GM surfaces. The
 * strip is deliberately a single element carrying both rather than two
 * strips saying the same thing twice.
 */

import React from 'react';

import type { ICampaignLifecyclePosture } from '@/lib/campaign/lifecycle/campaignLifecycleState';

import { LifecycleStateBanner } from '@/components/common/LifecycleStateBanner';

export interface CampaignSyncStateBannerProps {
  readonly posture: ICampaignLifecyclePosture;
  /** The strip stands under a title that names the same state. */
  readonly titled?: boolean;
}

/** The always-on posture strip. */
export function CampaignSyncStateBanner({
  posture,
  titled,
}: CampaignSyncStateBannerProps): React.ReactElement {
  return (
    <LifecycleStateBanner
      testId="campaign-sync-state"
      state={posture.lifecycleState}
      message={posture.message}
      plainWhenLive
      titled={titled}
      extraDataAttributes={{ 'data-sync-state': posture.state }}
    />
  );
}
