/**
 * What the co-op panels say about the shared campaign. The save bar is the only
 * place that says whether the campaign is saved; these panels say what this
 * window receives, who decides, and to a guest who saves.
 */

import { cleanup, render, screen, within } from '@testing-library/react';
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

function showGuest(
  status: GuestStatus,
  lastRefusalCode: CampaignCoopRouteSurfaceProps['lastRefusalCode'] = null,
): HTMLElement {
  render(
    <CampaignCoopRouteSurface
      campaign={{
        ...buildPopulatedCampaign(),
        coopSession: createGuestCoopSession('match-1', 'ROOMAA'),
      }}
      routeId="dashboard"
      dashboardMount
      guestMirrorSummary={{ status, balance: 5_000_000, salvagePool: 0 }}
      lastRefusalCode={lastRefusalCode}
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
  it('reads out what this window receives, shows only trouble and says nothing about saving', () => {
    showHost();
    const status = screen.getByTestId('gm-lifecycle-state');
    expect(status).toHaveTextContent(
      /^This window receives guest proposals and shared updates\.$/,
    );
    // Players says who is connected. Here only trouble is worth a line.
    expect(status).toHaveClass('sr-only');
    expect(status).not.toHaveClass('border');
    expect(
      screen.getByTestId('campaign-coop-route-surface-host'),
    ).not.toHaveTextContent(SAVE_CLAIM);
  });

  it.each([
    ['reconnecting', 'reconnecting', /is being restored/i],
    ['closed', 'blocked', /no longer connected/i],
  ] as const)(
    'keeps the coloured box of a %s window',
    (connectionGap, state, words) => {
      showHost({ connectionGap });
      const status = screen.getByTestId('gm-lifecycle-state');
      expect(status).toHaveAttribute('data-state', state);
      expect(status).toHaveTextContent(words);
      expect(status).toHaveClass('border');
      expect(status).not.toHaveClass('sr-only');
    },
  );

  it('asks a signed-out host to sign in with one calm line, and lists nothing', () => {
    showHost({ connectionGap: 'signed-out' });
    const status = screen.getByTestId('gm-lifecycle-state');
    expect(status).toHaveTextContent(
      /^Sign in as host to receive shared updates and answer proposals\.$/,
    );
    // Shared Access says what is wrong and has the button; nothing is lost.
    expect(status).not.toHaveClass('border');
    expect(status).not.toHaveClass('sr-only');
    expect(status).toHaveAttribute('data-state', 'blocked');
    expect(screen.getAllByRole('status')).toContain(status);
    // What waits is unknown here, so nothing says that nothing does.
    expect(screen.queryByTestId('host-gm-review-empty')).toBeNull();
  });

  it('says in one line that no proposal waits', () => {
    showHost();
    const empty = screen.getByTestId('host-gm-review-empty');
    expect(empty).toHaveTextContent(/^None waiting\.$/);
    // Beside the title, and nothing below them but what only a reader hears.
    expect(empty.parentElement).toContainElement(
      screen.getByRole('heading', { name: 'Guest Proposals' }),
    );
    expect(
      empty.compareDocumentPosition(screen.getByTestId('gm-lifecycle-state')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([
    { connectionGap: 'closed' },
    { lastRefusalCode: 'PROJECTION_REBUILDING' },
  ] as const)(
    'promises no arrival and no decision while the window cannot take one: %o',
    (props) => {
      showHost(props);
      expect(screen.getByTestId('host-gm-review-empty')).toHaveTextContent(
        /^None in this window\.$/,
      );
    },
  );

  it('says that the host sees more where it lists who sees what, and nowhere else', () => {
    showHost();
    const panel = screen.getByRole('region', { name: 'Guest Proposals' });
    expect(panel).not.toHaveTextContent(/private/i);
    expect(panel).not.toHaveTextContent(
      /Host GM authority|GM-private|You resolve orders|You change this campaign/,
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
    expect(
      within(audit).getByTestId('host-command-authority-private'),
    ).toHaveTextContent(
      /^Only the host sees this list, private changes included\.$/,
    );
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
  it('names the live status, then what to ask of the one who saves, and offers no save', () => {
    const panel = showGuest('synced');
    const title = within(panel).getByRole('heading');
    expect(title).toHaveTextContent(/^Live with Host$/);
    expect(title).toHaveClass('text-card');
    const line = within(panel).getByRole('status');
    expect(line).toHaveTextContent(
      /^Up to date with the host’s shared updates\.$/,
    );
    expect(line).not.toHaveClass('border');
    // The action comes first and stands out, the reason follows it.
    const [action, reason] =
      within(panel).getByTestId('guest-save-owner').children;
    expect(action).toHaveTextContent(
      /^Ask the host to save before you leave\.$/,
    );
    // As large as the status, which says nothing of a save.
    expect(action).toHaveClass('text-card');
    expect(reason).toHaveTextContent(
      /^Only the host changes and saves this campaign\. You can’t see whether they have unsaved changes\.$/,
    );
    expect(reason).not.toHaveClass('font-semibold');
    // Nothing here knows whether or when the host saved, so nothing is green.
    expect(panel).not.toHaveTextContent(/\bsaved\b/i);
    expect(panel.outerHTML).not.toMatch(/emerald/);
    expect(within(panel).queryByRole('button')).toBeNull();
    expect(panel).not.toHaveTextContent(/campaign owner/);
  });

  it('is one flat block with the coloured edge of its state, like the host’s save bar', () => {
    const panel = showGuest('synced');
    expect(panel).toHaveClass('border-t-2', 'border-edge-box');
    expect(panel).not.toHaveClass('rounded-box');
    cleanup();
    expect(showGuest('reconnecting')).toHaveClass('border-amber-400');
    cleanup();
    expect(showGuest('behind')).toHaveClass('border-sky-400');
    cleanup();
    expect(showGuest('closed')).toHaveClass('border-red-500');
  });

  it('names a refusal in the title and keeps its reason in the box', () => {
    const panel = showGuest('synced', 'CAMPAIGN_NOT_CONVERGED');
    expect(within(panel).getByRole('heading')).toHaveTextContent(
      'Progress Paused',
    );
    expect(within(panel).getByRole('status')).toHaveTextContent(
      /paused until every participant catches up/,
    );
    expect(within(panel).getByRole('status')).toHaveClass('border');
    expect(panel).toHaveClass('border-red-500');
    expect(panel).not.toHaveTextContent(/Propose|Live with Host/);
  });

  it('tells the guest of an older server that changes may be missing, and what to propose', () => {
    const panel = showGuest('unconfirmed');
    const line = within(panel).getByRole('status');
    expect(line).toHaveTextContent(
      /^Connected to the session\. The latest changes may be missing here\.$/,
    );
    expect(line).toHaveClass('border');
    expect(panel.innerHTML).not.toMatch(/emerald/);
    expect(panel).toHaveTextContent(/Propose Spending/);
    expect(panel).not.toHaveTextContent(/up to date|\bsaved\b/i);
  });

  it('gives the status, who saves, what to propose and then the figures', () => {
    const panel = showGuest('synced');
    const order = [
      within(panel).getByRole('status'),
      within(panel).getByTestId('guest-save-owner'),
      within(panel).getByRole('link', { name: 'Propose Spending' }),
      within(panel).getByTestId('guest-mirror-sync-summary'),
      within(panel).getByTestId('guest-scoped-perspective-label'),
    ];
    order.slice(1).forEach((part, at) => {
      expect(
        order[at].compareDocumentPosition(part) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });
  });

  it('leaves the balance to Finances and keeps the salvage and the unit count', () => {
    expect(
      within(showGuest('synced')).getByTestId('guest-mirror-sync-summary'),
    ).toHaveTextContent(/^Salvage\s*0\s*Units\s*0$/);
  });

  it.each([
    ['connecting', true],
    ['closed', false],
  ] as const)(
    'waits for figures while a view may still come, but not once it is %s: %s',
    (status, waits) => {
      render(
        <CampaignCoopRouteSurface
          campaign={{
            ...buildPopulatedCampaign(),
            coopSession: createGuestCoopSession('match-1', 'ROOMAA'),
          }}
          routeId="dashboard"
          dashboardMount
          guestMirrorSummary={{ status }}
        />,
      );
      expect(screen.queryAllByText('Loading')).toHaveLength(waits ? 2 : 0);
    },
  );

  it('links the two pages where a guest may propose something', () => {
    const links = within(showGuest('synced')).getAllByRole('link');
    expect(
      links.map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      [
        'Propose Spending',
        expect.stringMatching(/^\/gameplay\/campaigns\/[^/]+\/finances$/),
      ],
      [
        'Propose Salvage',
        expect.stringMatching(/^\/gameplay\/campaigns\/[^/]+\/mech-bay$/),
      ],
    ]);
    cleanup();
    expect(within(showGuest('paused')).queryByRole('link')).toBeNull();
  });

  it.each([
    ['connecting', 'syncing'],
    ['reconnecting', 'reconnecting'],
    ['paused', 'paused'],
    ['missing-token', 'blocked'],
    ['closed', 'blocked'],
    ['behind', 'behind'],
  ] as const)(
    'does not call a %s view up to date or open to proposals, and still says who saves',
    (status, state) => {
      const panel = showGuest(status);
      const line = within(panel).getByRole('status');
      expect(line).toHaveAttribute('data-state', state);
      expect(line).toHaveClass('border');
      expect(panel).not.toHaveTextContent(
        /up to date|live view|campaign owner/i,
      );
      expect(panel).toHaveTextContent(/Only the host changes and saves/);
      expect(panel.innerHTML).not.toMatch(/emerald/);
      expect(panel).not.toHaveTextContent(/Propose/);
      expect(panel).toHaveTextContent(/private and not shown to you/);
    },
  );

  it('says only that access ended once it has', () => {
    const panel = showGuest('access-ended');
    expect(within(panel).getByRole('status')).toHaveTextContent(
      /ended your access/,
    );
    expect(panel).not.toHaveTextContent(
      /Only the host changes|Ask the host to save|unsaved|Balance/,
    );
  });
});
