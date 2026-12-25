/**
 * Campaign Finances & Loans Page
 *
 * The Finances & Loans command surface (CP2b - `add-campaign-command-ui`,
 * design D3). Renders the campaign balance, transaction ledger, daily-cost
 * projection, and loan surface.
 */

import React, { useState } from 'react';

import { FinancesPanel } from '@/components/campaign/command/FinancesPanel';
import { useStarMap } from '@/components/campaign/useStarMap';
import {
  selectActiveLoans,
  selectBalance,
  selectTransactionLedger,
} from '@/lib/campaign/campaignCommandSelectors';
import {
  costsNeedStarMap,
  selectDailyCostProjection,
} from '@/lib/campaign/dailyCostProjection';
import { loanLimits } from '@/lib/campaign/finances/loanLimits';
import { useVaultPilots } from '@/lib/campaign/hooks/useVaultPilots';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  CampaignCommandBody,
  renderPendingCampaignPage,
  useCampaignLoadStatus,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { type ITakeLoanParams, takeLoan } from '@/stores/campaign/loanActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

const FINANCES_LOADING = {
  title: 'Finances & Loans',
  subtitle: 'Loading finances...',
} as const;

export default function FinancesPage(): React.ReactElement {
  const shell = useCampaignPageShell('Finances & Loans');
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const vault = useVaultPilots();
  const loadStatus = useCampaignLoadStatus();
  const [actionError, setActionError] = useState<string | null>(null);
  useStarMap(costsNeedStarMap(shell.campaign));

  const pendingPage = renderPendingCampaignPage(shell, FINANCES_LOADING);
  if (pendingPage) return pendingPage;

  const campaign = getLoadedCampaign(shell);
  const balance = selectBalance(campaign);
  const transactions = selectTransactionLedger(campaign);
  const dailyCost = selectDailyCostProjection(campaign, pilots, vault);
  const activeLoans = selectActiveLoans(campaign);
  const frame = {
    title: 'Finances & Loans',
    subtitle: 'Money, daily costs and loans.',
    currentPage: 'finances',
    coopRouteId: 'finances',
  } as const;

  const handleTakeLoan = (params: ITakeLoanParams): void => {
    setActionError(null);
    const result = takeLoan(params);
    if (!result.applied) {
      setActionError(result.reason ?? 'The loan could not be processed.');
      return;
    }
  };

  return (
    <CampaignPageFrameFromShell shell={shell} frame={frame}>
      <CampaignCommandBody
        actionError={actionError}
        campaignId={campaign.id}
        loadStatus={loadStatus}
        onClearActionError={() => setActionError(null)}
      >
        <FinancesPanel
          balance={balance}
          transactions={transactions}
          dailyCost={dailyCost}
          currentDate={campaign.currentDate}
          activeLoans={activeLoans}
          loanRate={
            campaign.options.useLoanSystem
              ? campaign.options.defaultLoanRate
              : null
          }
          loanLimits={loanLimits(campaign, pilots, vault)}
          onTakeLoan={handleTakeLoan}
        />
      </CampaignCommandBody>
    </CampaignPageFrameFromShell>
  );
}
