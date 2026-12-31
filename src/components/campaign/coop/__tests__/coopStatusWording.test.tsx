/**
 * What the co-op panels say about the shared campaign. The save bar is the only
 * place that says whether the campaign is saved; these panels say what this
 * window receives, who decides, and to a guest who saves.
 */

import { render, screen, within } from '@testing-library/react';
import React from 'react';

import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import {
  CampaignCoopRouteSurface,
  type CampaignCoopRouteSurfaceProps,
} from '../CampaignCoopRouteSurface';

type GuestStatus = NonNullable<
  CampaignCoopRouteSurfaceProps['guestMirrorSummary']
>['status'];

/** Words that belong to the save bar, or read as if it had spoken. */
const SAVE_CLAIM = /\bsaved\b|up to date/i;

function showHost(props: Partial<CampaignCoopRouteSurfaceProps> = {}): void {
  render(
    <CampaignCoopRouteSurface
      campaign={{
        ...buildPopulatedCampaign(),
        coopSession: createHostCoopSession('ROOMAA'),
      }}
      routeId="dashboard"
      dashboardMount
      {...props}
    />,
  );
}

function showGuest(status: GuestStatus): HTMLElement {
  render(
    <CampaignCoopRouteSurface
      campaign={{
        ...buildPopulatedCampaign(),
        coopSession: createGuestCoopSession('match-1', 'ROOMAA'),
      }}
      routeId="dashboard"
      dashboardMount
      guestMirrorSummary={{ status, balance: 5_000_000, salvagePool: 0 }}
    />,
  );
  return screen.getByRole('region', { name: 'Shared Status' });
}

const fundsChanged = {
  type: 'FundsChanged',
  sequence: 1,
  campaignId: 'campaign-1',
  ts: '2026-08-23T10:00:00.000Z',
  authorPlayerId: 'pid-host',
  scope: 'gm',
  payload: {},
} as unknown as ICampaignEvent;

describe('the host’s co-op panel', () => {
  it('says what this window receives and nothing about saving', () => {
    showHost();
    const status = screen.getByTestId('gm-lifecycle-state');
    expect(status).toHaveTextContent(
      /^This window receives guest proposals and shared updates\.$/,
    );
    // Green beside "Unsaved Changes" reads as saved.
    expect(status).not.toHaveClass('border');
    expect(status.className).not.toMatch(/emerald/);
    expect(
      screen.getByTestId('campaign-coop-route-surface-host'),
    ).not.toHaveTextContent(SAVE_CLAIM);
  });

  it.each([
    ['reconnecting', 'reconnecting', /is being restored/i],
    ['signed-out', 'blocked', /not signed in as the host/i],
    ['closed', 'blocked', /no longer connected/i],
  ] as const)(
    'keeps the coloured box of a %s window',
    (connectionGap, state, words) => {
      showHost({ connectionGap });
      const status = screen.getByTestId('gm-lifecycle-state');
      expect(status).toHaveAttribute('data-state', state);
      expect(status).toHaveTextContent(words);
      expect(status).toHaveClass('border');
    },
  );

  it('says the host’s part in plain words, once', () => {
    showHost();
    const panel = screen.getByRole('region', { name: 'Guest Proposals' });
    expect(panel).toHaveTextContent(
      /You change this campaign and decide on each guest proposal\. You also see private details\./,
    );
    expect(panel).not.toHaveTextContent(
      /Host GM authority|GM-private|You resolve orders/,
    );
  });

  it('keeps who sees each change in the same panel, folded', () => {
    showHost({ auditEvents: [fundsChanged] });
    const panel = screen.getByRole('region', { name: 'Guest Proposals' });
    const audit = within(panel).getByTestId('gm-scope-audit');
    expect(audit).not.toHaveAttribute('open');
    expect(audit.querySelector('summary')).toHaveTextContent(
      /^Who Can See Recent Changes$/,
    );
    expect(within(audit).getByText('GM Only')).toBeInTheDocument();
    expect(screen.getAllByRole('region')).toEqual([panel]);
  });

  it('shows the reason of a refusal once and still ties it to the button', () => {
    showHost({
      lastRefusalCode: 'PROJECTION_REBUILDING',
      pendingProposals: [
        {
          proposal: {
            proposalId: 'p1',
            campaignId: 'campaign-1',
            proposingPlayerId: 'guest-player',
            ts: '2026-05-19T10:00:00.000Z',
            intent: {
              kind: 'SpendFunds',
              campaignId: 'campaign-1',
              intentId: 'intent-p1',
              payload: { amount: 80_000, reason: 'Refit' },
            },
          },
          balanceAtSubmit: 600_000,
          relevantStanding: null,
          effectSummary: 'Spend 80,000 C-bills — Refit',
        },
      ],
    });
    const reason = screen.getByTestId('gm-lifecycle-state').textContent ?? '';
    expect(screen.getByTestId('approve-p1')).toHaveAccessibleDescription(
      reason,
    );
    expect(screen.getByTestId('gm-command-blocked-reason')).toHaveClass(
      'sr-only',
    );
  });
});

describe('the guest’s shared status', () => {
  it('names the live status, says that the host saves and offers no save', () => {
    const panel = showGuest('synced');
    expect(within(panel).getByRole('status')).toHaveTextContent(
      /^Up to date with the host’s shared updates\.$/,
    );
    expect(panel).toHaveTextContent(
      /Only the host changes and saves this campaign\./,
    );
    // Nothing here knows whether or when the host saved.
    expect(panel).not.toHaveTextContent(/\bsaved\b/i);
    expect(within(panel).queryByRole('button')).toBeNull();
    expect(panel).not.toHaveTextContent(/campaign owner/);
  });

  it.each([
    ['connecting', 'syncing'],
    ['reconnecting', 'reconnecting'],
    ['paused', 'paused'],
    ['missing-token', 'blocked'],
  ] as const)(
    'does not call a %s view up to date, and still says who saves',
    (status, state) => {
      const panel = showGuest(status);
      const line = within(panel).getByRole('status');
      expect(line).toHaveAttribute('data-state', state);
      expect(line).toHaveClass('border');
      expect(line).not.toHaveTextContent(/up to date|campaign owner/i);
      expect(panel).toHaveTextContent(/Only the host changes and saves/);
    },
  );

  it('says only that access ended once it has', () => {
    const panel = showGuest('access-ended');
    expect(within(panel).getByRole('status')).toHaveTextContent(
      /ended your access/,
    );
    expect(panel).not.toHaveTextContent(/Only the host changes|Balance/);
  });
});
