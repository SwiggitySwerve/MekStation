import Link from 'next/link';
import React from 'react';

import type {
  IActiveContractSummary,
  IFinancesSummary,
  IForceSnapshotSummary,
} from '@/lib/campaign/hooks/useCampaignDashboardSummary';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { wholeCBills } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import { CampaignFactList } from '../CampaignFactList';
import { CampaignPanel } from '../CampaignPanel';
import { CampaignFact } from '../CampaignRow';

export interface IForceCountsProps {
  readonly campaignId: string;
  readonly snapshot: IForceSnapshotSummary;
}

/** How many machines and people the force has, each a link to their page. */
export function ForceCounts({
  campaignId,
  snapshot,
}: IForceCountsProps): React.ReactElement {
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
      word: snapshot.mechCount === 1 ? 'mech' : 'mechs',
      count: snapshot.mechCount,
    },
    {
      id: 'pilot-count',
      page: 'personnel',
      icon: 'pilot',
      word: snapshot.pilotCount === 1 ? 'pilot' : 'pilots',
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
      count: snapshot.unitsInRepair,
    },
  ];
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1">
      {counts.map(({ id, page, icon, word, count }) => (
        <li key={id}>
          <Link
            prefetch={false}
            data-testid={`force-snapshot-${id}`}
            href={`/gameplay/campaigns/${campaignId}/${page}`}
            className="inline-flex items-center gap-1.5 text-sky-400 hover:text-sky-200 pointer-coarse:min-h-11"
          >
            <AppIcon name={icon} size="inline" />
            <span>
              {count} {word}
            </span>
          </Link>
        </li>
      ))}
    </ul>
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
        <p
          data-testid="active-contract-empty"
          className="text-text-theme-secondary text-sm"
        >
          No active contract.
        </p>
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
          prefetch={false}
          href={`/gameplay/campaigns/${campaignId}/missions`}
          className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-200 pointer-coarse:min-h-11"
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
          {contract.startsInDays === undefined
            ? `${plural(contract.daysRemaining, 'day')} remaining`
            : `Starts in ${plural(contract.startsInDays, 'day')}`}
        </CampaignFact>
      </p>
      <div className="text-text-theme-secondary mt-2 text-xs">
        <span data-testid="active-contract-objectives-progress">
          {contract.battlesTotal > 0
            ? `${contract.battlesFought} / ${contract.battlesTotal} battles fought`
            : 'No battles yet'}
        </span>
        {contract.battlesTotal > 0 && (
          <div className="bg-surface-base mt-1 h-1.5 w-full rounded">
            <div
              className="h-1.5 rounded bg-sky-500"
              style={{ width: `${completionPct}%` }}
            />
          </div>
        )}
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
          prefetch={false}
          href={`/gameplay/campaigns/${campaignId}/finances`}
          className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-200 pointer-coarse:min-h-11"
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
          : plural(summary.runwayDays, 'day')}
      </p>
    </CampaignPanel>
  );
}
