/**
 * Tells a guest that the host ended their access, on the campaign pages that do
 * not show the co-op surface. It knows once this browser was told, so not on
 * such a page opened by its address.
 */
import React, { useSyncExternalStore } from 'react';

import type { ICoopSession } from '@/types/campaign/CoopSession';

import {
  hasCoopAccessEnded,
  subscribeCoopSessionEnded,
} from '@/lib/campaign/coop/coopSessionEnded';
import { toCampaignLifecyclePosture } from '@/lib/campaign/lifecycle/campaignLifecycleState';
import { campaignSyncPostureFromMirrorStatus } from '@/lib/campaign/replica/campaignSyncUxState';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

import { CampaignSyncStateBanner } from './CampaignSyncStateBanner';

const ENDED = toCampaignLifecyclePosture(
  campaignSyncPostureFromMirrorStatus('access-ended'),
  { proposalAwaitingGm: false, lastProposalCommitted: false, refusal: null },
);

/** True from the server's refusal until it lets this player in again. */
export function useCoopAccessEnded(matchId: string | undefined): boolean {
  return useSyncExternalStore(
    subscribeCoopSessionEnded,
    () => hasCoopAccessEnded(matchId),
    () => false,
  );
}

export function CoopAccessEndedNotice({
  coopSession,
}: {
  readonly coopSession?: ICoopSession;
}): React.ReactElement | null {
  const ended = useCoopAccessEnded(getCoopMatchId(coopSession));
  return ended ? <CampaignSyncStateBanner posture={ENDED} /> : null;
}
