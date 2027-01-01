/** A scoped mirror can advance while this tab is showing another campaign. */
import { create } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';

import { getCoopMatchId } from '@/types/campaign/CoopSession';

interface IGuestRead {
  readonly campaignId: string;
  readonly matchId: string;
}

/** One guest mirror per tab. Each new wake supersedes a read already in flight. */
export const useGuestRecordDue = create<IGuestRead | null>(() => null);

export function deferGuestRecord(campaignId: string, matchId: string): void {
  useGuestRecordDue.setState({ campaignId, matchId }, true);
}

export function installedGuestRecord(
  ticket: IGuestRead | null,
  campaign: ICampaign | null,
): void {
  if (
    ticket &&
    useGuestRecordDue.getState() === ticket &&
    campaign?.id === ticket.campaignId &&
    campaign.coopSession?.mode === 'guest' &&
    getCoopMatchId(campaign.coopSession) === ticket.matchId
  )
    useGuestRecordDue.setState(null, true);
}
