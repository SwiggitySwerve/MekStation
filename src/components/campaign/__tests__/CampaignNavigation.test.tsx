import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import { axe } from '@/__tests__/helpers/axe';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { modeAvailability } from '@/lib/multiplayer/modeAvailability';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import { CampaignAvailabilityFooter } from '../CampaignAvailabilityFooter';
import { CampaignNavigation } from '../CampaignNavigation';

// The badge says "Host" only when the server match names this browser's
// signed-in player as its host, or this browser started the session.
beforeEach(() => {
  rememberHostedCoopMatch('match-host', 'pid_host');
  storeCoopCampaignToken({
    matchId: 'match-host',
    playerId: 'pid_host',
    wireToken: 'wire-host',
    displayName: 'Host',
  });
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ meta: { hostPlayerId: 'pid_host' } }),
  })) as unknown as typeof fetch;
});

describe('CampaignNavigation — Bays group', () => {
  it('links to all four bay surfaces', () => {
    render(
      <CampaignNavigation campaignId="campaign-1" currentPage="dashboard" />,
    );
    const baysGroup = screen.getByRole('group', { name: 'Bays' });
    expect(screen.getByTestId('campaign-nav-bays-group')).toHaveTextContent(
      'Bays',
    );
    expect(within(baysGroup).getByText('Mech Bay')).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-1/mech-bay',
    );
    expect(within(baysGroup).getByText('Repair Bay')).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-1/repair-bay',
    );
    expect(within(baysGroup).getByText('Medical Bay')).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-1/medical-bay',
    );
    expect(within(baysGroup).getByText('Salvage')).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-1/salvage',
    );
  });

  it('writes the names of the groups in the size of the tabs beside them', () => {
    render(
      <CampaignNavigation campaignId="campaign-1" currentPage="dashboard" />,
    );
    /** The text sizes an element sets from the tablet width on. */
    const sizes = (element: HTMLElement): string[] =>
      element.className
        .split(' ')
        .filter((part) => /^text-(xs|sm|base|lg)$/.test(part));
    const tab = sizes(screen.getByRole('link', { name: 'Personnel' }));
    for (const id of ['campaign-nav-bays-group', 'campaign-nav-command-group'])
      expect(sizes(screen.getByTestId(id))).toEqual(tab);
  });

  it('marks the active bay page with aria-current', () => {
    render(
      <CampaignNavigation campaignId="campaign-1" currentPage="repair-bay" />,
    );
    const baysGroup = screen.getByRole('group', { name: 'Bays' });
    expect(screen.getByTestId('campaign-nav-bays-group')).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(
      within(baysGroup).getByRole('link', { name: 'Repair Bay' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(within(baysGroup).getByText('Mech Bay')).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('still renders the core campaign tabs alongside the Bays group', () => {
    render(
      <CampaignNavigation campaignId="campaign-1" currentPage="dashboard" />,
    );
    for (const name of ['Dashboard', 'Personnel', 'Forces', 'Missions'])
      expect(screen.getByRole('link', { name })).toBeInTheDocument();
  });
});

describe('CampaignNavigation — Command group', () => {
  it('links to all command surfaces', () => {
    render(
      <CampaignNavigation campaignId="campaign-1" currentPage="dashboard" />,
    );
    const commandGroup = screen.getByRole('group', { name: 'Command' });
    expect(
      within(commandGroup).getByText('Personnel & Hiring'),
    ).toHaveAttribute('href', '/gameplay/campaigns/campaign-1/hiring');
    expect(within(commandGroup).getByText('Finances & Loans')).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-1/finances',
    );
    expect(within(commandGroup).getByText('Contract Market')).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-1/contract-market',
    );
    expect(within(commandGroup).getByText('GM Ledger')).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-1/gm-ledger',
    );
  });

  it('shows GM Ledger for co-op hosts', async () => {
    render(
      <CampaignNavigation
        campaignId="campaign-1"
        currentPage="dashboard"
        coopSession={createHostCoopSession('HOST1', 'match-host')}
      />,
    );
    const commandGroup = screen.getByRole('group', { name: 'Command' });
    expect(within(commandGroup).getByText('GM Ledger')).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-1/gm-ledger',
    );
    await waitFor(() =>
      expect(screen.getByTestId('coop-session-badge')).toHaveTextContent(
        'Co-op session: Host',
      ),
    );
  });

  it('hides GM Ledger for co-op guests', () => {
    render(
      <CampaignNavigation
        campaignId="campaign-1"
        currentPage="dashboard"
        coopSession={createGuestCoopSession('match-host', 'GUEST1')}
      />,
    );
    const commandGroup = screen.getByRole('group', { name: 'Command' });
    expect(
      within(commandGroup).queryByText('GM Ledger'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('coop-session-badge')).toHaveTextContent(
      'Co-op session: Guest',
    );
  });

  it('marks the active command page with aria-current', () => {
    render(
      <CampaignNavigation campaignId="campaign-1" currentPage="finances" />,
    );
    const commandGroup = screen.getByRole('group', { name: 'Command' });
    expect(screen.getByTestId('campaign-nav-command-group')).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(
      within(commandGroup).getByRole('link', { name: 'Finances & Loans' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      within(commandGroup).getByText('Personnel & Hiring'),
    ).not.toHaveAttribute('aria-current');
  });
});

describe('the section button of a phone', () => {
  const button = () => screen.getByRole('button', { name: /^Section:/ });

  it('names the current page and its place among all of them', () => {
    render(
      <CampaignNavigation campaignId="campaign-1" currentPage="finances" />,
    );
    expect(screen.getAllByRole('link', { name: /^(?!Back)/ })).toHaveLength(18);
    expect(button()).toHaveAccessibleName(
      'Section: Finances & Loans, 11 of 18',
    );
    expect(button()).toHaveTextContent(/^Finances & Loans$/);
    expect(button()).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens every page, those of Bays and Command under their names', () => {
    render(
      <CampaignNavigation campaignId="campaign-1" currentPage="finances" />,
    );
    fireEvent.click(button());
    expect(button()).toHaveAttribute('aria-expanded', 'true');
    for (const name of ['Bays', 'Command']) {
      const group = screen.getByRole('group', { name });
      expect(group).toHaveAttribute('open');
      expect(group.querySelector('summary')).toHaveAttribute('tabindex', '-1');
    }
    expect(
      screen.getByRole('link', { name: 'Finances & Loans' }),
    ).toHaveFocus();

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(button()).toHaveAttribute('aria-expanded', 'false');
    expect(button()).toHaveFocus();
    expect(screen.getByRole('group', { name: 'Bays' })).not.toHaveAttribute(
      'open',
    );
  });

  it('closes when a page is chosen', () => {
    render(
      <CampaignNavigation campaignId="campaign-1" currentPage="finances" />,
    );
    fireEvent.click(button());
    const link = screen.getByRole('link', { name: 'Forces' });
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    expect(button()).toHaveAttribute('aria-expanded', 'false');
  });

  it('has the way back to the campaign beside it, but not on the dashboard', () => {
    const { rerender } = render(
      <CampaignNavigation campaignId="campaign-1" currentPage="finances" />,
    );
    expect(
      screen.getByRole('link', { name: 'Back to Campaign' }),
    ).toHaveAttribute('href', '/gameplay/campaigns/campaign-1');

    rerender(
      <CampaignNavigation campaignId="campaign-1" currentPage="dashboard" />,
    );
    expect(screen.queryByRole('link', { name: 'Back to Campaign' })).toBeNull();

    rerender(
      <CampaignNavigation
        campaignId="campaign-1"
        currentPage="dashboard"
        belowCurrentPage
      />,
    );
    expect(
      screen.getByRole('link', { name: 'Back to Campaign' }),
    ).toBeInTheDocument();
  });

  it('leaves the co-op badge outside the list, so it shows while closed', () => {
    render(
      <CampaignNavigation
        campaignId="campaign-1"
        currentPage="missions"
        coopSession={createGuestCoopSession('match-host', 'GUEST1')}
      />,
    );
    expect(
      document
        .getElementById(button().getAttribute('aria-controls')!)!
        .contains(screen.getByTestId('coop-session-badge')),
    ).toBe(false);
  });
});

describe('co-op navigation availability', () => {
  afterEach(() => jest.restoreAllMocks());
  it.each(['preview', 'available'] as const)(
    'discloses a %s co-op campaign',
    async (status) => {
      jest.replaceProperty(modeAvailability.coop, 'status', status);
      render(
        <CampaignNavigation
          campaignId="campaign-1"
          currentPage="missions"
          coopSession={createHostCoopSession('ABCDEF', 'match-host')}
        />,
      );
      if (status === 'available')
        expect(
          screen.queryByText(modeAvailability.coop.sentence),
        ).not.toBeInTheDocument();
      else
        expect(screen.getByText(modeAvailability.coop.sentence)).toBeVisible();
      await waitFor(() =>
        expect(screen.getByTestId('coop-session-badge')).toHaveTextContent(
          'Host',
        ),
      );
    },
  );
});

it('labels the launch room code only for the host and shows the full preview warning on phones', () => {
  const { rerender } = render(
    <CampaignNavigation
      campaignId="campaign-1"
      currentPage="missions"
      missionLaunch
      coopSession={createHostCoopSession('ABC234', 'match-host')}
    />,
  );
  const badge = screen.getByTestId('coop-session-badge');
  expect(badge).toHaveTextContent(/Host.*Room Code.*ABC234/);
  expect(
    screen.getByText(modeAvailability.coop.sentence).closest('.hidden'),
  ).toBeNull();
  expect(screen.getAllByText('Preview')).toHaveLength(1);
  rerender(
    <CampaignNavigation
      campaignId="campaign-1"
      currentPage="missions"
      missionLaunch
      coopSession={createGuestCoopSession('match-host', 'ABC234')}
    />,
  );
  expect(badge).toHaveTextContent('Guest');
  expect(badge).not.toHaveTextContent(/Room Code|ABC234/);
  expect(screen.getByText(modeAvailability.coop.sentence)).toBeVisible();
});

it('labels the dashboard room for the host without making it look like an action', () => {
  const renderRole = (
    coopSession: React.ComponentProps<typeof CampaignNavigation>['coopSession'],
  ) => (
    <CampaignNavigation
      campaignId="campaign-1"
      currentPage="dashboard"
      availabilityInPage
      saveStatusInPage
      coopSession={coopSession}
    />
  );
  const { rerender } = render(
    renderRole(createHostCoopSession('ABC234', 'match-host')),
  );
  const badge = screen.getByTestId('coop-session-badge');
  expect(badge).toHaveTextContent(/Host.*Room Code.*ABC234/);
  expect(badge).not.toHaveClass('border');
  expect(badge).not.toHaveClass('uppercase');
  expect(badge).toHaveTextContent('Preview');
  rerender(renderRole(createGuestCoopSession('match-host', 'ABC234')));
  expect(badge).toHaveTextContent('Guest');
  expect(badge).not.toHaveTextContent(/Room Code|ABC234/);
});

it('keeps co-op navigation notices accessible', async () => {
  const { container } = render(
    <CampaignNavigation
      campaignId="campaign-1"
      currentPage="missions"
      coopSession={createHostCoopSession('ABCDEF', 'match-host')}
    />,
  );
  expect((await axe(container)).violations).toEqual([]);
});

it('associates the in-row mobile preview badge with the sentence below primary content', () => {
  const coopSession = createHostCoopSession('ROOT01');
  render(
    <>
      <CampaignNavigation
        campaignId="root-campaign"
        currentPage="dashboard"
        coopSession={coopSession}
      />
      <button>Primary action</button>
      <CampaignAvailabilityFooter
        campaignId="root-campaign"
        coopSession={coopSession}
      />
    </>,
  );
  const sentence = document.getElementById(
    'campaign-root-campaign-availability',
  );
  expect(sentence).toHaveTextContent(modeAvailability.coop.sentence);
  const badge = document.querySelector(
    '[aria-describedby="campaign-root-campaign-availability"]',
  );
  expect(badge).toHaveTextContent('Preview');
  expect(screen.getByTestId('coop-session-badge')).toHaveClass('text-xs');
  expect(
    screen
      .getByRole('button', { name: 'Primary action' })
      .compareDocumentPosition(sentence!),
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});
