import Link from 'next/link';
import React from 'react';

import type {
  CampaignOperationPriority,
  ICampaignOperationsSummary,
} from '@/lib/campaign/hooks/useCampaignDashboardSummary';

import { Badge } from '@/components/ui';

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
}

export function OperationsQueueCard({
  summary,
}: IOperationsQueueCardProps): React.ReactElement {
  const visibleItems = summary.items.slice(0, 4);

  return (
    <CampaignPanel
      level={3}
      title="Operations Queue"
      data-testid="dashboard-card-operations-queue"
      note={
        summary.unresolvedCount > 0 && (
          <span data-testid="operations-queue-status">
            {summary.statusLabel}
          </span>
        )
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
            <CampaignRow
              key={item.id}
              data-testid={`operations-queue-item-${item.id}`}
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
              {item.href ? (
                <Link
                  prefetch={false}
                  href={item.href}
                  data-testid={`operations-queue-link-${item.id}`}
                  className="mt-1 inline-block text-[13px] text-sky-400 hover:text-sky-200 pointer-coarse:py-3"
                >
                  {item.ctaLabel}
                </Link>
              ) : null}
            </CampaignRow>
          ))}
        </ul>
      )}
    </CampaignPanel>
  );
}
