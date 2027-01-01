import Link from 'next/link';
import React from 'react';

import type {
  CampaignOperationPriority,
  ICampaignOperationsSummary,
} from '@/lib/campaign/hooks/useCampaignDashboardSummary';

import { Badge, buttonClasses } from '@/components/ui';
import { LogSign } from '@/components/ui/Log';
import { plural } from '@/utils/formatting/plural';

import { CampaignPanel } from '../CampaignPanel';
import { CampaignRow } from '../CampaignRow';
import { CampaignDashboardLink } from './CampaignDashboardLink';

export { ActivityLogCard } from './CampaignDashboardActivityLogCard';

/**
 * A free choice has no tag: its title and its button say all of it. A warning
 * has a sign before its title.
 */
const OPERATION_PRIORITY: Record<
  Exclude<CampaignOperationPriority, 'ready' | 'warning'>,
  {
    readonly label: string;
    readonly variant: 'red' | 'muted';
  }
> = {
  critical: { label: 'Critical', variant: 'red' },
  routine: { label: 'Review', variant: 'muted' },
};

/** The title of an operation that needs attention, after an amber sign that says so. */
function warned({
  id,
  title,
}: ICampaignOperationsSummary['items'][number]): React.ReactElement {
  return (
    <>
      <span data-testid={`operations-queue-priority-${id}`}>
        <LogSign
          icon="warning"
          word="Needs Attention:"
          title="Needs Attention"
          className="text-amber-300"
        />
      </span>{' '}
      {title}
    </>
  );
}

export interface IOperationsQueueCardProps {
  readonly summary: ICampaignOperationsSummary;
  readonly readOnly?: boolean;
  /** The reader is a guest: the host takes the contracts. */
  readonly waitsForHost?: boolean;
  readonly pendingInBanner?: boolean;
}

export function OperationsQueueCard({
  summary,
  readOnly,
  waitsForHost,
  pendingInBanner,
}: IOperationsQueueCardProps): React.ReactElement {
  const pending = pendingInBanner
    ? summary.items.find((item) => item.id === 'pending-battle-outcomes')
    : undefined;
  const remaining = summary.unresolvedCount - (pending ? 1 : 0);
  const visibleItems = summary.items
    .filter((item) => item !== pending)
    .slice(0, 4);
  // A contract in progress has its own panel. Otherwise the choice belongs
  // with the work to do, including when four more urgent items take its place.
  const choice = summary.items.find((item) => item.id === 'choose-contract');
  const emptyContract = (
    <span data-testid="active-contract-empty">No active contract.</span>
  );
  const choiceBelowQueue = choice && !visibleItems.includes(choice);

  return (
    <CampaignPanel
      level={3}
      title="Operations Queue"
      className={choice && 'lg:col-span-2'}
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
        (remaining > 0 || choiceBelowQueue) && (
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {remaining > 0 && (
              <span data-testid="operations-queue-status">
                {pending
                  ? plural(remaining, 'attention item')
                  : summary.statusLabel}
              </span>
            )}
            {choiceBelowQueue && emptyContract}
          </div>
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
            const viewOnly = readOnly && item === choice;
            const waiting = viewOnly && waitsForHost;
            const tag = viewOnly
              ? ({ label: 'View Only', variant: 'slate' } as const)
              : item.priority !== 'ready' &&
                item.priority !== 'warning' &&
                OPERATION_PRIORITY[item.priority];
            const facts =
              item === choice ? (
                <span>
                  {emptyContract} {item.detail}
                </span>
              ) : (
                item.detail
              );
            return (
              <CampaignRow
                key={item.id}
                data-testid={`operations-queue-item-${item.id}`}
                level={4}
                title={
                  waiting
                    ? 'Waiting for the host to choose a contract.'
                    : viewOnly
                      ? 'Contracts'
                      : item.priority === 'warning'
                        ? warned(item)
                        : item.title
                }
                facts={!waiting && (viewOnly ? emptyContract : facts)}
                actions={
                  <>
                    {!waiting && tag && (
                      <Badge
                        size="sm"
                        variant={tag.variant}
                        data-testid={`operations-queue-priority-${item.id}`}
                      >
                        {tag.label}
                      </Badge>
                    )}
                    {item.href && viewOnly && (
                      <CampaignDashboardLink
                        href={item.href}
                        data-testid={`operations-queue-link-${item.id}`}
                      >
                        View Contracts
                      </CampaignDashboardLink>
                    )}
                    {item.href && !viewOnly && (
                      <Link
                        prefetch={false}
                        href={item.href}
                        data-testid={`operations-queue-link-${item.id}`}
                        className={buttonClasses('secondary')}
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
