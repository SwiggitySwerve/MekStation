import { render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaignOperationsSummary } from '@/lib/campaign/hooks/useCampaignDashboardSummary';

import { buttonClasses } from '@/components/ui';

import { OperationsQueueCard } from '../CampaignDashboardActivityCards';
import { FinancesCard } from '../CampaignDashboardSummaryCards';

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

/** The class names of the link to the ledger, which every link to read more shares. */
function ledgerLinkLook(): string {
  const { unmount } = render(
    <FinancesCard
      campaignId="campaign-1"
      summary={{
        balanceFormatted: '0 C-bills',
        dailyCost: {
          perDay: [],
          total: 0,
          bills: [],
          unknownRunningCosts: 0,
          runwayDays: Infinity,
        },
      }}
    />,
  );
  const look = screen.getByRole('link', { name: 'View Ledger' }).className;
  unmount();
  return look;
}

describe('OperationsQueueCard', () => {
  const CHOOSE_CONTRACT = {
    id: 'choose-contract',
    title: 'Choose a Contract',
    priority: 'ready',
    detail: 'Find battles and earn pay.',
    href: '/gameplay/campaigns/campaign-1/contract-market',
    ctaLabel: 'Browse Contracts',
  } as const;

  it('puts the empty contract status beside the action that resolves it', () => {
    render(
      <OperationsQueueCard
        summary={{
          unresolvedCount: 0,
          statusLabel: 'No blockers',
          items: [CHOOSE_CONTRACT],
        }}
      />,
    );
    const row = screen.getByTestId('operations-queue-item-choose-contract');
    expect(row).toContainElement(screen.getByTestId('active-contract-empty'));
    expect(row).toContainElement(
      screen.getByRole('heading', { name: CHOOSE_CONTRACT.title }),
    );
    expect(row).toHaveTextContent(CHOOSE_CONTRACT.detail);
    expect(row).toHaveTextContent('No active contract');
    expect(row).toContainElement(
      screen.getByRole('link', { name: 'Browse Contracts' }),
    );
    expect(screen.getByTestId('dashboard-card-operations-queue')).toHaveClass(
      'lg:col-span-2',
    );
  });

  it('leaves the free choice to its title and button, and keeps every tag that adds something', () => {
    const items = [...ATTENTION_SUMMARY.items.slice(1, 3), CHOOSE_CONTRACT];
    const routine = ATTENTION_SUMMARY.items[4];
    render(
      <OperationsQueueCard
        summary={{
          unresolvedCount: 2,
          statusLabel: '2 attention items',
          items: [...items, routine],
        }}
      />,
    );
    const row = screen.getByTestId('operations-queue-item-choose-contract');
    expect(row.textContent).toBe(
      'Choose a ContractNo active contract. Find battles and earn pay.Browse Contracts',
    );
    // A sign before the title: an amber tag beside a button looked like one.
    const repairs = screen.getByTestId(
      'operations-queue-priority-repair-queue',
    );
    expect(repairs).toHaveTextContent('Needs Attention');
    expect(
      screen.getByRole('heading', { name: /Repair Queue Active$/ }),
    ).toContainElement(repairs);
    expect(screen.getAllByTitle('Needs Attention')).toHaveLength(2);
    for (const word of screen.getAllByText('Needs Attention:'))
      expect(word).toHaveClass('sr-only');
    expect(repairs.querySelector('[data-icon-name]')).toHaveAttribute(
      'data-icon-name',
      'warning',
    );
    expect(
      screen.getByTestId('operations-queue-priority-gm-audit-review'),
    ).toHaveTextContent('Review');
  });

  // A quiet button without a frame looked like a label beside "View Ledger".
  it.each([
    ['a guest', true],
    ['the owner of a damaged campaign', false],
  ])('shows %s the offers through a link like the ledger', (_who, waits) => {
    const look = ledgerLinkLook();
    render(
      <OperationsQueueCard
        readOnly
        waitsForHost={waits}
        summary={{
          unresolvedCount: 0,
          statusLabel: 'No blockers',
          items: [CHOOSE_CONTRACT],
        }}
      />,
    );
    const offers = screen.getByRole('link', { name: 'View Contracts' });
    expect(offers.className).toBe(look);
    expect(offers).toHaveClass('text-sm', 'text-sky-400');
    expect(offers.querySelector('svg')).not.toBeNull();
    expect(offers).toHaveAttribute('href', CHOOSE_CONTRACT.href);
  });

  it('keeps the contract status when four more urgent actions fill the queue', () => {
    render(
      <OperationsQueueCard
        summary={{
          ...ATTENTION_SUMMARY,
          items: [...ATTENTION_SUMMARY.items, CHOOSE_CONTRACT],
        }}
      />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByTestId('active-contract-empty')).toHaveTextContent(
      'No active contract',
    );
    expect(screen.getByTestId('operations-queue-status')).toHaveTextContent(
      '4 attention items',
    );
  });

  it('tells a guest once that the host chooses, beside a link to read the offers', () => {
    render(
      <OperationsQueueCard
        readOnly
        waitsForHost
        summary={{
          unresolvedCount: 0,
          statusLabel: 'No blockers',
          items: [CHOOSE_CONTRACT],
        }}
      />,
    );
    const row = screen.getByTestId('operations-queue-item-choose-contract');
    expect(row.textContent).toBe(
      'Waiting for the host to choose a contract.View Contracts',
    );
    expect(
      screen.getByRole('link', { name: 'View Contracts' }),
    ).toHaveAttribute('href', CHOOSE_CONTRACT.href);
    // Yellow is the next step, and a guest has none here.
    expect(row.innerHTML).not.toMatch(/amber|accent\/|warning/);
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('marks a damaged campaign view only, without waiting for a host', () => {
    render(
      <OperationsQueueCard
        readOnly
        pendingInBanner
        summary={{
          ...ATTENTION_SUMMARY,
          unresolvedCount: 1,
          items: [ATTENTION_SUMMARY.items[0], CHOOSE_CONTRACT],
        }}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Contracts' })).toBeVisible();
    const state = screen.getByTestId(
      'operations-queue-priority-choose-contract',
    );
    expect(state).toHaveTextContent('View Only');
    expect(state).not.toHaveClass('text-amber-300');
    expect(screen.queryByText(/host/i)).toBeNull();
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
    expect(screen.getAllByText('Critical')[0]).not.toHaveClass('sr-only');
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
