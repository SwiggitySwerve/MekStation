import Link from 'next/link';
import React, { useId } from 'react';

import type {
  IActiveContractSummary,
  IFinancesSummary,
  IForceSnapshotSummary,
} from '@/lib/campaign/hooks/useCampaignDashboardSummary';

import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { generateContractName } from '@/lib/campaign/contracts/contractSelection';
import { formatCBills } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import { CampaignFactList } from '../CampaignFactList';
import { CampaignPanel } from '../CampaignPanel';
import { CampaignFact } from '../CampaignRow';
import { CampaignDashboardFigure } from './CampaignDashboardFigure';
import { CampaignDashboardLink } from './CampaignDashboardLink';

export interface IForceCountsProps {
  readonly campaignId: string;
  readonly snapshot: IForceSnapshotSummary;
}

/**
 * How many machines and people the force has. The figure looks like the mission
 * count above it; the word is the link. It stands under the figure on a phone
 * and beside it from 768 px.
 */
export function ForceCounts({
  campaignId,
  snapshot,
}: IForceCountsProps): React.ReactElement {
  const counts: readonly {
    id: string;
    page: string;
    word: string;
    count: number;
  }[] = [
    {
      id: 'unit-count',
      page: 'forces',
      word: snapshot.unitCount === 1 ? 'unit' : 'units',
      count: snapshot.unitCount,
    },
    {
      id: 'pilot-count',
      page: 'personnel',
      word: snapshot.pilotCount === 1 ? 'pilot' : 'pilots',
      count: snapshot.pilotCount,
    },
    {
      id: 'injured-count',
      page: 'medical-bay',
      word: 'injured',
      count: snapshot.injuredPilotCount,
    },
    {
      id: 'repair-depth',
      page: 'repair-bay',
      word: 'in repair',
      count: snapshot.unitsInRepair,
    },
  ];
  return (
    <ul
      aria-label="Roster totals"
      className="grid max-w-[560px] grid-cols-4 gap-x-2 text-sm tabular-nums"
    >
      {counts.map(({ id, page, word, count }) => (
        <li key={id}>
          <Link
            prefetch={false}
            data-testid={`force-snapshot-${id}`}
            href={`/gameplay/campaigns/${campaignId}/${page}`}
            className={`${CONTROL_HEIGHT} rounded-control focus-visible:ring-accent group flex items-center focus-visible:ring-2 focus-visible:outline-none`}
          >
            <span>
              <span className="text-text-theme-primary text-card">{count}</span>{' '}
              <span className="text-sky-400 capitalize group-hover:text-sky-200 group-hover:underline max-md:block">
                {word}
              </span>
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
}: IActiveContractCardProps): React.ReactElement | null {
  if (!summary.contract) return null;
  const { contract } = summary;
  // A name from the market ends with its employer: "Raid for House Davion".
  const namesEmployer = contract.name.endsWith(
    generateContractName('', contract.employer),
  );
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
        <CampaignDashboardLink
          href={`/gameplay/campaigns/${campaignId}/missions`}
        >
          View Missions
        </CampaignDashboardLink>
      }
    >
      <p className="text-text-theme-primary text-card">{contract.name}</p>
      <p className="text-text-theme-secondary flex flex-wrap gap-x-4 text-xs">
        {!namesEmployer && (
          <CampaignFact icon="players" word="Employer">
            {contract.employer}
          </CampaignFact>
        )}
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
          <div className="bg-surface-base rounded-tag mt-1 h-1.5 w-full">
            <div
              className="rounded-tag h-1.5 bg-sky-500"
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
  const costsId = useId();
  const { perDay, total, runwayDays, unknownRunningCosts } = summary.dailyCost;
  const endless = runwayDays === Number.POSITIVE_INFINITY;
  /** One cost as a line of the shared list. */
  const cost = (id: string, label: string, amount: number) => ({
    label,
    value: (
      <span className="tabular-nums" data-testid={`finances-daily-${id}`}>
        {formatCBills(amount)}
      </span>
    ),
  });
  return (
    <CampaignPanel
      level={3}
      title="Finances"
      data-testid="dashboard-card-finances"
      footer={
        <CampaignDashboardLink
          href={`/gameplay/campaigns/${campaignId}/finances`}
        >
          View Ledger
        </CampaignDashboardLink>
      }
    >
      <div className="flex flex-wrap gap-x-8 gap-y-2">
        <CampaignDashboardFigure
          label="Current Balance"
          data-testid="finances-balance"
        >
          {summary.balanceFormatted}
        </CampaignDashboardFigure>
        {!endless && (
          <CampaignDashboardFigure
            label="Money Lasts"
            data-testid="finances-runway-days"
          >
            {runwayDays.toLocaleString('en-US')}{' '}
            {runwayDays === 1 ? 'day' : 'days'}
          </CampaignDashboardFigure>
        )}
      </div>
      {endless ? (
        <p
          data-testid="finances-runway-days"
          className="text-text-theme-secondary mt-3 text-sm"
        >
          {unknownRunningCosts ? 'No known daily costs.' : 'No daily costs.'}
        </p>
      ) : (
        // The bills of a week or a month are spread over its days here. The
        // log names what one day really took.
        <div role="group" aria-labelledby={costsId} className="mt-3">
          <p id={costsId} className="text-text-theme-primary mb-1 text-sm">
            Average Cost per Day
          </p>
          {perDay.length > 0 && (
            <CampaignFactList
              // The shared list is written smaller than the lines around it here.
              className="*:text-sm"
              facts={perDay.map(({ id, label, amount }) =>
                cost(id, label, amount),
              )}
            />
          )}
          <CampaignFactList
            className="border-edge-box mt-1 border-t pt-1 font-semibold *:text-sm"
            facts={[cost('total', 'Total Cost', total)]}
          />
        </div>
      )}
      {unknownRunningCosts > 0 && (
        <p className="text-text-theme-secondary mt-1 text-sm">
          Excludes unknown running costs for{' '}
          {plural(unknownRunningCosts, 'unit')}.
        </p>
      )}
    </CampaignPanel>
  );
}
