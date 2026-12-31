import Link from 'next/link';
import React from 'react';

import type {
  CampaignOperationPriority,
  ICampaignOperationsSummary,
} from '@/lib/campaign/hooks/useCampaignDashboardSummary';

import { Badge, buttonClasses } from '@/components/ui';
import { plural } from '@/utils/formatting/plural';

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
  readonly summary: ICampaignOperationsSummary;
  readonly readOnly?: boolean;
  readonly pendingInBanner?: boolean;
}

export function OperationsQueueCard({
  summary,
  readOnly,
  pendingInBanner,
}: IOperationsQueueCardProps): React.ReactElement {
  const pending = pendingInBanner
    ? summary.items.find((item) => item.id === 'pending-battle-outcomes')
    : undefined;
  const remaining = summary.unresolvedCount - (pending ? 1 : 0);
  const visibleItems = summary.items
    .filter((item) => item !== pending)
    .slice(0, 4);

  return (
    <CampaignPanel
      level={3}
      title="Operations Queue"
      data-testid="dashboard-card-operations-queue"
      footer={
        pending?.href && (
          <Link
            prefetch={false}
            href={pending.href}
            className="inline-flex min-h-8 items-center text-sky-400 hover:text-sky-200 pointer-coarse:min-h-11"
          >
            {pending.ctaLabel}
          </Link>
        )
      }
      note={
        remaining > 0 && (
          <span data-testid="operations-queue-status">
            {pending
              ? plural(remaining, 'attention item')
              : summary.statusLabel}
          </span>
        )
      }
    >
      {visibleItems.length === 0 ? (
        <p
          data-testid="operations-queue-empty"
          className="text-text-theme-secondary text-sm"
        >
          {pending
            ? 'No other operations are waiting.'
            : 'No operational items are waiting.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {visibleItems.map((item) => {
            const viewOnly = readOnly && item.priority === 'ready';
            const priority = OPERATION_PRIORITY[item.priority];
            return (
              <CampaignRow
                key={item.id}
                data-testid={`operations-queue-item-${item.id}`}
                level={4}
                title={
                  viewOnly ? (
                    <span className="flex flex-wrap items-center gap-2">
                      {item.id === 'choose-contract'
                        ? 'View Contracts'
                        : item.title}
                      <span
                        data-testid={`operations-queue-priority-${item.id}`}
                        className="text-amber-300"
                      >
                        View Only
                      </span>
                    </span>
                  ) : (
                    item.title
                  )
                }
                facts={item.detail}
                actions={
                  <>
                    {!viewOnly && (
                      <Badge
                        size="sm"
                        variant={priority.variant}
                        data-testid={`operations-queue-priority-${item.id}`}
                      >
                        {priority.label}
                      </Badge>
                    )}
                    {item.href && (
                      <Link
                        prefetch={false}
                        href={item.href}
                        data-testid={`operations-queue-link-${item.id}`}
                        className={buttonClasses()}
                      >
                        {item.ctaLabel}
                      </Link>
                    )}
                  </>
                }
              />
            );
          })}
        </ul>
      )}
    </CampaignPanel>
  );
}
