/**
 * Campaign Finances & Loans Page
 *
 * The Finances & Loans command surface (CP2b - `add-campaign-command-ui`,
 * design D3). Renders the campaign balance, transaction ledger, daily-cost
 * projection, and loan surface.
 */

import React, { useState } from 'react';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';

import { FinancesPanel } from '@/components/campaign/command/FinancesPanel';
import { LoanDefaultDialog } from '@/components/campaign/command/LoanDefaultDialog';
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
import {
  campaignAfterDefault,
  handOverRefusal,
  handOverValue,
  type IHandOver,
} from '@/lib/campaign/finances/loanDefault';
import { loanLimits } from '@/lib/campaign/finances/loanLimits';
import { useVaultPilots } from '@/lib/campaign/hooks/useVaultPilots';
import { companyReputation } from '@/lib/campaign/reputation/companyReputation';
import {
  CampaignPageFrameFromShell,
  getLoadedCampaign,
  CampaignCommandBody,
  renderPendingCampaignPage,
  useCampaignLoadStatus,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { whileOpen } from '@/stores/campaign/campaignVisit';
import { type ITakeLoanParams, takeLoan } from '@/stores/campaign/loanActions';
import {
  defaultOnLoan,
  handOverNames,
  pledgeNow,
} from '@/stores/campaign/loanDefaultActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

const FINANCES_LOADING = {
  title: 'Finances & Loans',
  subtitle: 'Loading finances...',
} as const;

/** The loan closed with its collateral paid, whatever that was. */
const NOTHING: IHandOver = { unitIds: [], parts: [] };

export default function FinancesPage(): React.ReactElement {
  const shell = useCampaignPageShell('Finances & Loans');
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const vault = useVaultPilots();
  const loadStatus = useCampaignLoadStatus();
  const [actionError, setActionError] = useState<string | null>(null);
  const [defaulting, setDefaulting] = useState<ICampaignLoan | null>(null);
  const [busy, setBusy] = useState(false);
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

  const handleTakeLoan = async (params: ITakeLoanParams): Promise<void> => {
    setActionError(null);
    const isHere = whileOpen();
    const result = await takeLoan(params);
    // This page may show another campaign by now.
    if (!result.applied && isHere())
      setActionError(result.reason ?? 'The loan could not be processed.');
  };

  const pledge = defaulting ? pledgeNow(campaign) : undefined;
  const reputationOf = (updates: Partial<ICampaignWithCommand>): number =>
    companyReputation({ ...campaign, ...updates }, pilots, vault).score;
  const settle = async (choice?: IHandOver): Promise<void> => {
    if (!defaulting || busy) return;
    setBusy(true);
    setActionError(null);
    const result = await defaultOnLoan(defaulting.id, choice);
    setBusy(false);
    setDefaulting(null);
    if (!result.applied)
      setActionError(result.reason ?? 'The loan could not be processed.');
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
          onTakeLoan={(params) => void handleTakeLoan(params)}
          onDefault={setDefaulting}
        />
        {defaulting && pledge && (
          <LoanDefaultDialog
            loan={defaulting}
            pledge={pledge}
            reputation={{
              now: reputationOf(campaign),
              refused: reputationOf(
                campaignAfterDefault(campaign, defaulting.id),
              ),
              handedOver: reputationOf(
                campaignAfterDefault(campaign, defaulting.id, NOTHING),
              ),
            }}
            valueOf={(choice) => handOverValue(campaign, choice)}
            refusalOf={(choice) =>
              handOverRefusal(campaign, defaulting, pledge, choice)
            }
            namesOf={(choice) => handOverNames(pledge, choice)}
            busy={busy}
            onHandOver={(choice) => void settle(choice)}
            onRefuse={() => void settle()}
            onClose={() => setDefaulting(null)}
          />
        )}
      </CampaignCommandBody>
    </CampaignPageFrameFromShell>
  );
}
