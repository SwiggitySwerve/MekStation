import { render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaignOperationsSummary } from '@/lib/campaign/hooks/useCampaignDashboardSummary';

import { buttonClasses } from '@/components/ui';

import { OperationsQueueCard } from '../CampaignDashboardActivityCards';

const ATTENTION_SUMMARY: ICampaignOperationsSummary = {
  unresolvedCount: 4,
  statusLabel: '4 attention items',
  items: [
    {
      id: 'pending-battle-outcomes',
      title: 'Battle Outcome Waiting',
      detail:
        '1 result needs campaign application before the next clean day advance.',
      href: '/gameplay/campaigns/campaign-1/gm-ledger',
      ctaLabel: 'Open GM Ledger',
      priority: 'critical',
    },
    {
      id: 'salvage-review',
      title: 'Salvage Review',
      detail: '1 allocation still needs accept, decline, or GM correction.',
      href: '/gameplay/campaigns/campaign-1/salvage',
      ctaLabel: 'Review Salvage',
      priority: 'warning',
    },
    {
      id: 'repair-queue',
      title: 'Repair Queue Active',
      detail:
        '2 repair tickets can affect mission readiness and operating cost.',
      href: '/gameplay/campaigns/campaign-1/repair-bay',
      ctaLabel: 'Open Repair Bay',
      priority: 'warning',
    },
    {
      id: 'finance-runway',
      title: 'Funds Running Low',
      detail: '7 days of runway at the current daily cost estimate.',
      href: '/gameplay/campaigns/campaign-1/finances',
      ctaLabel: 'Review Finances',
      priority: 'critical',
    },
    {
      id: 'gm-audit-review',
      title: 'GM Corrections',
      detail:
        '1 approved correction can be reviewed without exposing private GM reasoning.',
      href: '/gameplay/campaigns/campaign-1/gm-ledger',
      ctaLabel: 'Review Ledger',
      priority: 'routine',
    },
  ],
};

describe('OperationsQueueCard', () => {
  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('marks browsing read only and keeps the ledger without repeating a banner result', () => {
    render(
      <OperationsQueueCard
        readOnly
        pendingInBanner
        summary={{
          ...ATTENTION_SUMMARY,
          unresolvedCount: 1,
          items: [
            ATTENTION_SUMMARY.items[0],
            {
              id: 'choose-contract',
              title: 'Choose a Contract',
              priority: 'ready',
              detail: 'A contract brings battles and pay.',
            },
          ],
        }}
      />,
    );
    expect(screen.queryByText('Ready')).toBeNull();
    expect(
      screen.getByRole('heading', { name: /View Contracts.*View Only/i }),
    ).toBeVisible();
    expect(screen.queryByText('Choose a Contract')).toBeNull();
    expect(screen.queryByText('Battle Outcome Waiting')).toBeNull();
    expect(screen.queryByText('Critical')).toBeNull();
    expect(screen.queryByTestId('operations-queue-status')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Open GM Ledger' }),
    ).toHaveAttribute('href', '/gameplay/campaigns/campaign-1/gm-ledger');
  });

  it('counts only the unresolved operations still in the queue', () => {
    render(<OperationsQueueCard pendingInBanner summary={ATTENTION_SUMMARY} />);
    expect(screen.getByTestId('operations-queue-status')).toHaveTextContent(
      '3 attention items',
    );
  });

  it('shows unresolved work, priority labels, and direct route links', () => {
    render(<OperationsQueueCard summary={ATTENTION_SUMMARY} />);

    expect(screen.getByTestId('dashboard-card-operations-queue')).toBeVisible();
    expect(screen.getByTestId('operations-queue-status')).toHaveTextContent(
      '4 attention items',
    );
    expect(
      screen.getByTestId('operations-queue-priority-pending-battle-outcomes'),
    ).toHaveTextContent('Critical');
    expect(
      screen.getByTestId('operations-queue-priority-salvage-review'),
    ).toHaveTextContent('Needs Attention');

    expect(
      screen.getByTestId('operations-queue-link-pending-battle-outcomes'),
    ).toHaveAttribute('href', '/gameplay/campaigns/campaign-1/gm-ledger');
    expect(
      screen.getByTestId('operations-queue-link-salvage-review'),
    ).toHaveAttribute('href', '/gameplay/campaigns/campaign-1/salvage');
    expect(
      screen.getByTestId('operations-queue-link-repair-queue'),
    ).toHaveAttribute('href', '/gameplay/campaigns/campaign-1/repair-bay');
    expect(
      screen.getByTestId('operations-queue-link-finance-runway'),
    ).toHaveAttribute('href', '/gameplay/campaigns/campaign-1/finances');
  });

  it('offers each next step as a button of touch size', () => {
    render(<OperationsQueueCard summary={ATTENTION_SUMMARY} />);
    const step = screen.getByRole('link', { name: 'Review Salvage' });
    expect(step).toHaveClass(...buttonClasses('secondary').split(' '));
  });

  it('caps the visible queue at four items so the dashboard stays scannable', () => {
    render(<OperationsQueueCard summary={ATTENTION_SUMMARY} />);

    expect(
      screen.queryByTestId('operations-queue-item-gm-audit-review'),
    ).not.toBeInTheDocument();
  });

  it('renders an empty state when no operations are waiting', () => {
    render(
      <OperationsQueueCard
        summary={{
          unresolvedCount: 0,
          statusLabel: 'No blockers',
          items: [],
        }}
      />,
    );

    expect(screen.getByTestId('operations-queue-empty')).toHaveTextContent(
      'No operational items are waiting.',
    );
    expect(
      screen.queryByTestId('operations-queue-status'),
    ).not.toBeInTheDocument();
  });
});
