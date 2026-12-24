import Link from 'next/link';
import React from 'react';

import type {
  IActiveContractSummary,
  IFinancesSummary,
  IForceSnapshotSummary,
} from '@/lib/campaign/hooks/useCampaignDashboardSummary';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { wholeCBills } from '@/types/campaign/Money';

import { CampaignFactList } from '../CampaignFactList';
import { CampaignLinkButton } from '../CampaignLinkButton';
import { CampaignPanel } from '../CampaignPanel';
import { CampaignFact } from '../CampaignRow';

export interface IForceSnapshotCardProps {
  readonly campaignId: string;
  readonly snapshot: IForceSnapshotSummary;
}

export function ForceSnapshotCard({
  campaignId,
  snapshot,
}: IForceSnapshotCardProps): React.ReactElement {
  const counts: readonly {
    id: string;
    page: string;
    icon: AppIconName;
    word: string;
    count: number;
  }[] = [
    {
      id: 'mech-count',
      page: 'forces',
      icon: 'mech',
      word: 'mechs',
      count: snapshot.mechCount,
    },
    {
      id: 'pilot-count',
      page: 'personnel',
      icon: 'pilot',
      word: 'pilots',
      count: snapshot.pilotCount,
    },
    {
      id: 'injured-count',
      page: 'medical-bay',
      icon: 'wound',
      word: 'injured',
      count: snapshot.injuredPilotCount,
    },
    {
      id: 'repair-depth',
      page: 'repair-bay',
      icon: 'equipment',
      word: 'in repair',
      count: snapshot.repairQueueDepth,
    },
  ];
  return (
    <CampaignPanel
      level={3}
      title="Force Snapshot"
      data-testid="dashboard-card-force-snapshot"
    >
      <ul className="grid grid-cols-2 gap-2">
        {counts.map(({ id, page, icon, word, count }) => (
          <li key={id}>
            <CampaignLinkButton
              data-testid={`force-snapshot-${id}`}
              href={`/gameplay/campaigns/${campaignId}/${page}`}
              className="w-full !justify-start"
            >
              <AppIcon name={icon} size="control" />
              <span className="font-mono">{count}</span> {word}
            </CampaignLinkButton>
          </li>
        ))}
      </ul>
    </CampaignPanel>
  );
}

export interface IActiveContractCardProps {
  readonly campaignId: string;
  readonly summary: IActiveContractSummary;
}

export function ActiveContractCard({
  campaignId,
  summary,
}: IActiveContractCardProps): React.ReactElement {
  if (!summary.contract) {
    return (
      <CampaignPanel
        level={3}
        title="Active Contract"
        data-testid="dashboard-card-active-contract"
      >
        <div className="text-text-theme-secondary text-sm">
          <p data-testid="active-contract-empty">No active contract.</p>
          <CampaignLinkButton
            data-testid="active-contract-cta-browse"
            href={`/gameplay/campaigns/${campaignId}/contract-market`}
            className="mt-2"
          >
            Browse Contracts
          </CampaignLinkButton>
        </div>
      </CampaignPanel>
    );
  }
  const { contract } = summary;
  const completionPct =
    contract.battlesTotal === 0
      ? 0
      : Math.floor((contract.battlesFought / contract.battlesTotal) * 100);
  return (
    <CampaignPanel
      level={3}
      title="Active Contract"
      data-testid="dashboard-card-active-contract"
      footer={
        <Link
          href={`/gameplay/campaigns/${campaignId}/missions`}
          className="text-sky-400 hover:text-sky-200"
        >
          View Missions <AppIcon name="arrow-right" size="inline" />
        </Link>
      }
    >
      <p className="text-text-theme-primary text-base font-semibold">
        {contract.name}
      </p>
      <p className="text-text-theme-secondary flex flex-wrap gap-x-4 text-[13px]">
        <CampaignFact icon="players" word="Employer">
          {contract.employer}
        </CampaignFact>
        <CampaignFact
          icon="clock"
          word="Time Left"
          data-testid="active-contract-days-remaining"
        >
          {contract.daysRemaining} days remaining
        </CampaignFact>
      </p>
      <div className="text-text-theme-secondary mt-2 text-xs">
        <span data-testid="active-contract-objectives-progress">
          {contract.battlesFought} / {contract.battlesTotal} battles fought
        </span>
        <div className="bg-surface-base mt-1 h-1.5 w-full rounded">
          <div
            className="h-1.5 rounded bg-sky-500"
            style={{ width: `${completionPct}%` }}
          />
        </div>
      </div>
    </CampaignPanel>
  );
}

export interface IFinancesCardProps {
  readonly campaignId: string;
  readonly summary: IFinancesSummary;
}

export function FinancesCard({
  campaignId,
  summary,
}: IFinancesCardProps): React.ReactElement {
  const dailyCosts = [
    { label: 'Salaries', id: 'salaries', amount: summary.dailySalariesAmount },
    {
      label: 'Maintenance',
      id: 'maintenance',
      amount: summary.dailyMaintenanceAmount,
    },
    {
      label: 'Loan Repayment',
      id: 'loan-repayment',
      amount: summary.dailyLoanRepaymentAmount,
    },
    { label: 'Total', id: 'total', amount: summary.dailyTotalAmount },
  ];
  return (
    <CampaignPanel
      level={3}
      title="Finances"
      data-testid="dashboard-card-finances"
      footer={
        <Link
          href={`/gameplay/campaigns/${campaignId}/finances`}
          className="text-sky-400 hover:text-sky-200"
        >
          View Ledger <AppIcon name="arrow-right" size="inline" />
        </Link>
      }
    >
      <p
        data-testid="finances-balance"
        className="text-text-theme-primary text-base font-semibold"
      >
        {summary.balanceFormatted}
      </p>
      <CampaignFactList
        className="mt-3"
        facts={dailyCosts.map(({ label, id, amount }) => ({
          label,
          value: (
            <span className="font-mono" data-testid={`finances-daily-${id}`}>
              {wholeCBills(amount)}/day
            </span>
          ),
        }))}
      />
      <p
        data-testid="finances-runway-days"
        className="text-text-theme-secondary mt-2 text-xs"
      >
        Runway:{' '}
        {summary.runwayDays === Number.POSITIVE_INFINITY
          ? '∞'
          : `${summary.runwayDays} days`}
      </p>
    </CampaignPanel>
  );
}
