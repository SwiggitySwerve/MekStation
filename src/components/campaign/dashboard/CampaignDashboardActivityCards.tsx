import Link from 'next/link';
import React from 'react';

import type {
  CampaignOperationPriority,
  ICampaignOperationsSummary,
  IDayAdvanceSummary,
} from '@/lib/campaign/hooks/useCampaignDashboardSummary';

import { Badge, Button } from '@/components/ui';
import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

import { CampaignLinkButton } from '../CampaignLinkButton';
import { CampaignPanel } from '../CampaignPanel';
import { CampaignRow } from '../CampaignRow';

export { ActivityLogCard } from './CampaignDashboardActivityLogCard';

const OPERATION_PRIORITY: Record<
  CampaignOperationPriority,
  {
    readonly label: string;
    readonly variant: 'red' | 'warning' | 'success' | 'muted';
  }
> = {
  critical: { label: 'Critical', variant: 'red' },
  warning: { label: 'Needs Attention', variant: 'warning' },
  ready: { label: 'Ready', variant: 'success' },
  routine: { label: 'Review', variant: 'muted' },
};

export interface IOperationsQueueCardProps {
  readonly campaignId: string;
  readonly summary: ICampaignOperationsSummary;
}

export function OperationsQueueCard({
  campaignId,
  summary,
}: IOperationsQueueCardProps): React.ReactElement {
  const visibleItems = summary.items.slice(0, 4);

  return (
    <CampaignPanel
      level={3}
      title="Operations Queue"
      data-testid="dashboard-card-operations-queue"
      note={
        <span data-testid="operations-queue-status">{summary.statusLabel}</span>
      }
      actions={
        <Badge size="sm" data-testid="operations-queue-count">
          {summary.unresolvedCount}
        </Badge>
      }
      footer={
        <Link
          href={`/gameplay/campaigns/${campaignId}/log`}
          className="text-sky-400 hover:text-sky-200"
        >
          View Campaign Log
        </Link>
      }
    >
      {visibleItems.length === 0 ? (
        <p
          data-testid="operations-queue-empty"
          className="text-text-theme-secondary text-sm"
        >
          No operational items are waiting.
        </p>
      ) : (
        <ul className="space-y-2">
          {visibleItems.map((item) => (
            <li key={item.id} data-testid={`operations-queue-item-${item.id}`}>
              <CampaignRow
                level={4}
                title={item.title}
                facts={item.detail}
                actions={
                  <Badge
                    size="sm"
                    variant={OPERATION_PRIORITY[item.priority].variant}
                    data-testid={`operations-queue-priority-${item.id}`}
                  >
                    {OPERATION_PRIORITY[item.priority].label}
                  </Badge>
                }
              >
                <Link
                  href={item.href}
                  data-testid={`operations-queue-link-${item.id}`}
                  className="mt-1 inline-block text-[13px] text-sky-400 hover:text-sky-200"
                >
                  {item.ctaLabel}
                </Link>
              </CampaignRow>
            </li>
          ))}
        </ul>
      )}
    </CampaignPanel>
  );
}

export interface IDayAdvanceCardProps {
  readonly summary: IDayAdvanceSummary;
  readonly onAdvanceDay: () => void;
  readonly onAdvanceWeek: () => void;
  /** A day advance is in flight: both buttons are disabled. */
  readonly isAdvancing?: boolean;
}

export function DayAdvanceCard({
  summary,
  onAdvanceDay,
  onAdvanceWeek,
  isAdvancing = false,
}: IDayAdvanceCardProps): React.ReactElement {
  const dateLabel = summary.currentDate.toISOString().slice(0, 10);
  return (
    <CampaignPanel
      level={3}
      title="Day Advance"
      data-testid="dashboard-card-day-advance"
    >
      <p
        data-testid="day-advance-current-date"
        className="text-text-theme-primary font-mono text-base"
      >
        {dateLabel}
      </p>
      <div className="mt-3 flex flex-col gap-2">
        <Button
          size="sm"
          data-testid="day-advance-one-day"
          onClick={onAdvanceDay}
          disabled={isAdvancing}
        >
          Advance One Day
        </Button>
        <Button
          size="sm"
          data-testid="day-advance-one-week"
          onClick={onAdvanceWeek}
          disabled={isAdvancing}
        >
          Advance One Week
        </Button>
      </div>
      {summary.pendingEventPreview ? (
        <p
          data-testid="day-advance-event-preview"
          className="mt-2 text-xs text-amber-300"
        >
          {summary.pendingEventPreview}
        </p>
      ) : (
        <p
          data-testid="day-advance-no-pending"
          className="text-text-theme-muted mt-2 text-xs"
        >
          No events upcoming.
        </p>
      )}
    </CampaignPanel>
  );
}

const QUICK_ACTIONS: readonly {
  id: string;
  page: string;
  icon: AppIconName;
  label: string;
}[] = [
  { id: 'hire-pilot', page: 'hiring', icon: 'add-person', label: 'Hire Pilot' },
  {
    id: 'browse-contracts',
    page: 'contract-market',
    icon: 'mission',
    label: 'Browse Contracts',
  },
  {
    id: 'refit-mech',
    page: 'mech-bay',
    icon: 'customizer',
    label: 'Refit Mech',
  },
  { id: 'open-salvage', page: 'salvage', icon: 'hand', label: 'Open Salvage' },
];

export interface IQuickActionsCardProps {
  readonly campaignId: string;
}

export function QuickActionsCard({
  campaignId,
}: IQuickActionsCardProps): React.ReactElement {
  return (
    <CampaignPanel
      level={3}
      title="Quick Actions"
      data-testid="dashboard-card-quick-actions"
    >
      <div className="grid grid-cols-2 gap-2">
        {QUICK_ACTIONS.map(({ id, page, icon, label }) => (
          <CampaignLinkButton
            key={id}
            data-testid={`quick-action-${id}`}
            href={`/gameplay/campaigns/${campaignId}/${page}`}
            className="!justify-start"
          >
            <AppIcon name={icon} size="inline" />
            {label}
          </CampaignLinkButton>
        ))}
      </div>
    </CampaignPanel>
  );
}
