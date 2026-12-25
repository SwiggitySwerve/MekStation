import { useMemo } from 'react';
import { useStore } from 'zustand';

import { freeRaises } from '@/lib/campaign/contracts/contractTerms';
import {
  companyReputation,
  type ICompanyReputation,
} from '@/lib/campaign/reputation/companyReputation';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import { useVaultPilots } from './useVaultPilots';

export interface IReputationInUse extends ICompanyReputation {
  /** Whether bargaining counts it (`reputationInBargaining`). */
  readonly counts: boolean;
  /** Raises it pays for on each contract. */
  readonly freeRaises: number;
}

/** The open campaign's reputation and what it is worth in bargaining. */
export function useCompanyReputation(): IReputationInUse | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const rosterOf = useCampaignRosterStore((state) => state.campaignId);
  const roster = useCampaignRosterStore((state) => state.pilots);
  const vault = useVaultPilots();
  return useMemo(() => {
    if (!campaign) return null;
    const reputation = companyReputation(
      campaign,
      rosterOf === campaign.id ? roster : [],
      vault,
    );
    return {
      ...reputation,
      counts: campaign.options.reputationInBargaining === true,
      freeRaises: freeRaises(campaign.options, reputation.score),
    };
  }, [campaign, rosterOf, roster, vault]);
}
