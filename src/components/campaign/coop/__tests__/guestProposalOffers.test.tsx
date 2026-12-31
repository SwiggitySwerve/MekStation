/**
 * What a guest is offered to propose on each page: only what the host could
 * accept. No button is shown that cannot be used, and nothing is said twice.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IGuestProposal } from '@/types/campaign/CoopCampaign';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';

import {
  CampaignCoopRouteSurface,
  type CampaignCoopRouteId,
} from '../CampaignCoopRouteSurface';

/** Shows a guest's panel; the returned list fills with what is proposed. */
function showGuest(
  routeId: CampaignCoopRouteId,
  shared: { balance?: number; salvagePool?: number } = {},
): IGuestProposal[] {
  const proposed: IGuestProposal[] = [];
  render(
    <CampaignCoopRouteSurface
      campaign={{
        ...buildPopulatedCampaign(),
        coopSession: createGuestCoopSession('match-1', 'ROOMAA'),
      }}
      routeId={routeId}
      dashboardMount={routeId === 'dashboard'}
      guestMirrorSummary={{ status: 'synced', ...shared }}
      proposalTransport={(proposal) => {
        proposed.push(proposal);
        return new Promise(() => undefined);
      }}
    />,
  );
  return proposed;
}

describe('what a guest can propose', () => {
  it.each(['hiring', 'personnel', 'contract-market', 'repair-bay'] as const)(
    'offers nothing on the %s page and says only that it is up to date',
    (routeId) => {
      showGuest(routeId);
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByTestId('guest-proposal-surface')).toHaveTextContent(
        /^Up to date with the host’s shared updates\.$/,
      );
    },
  );

  it.each([
    [
      'finances',
      { balance: 50_000 },
      'Propose: Spend 50,000 C-bills',
      { kind: 'SpendFunds', payload: { amount: 50_000 } },
    ],
    [
      'mech-bay',
      { salvagePool: 100_000 },
      'Propose: Allocate 100,000 C-bills of Salvage',
      { kind: 'AllocateSalvage', payload: { value: 100_000 } },
    ],
  ] as const)(
    'on the %s page proposes the amount the button names',
    (routeId, shared, name, intent) => {
      const proposed = showGuest(routeId, shared);
      fireEvent.click(screen.getByRole('button', { name }));
      expect(proposed).toEqual([
        expect.objectContaining({
          intent: expect.objectContaining({
            kind: intent.kind,
            payload: expect.objectContaining(intent.payload),
          }),
        }),
      ]);
    },
  );

  it.each([
    ['finances', { balance: 49_999 }, /once the company has 50,000 C-bills/],
    ['mech-bay', { salvagePool: 0 }, /once the pool holds 100,000 C-bills/],
  ] as const)(
    'on the %s page says when a proposal becomes possible',
    (routeId, shared, why) => {
      showGuest(routeId, shared);
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByText(why)).toBeVisible();
    },
  );

  it('shows the dashboard no sync code words', () => {
    showGuest('dashboard', { balance: 5_000_000, salvagePool: 0 });
    const panel = screen.getByTestId(
      'campaign-coop-route-surface-guest-dashboard-banner',
    );
    expect(panel).toHaveTextContent('Balance5,000,000Salvage0');
    expect(panel).not.toHaveTextContent(/synced|\bseq\b|mutation|scoped/i);
  });
});
