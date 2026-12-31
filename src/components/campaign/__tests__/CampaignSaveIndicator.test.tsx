import { act, cleanup, render, screen } from '@testing-library/react';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  noteCampaignBlocked,
  useCampaignDamageStore,
} from '@/stores/campaign/campaignRepair';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

import { CampaignNavigation } from '../CampaignNavigation';
import {
  CampaignSaveIndicator,
  RepairSaveSummary,
} from '../CampaignSaveIndicator';

const campaign = buildPopulatedCampaign();

describe('CampaignSaveIndicator in shared campaign navigation', () => {
  beforeEach(() => {
    useCampaignPersistenceStore.getState().reset();
    useCampaignPersistenceStore.setState({ campaignId: campaign.id });
  });

  afterEach(() => {
    cleanup();
    useCampaignDamageStore.setState({ damaged: {} });
    useCampaignPersistenceStore.getState().reset();
  });

  it.each([
    [{ saveState: 'idle', dirty: true }, 'Unsaved Changes'],
    [
      { saveState: 'idle', dirty: true, recoveredPendingWrite: true },
      'Recovered Unsaved Changes',
    ],
    [
      { saveState: 'error', dirty: true, errorMessage: 'offline' },
      'Save Failed',
    ],
    [{ saveState: 'saving', dirty: true }, 'Saving…'],
    [{ saveState: 'conflict', dirty: true }, 'Conflict'],
  ] as const)(
    'shows %s as %s with an accessible dashboard link',
    (patch, label) => {
      useCampaignPersistenceStore.setState({ ...patch });
      render(<CampaignSaveIndicator campaignId={campaign.id} />);
      const region = screen.getByRole('status', {
        name: 'Campaign save status',
      });
      expect(region).toHaveAttribute('aria-live', 'polite');
      expect(region).toHaveAttribute('aria-atomic', 'true');
      expect(region).toHaveTextContent(label);
      expect(
        screen.getByRole('link', {
          name: new RegExp(`Campaign save: ${label}`),
        }),
      ).toHaveAttribute(
        'href',
        `/gameplay/campaigns/${campaign.id}#campaign-save-status`,
      );
      expect(screen.queryByText('Saved')).not.toBeInTheDocument();
    },
  );

  it('announces every state without a second badge when the page shows the save bar', () => {
    render(
      <CampaignNavigation
        campaignId={campaign.id}
        currentPage="dashboard"
        saveStatusInPage
      />,
    );
    const region = screen.getByRole('status', { name: 'Campaign save status' });
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toBeEmptyDOMElement();
    for (const [patch, label] of [
      [{ saveState: 'idle', dirty: true }, 'Unsaved Changes'],
      [{ saveState: 'saving', dirty: true }, 'Saving…'],
      [{ saveState: 'error', dirty: true }, 'Save Failed'],
      [{ saveState: 'conflict', dirty: true }, 'Conflict'],
    ] as const) {
      act(() => useCampaignPersistenceStore.setState({ ...patch }));
      // The same region has to change, or a screen reader stays silent.
      expect(screen.getByRole('status', { name: 'Campaign save status' })).toBe(
        region,
      );
      expect(region).toHaveTextContent(label);
      expect(screen.getByText(label)).toHaveClass('sr-only');
      expect(screen.queryByRole('link', { name: /Campaign save:/ })).toBeNull();
    }
    act(() =>
      useCampaignPersistenceStore.setState({
        saveState: 'saved',
        dirty: false,
      }),
    );
    expect(region).toBeEmptyDOMElement();
  });

  it('announces that edits are unsent when the page shows the save bar', () => {
    useCampaignPersistenceStore.setState({
      saveState: 'conflict',
      dirty: true,
      saveConflict: {
        reason: 'local-edits-predate-server',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: 9,
        localBaseVersion: 7,
      },
    });
    render(
      <CampaignNavigation
        campaignId={campaign.id}
        currentPage="dashboard"
        saveStatusInPage
      />,
    );
    expect(
      screen.getByRole('status', { name: 'Campaign save status' }),
    ).toHaveTextContent(/^Conflict\. Changes stay local and unsent\./);
  });

  it('keeps the badge on a page below the dashboard that has no save bar', () => {
    useCampaignPersistenceStore.setState({ saveState: 'idle', dirty: true });
    render(
      <CampaignNavigation
        campaignId={campaign.id}
        currentPage="dashboard"
        belowCurrentPage
      />,
    );
    expect(screen.getByText('Unsaved Changes')).not.toHaveClass('sr-only');
    expect(
      screen.getByRole('link', { name: /Campaign save: Unsaved Changes/ }),
    ).toBeVisible();
  });

  it.each([
    ['guest', 0],
    ['host', 1],
  ] as const)('a co-op %s sees %i save badges', (mode, badges) => {
    useCampaignPersistenceStore.setState({ saveState: 'error' });
    const session =
      mode === 'guest'
        ? createGuestCoopSession('match-1', 'ROOM12')
        : createHostCoopSession('ROOM12', 'match-1');
    render(
      <CampaignNavigation
        campaignId={campaign.id}
        currentPage="dashboard"
        coopSession={session}
      />,
    );
    expect(screen.queryAllByText('Save Failed')).toHaveLength(badges);
  });

  it.each(['saved', 'idle'] as const)(
    'stays quiet when clean and %s',
    (saveState) => {
      useCampaignPersistenceStore.setState(
        saveState === 'saved'
          ? { saveState: 'saved', dirty: false }
          : { saveState: 'idle', dirty: false },
      );
      render(<CampaignSaveIndicator campaignId={campaign.id} />);
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    },
  );

  it('does not show another campaign’s persistence status', () => {
    useCampaignPersistenceStore.setState({
      campaignId: 'another',
      dirty: true,
    });
    render(<CampaignSaveIndicator campaignId={campaign.id} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('renders the conflict and unsent edits in missions navigation, updating as the user edits', () => {
    useCampaignPersistenceStore.setState({
      saveState: 'conflict',
      dirty: true,
      conflictServerRecord: buildSerializedCampaign(campaign, 'device', 9),
      saveConflict: {
        reason: 'local-edits-predate-server',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: 9,
        localBaseVersion: 7,
      },
    });
    render(
      <CampaignNavigation campaignId={campaign.id} currentPage="missions" />,
    );
    expect(screen.getByRole('link', { name: 'Missions' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('status')).toHaveTextContent('Conflict');
    expect(screen.getByRole('status')).toHaveTextContent('Changes unsent');
    act(() => useCampaignPersistenceStore.getState().markDirty());
    expect(
      screen.getByRole('link', {
        name: /Campaign save: Conflict.*local and unsent/i,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
    expect(useCampaignPersistenceStore.getState()).toMatchObject({
      saveState: 'conflict',
      dirty: true,
    });
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('stops announcing an unavailable conflict action after the campaign becomes read only', () => {
    useCampaignPersistenceStore.setState({
      saveState: 'conflict',
      dirty: true,
      saveConflict: {
        reason: 'local-edits-predate-server',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: 9,
        localBaseVersion: 7,
      },
    });
    render(<CampaignSaveIndicator campaignId={campaign.id} />);
    const link = screen.getByRole('link');
    expect(link).toHaveAccessibleName(/Use Server Version/);
    act(() => noteCampaignBlocked(campaign.id));
    expect(link).toHaveAccessibleName(/Changes stay local and unsent/);
    expect(link).not.toHaveAccessibleName(/Use Server Version/);
  });

  it('links only the pending campaign when a reload has no adopted save token', () => {
    useCampaignPersistenceStore.setState({
      campaignId: null,
      saveState: 'conflict',
      dirty: true,
      conflictServerRecord: buildSerializedCampaign(campaign, 'device', 9),
      saveConflict: {
        reason: 'local-edits-predate-server',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: 9,
        localBaseVersion: 7,
      },
    });
    noteCampaignBlocked(campaign.id);
    const { rerender } = render(<CampaignSaveIndicator campaignId="other" />);
    expect(screen.queryByRole('link')).toBeNull();
    rerender(<CampaignSaveIndicator campaignId={campaign.id} />);
    const link = screen.getByRole('link', {
      name: /Conflict.*local and unsent/i,
    });
    expect(link).toHaveAttribute(
      'href',
      `/gameplay/campaigns/${campaign.id}#campaign-save-status`,
    );
    expect(link).not.toHaveAccessibleName(/Use Server Version/);
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('points to save details for unsent edits on a read-only campaign', () => {
    useCampaignPersistenceStore.setState({
      saveState: 'idle',
      dirty: true,
      recoveredPendingWrite: true,
    });
    noteCampaignBlocked(campaign.id);
    render(<CampaignSaveIndicator campaignId={campaign.id} />);
    const link = screen.getByRole('link');
    expect(link).toHaveTextContent(/local edits unsent/i);
    expect(link).toHaveTextContent('Save Details');
    expect(link).toHaveAccessibleName(/local and unsent/i);
    expect(link).toHaveAttribute(
      'href',
      `/gameplay/campaigns/${campaign.id}#campaign-save-status`,
    );
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('names the selected repair version even when the server and browser differ', () => {
    useCampaignPersistenceStore.setState({
      campaignId: null,
      saveState: 'conflict',
      dirty: true,
      conflictServerRecord: buildSerializedCampaign(campaign, 'device', 9),
      saveConflict: {
        reason: 'local-edits-predate-server',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: 9,
        localBaseVersion: 7,
      },
    });
    noteCampaignBlocked(campaign.id);
    const { rerender, container } = render(
      <RepairSaveSummary campaignId="other" saveVersion={4} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(
      <RepairSaveSummary
        campaignId={campaign.id}
        saveVersion={4}
        serverName="Falcon Guard Command"
      />,
    );
    expect(container).not.toHaveTextContent('Falcon Guard Command');
    expect(container).toHaveTextContent(/conflict/i);
    expect(container).toHaveTextContent(/unsent.*this browser/i);
    expect(container).toHaveTextContent(
      /copy starts from server version 4.*leaves them out/i,
    );
    expect(screen.getByText(/server version 4/i)).toHaveClass(
      'whitespace-nowrap',
    );
    expect(container).toHaveTextContent(/note.*before opening/i);
    expect(container).not.toHaveTextContent(/newer|version 9/i);
    expect(screen.getByRole('link', { name: 'Compare Saves' })).toHaveAttribute(
      'href',
      `/gameplay/campaigns/${campaign.id}#campaign-save-status`,
    );
  });

  it.each([true, false])(
    'keeps exactly one details link when the read-only repair has a save (%s)',
    async (available) => {
      const fetchBefore = global.fetch;
      const save = available
        ? {
            version: 5,
            source: 'record',
            date: '3025-07-04',
            lost: {
              from: '3025-07-04',
              backTo: '3025-07-04',
              recountedBattleIds: [],
            },
          }
        : null;
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          repair: {
            name: campaign.name,
            damage: 'history',
            detail: 'History changed.',
            save,
            repaired: null,
          },
        }),
      });
      try {
        noteCampaignBlocked(campaign.id);
        useCampaignPersistenceStore.setState({
          saveState: 'idle',
          dirty: true,
          recoveredPendingWrite: true,
        });
        const { container } = render(
          <CampaignNavigation
            campaignId={campaign.id}
            currentPage="dashboard"
          />,
        );
        await screen.findByTestId('campaign-repair-notice');
        const links = container.querySelectorAll(
          'a[href$="#campaign-save-status"]',
        );
        expect(links).toHaveLength(1);
        expect(links[0]).toHaveAttribute(
          'href',
          `/gameplay/campaigns/${campaign.id}#campaign-save-status`,
        );
        if (available) {
          const notice = screen.getByTestId('campaign-repair-notice');
          expect(notice).toContainElement(links[0] as HTMLElement);
          expect(notice).toHaveTextContent(`Name on server · ${campaign.name}`);
        } else expect(screen.queryByText('Review Repair')).toBeNull();
      } finally {
        global.fetch = fetchBefore;
      }
    },
  );

  it('only warns before repair for a held write from this campaign', () => {
    noteCampaignBlocked(campaign.id);
    const { container } = render(
      <RepairSaveSummary campaignId={campaign.id} saveVersion={5} />,
    );
    expect(container).toBeEmptyDOMElement();
    act(() =>
      useCampaignPersistenceStore.setState({
        saveState: 'idle',
        dirty: true,
        recoveredPendingWrite: true,
      }),
    );
    expect(container).toHaveTextContent(/unsent.*this browser/i);
    expect(container).toHaveTextContent(
      /copy starts from server version 5.*leaves them out/i,
    );
    expect(
      screen.getByRole('link', { name: 'View Save Details' }),
    ).toBeVisible();
  });

  it('keeps a guest out of the host’s save comparison', () => {
    const store = useCampaignStore();
    const previous = store.getState().campaign;
    store.setState({
      campaign: {
        ...campaign,
        coopSession: createGuestCoopSession('match-1', 'ROOM12'),
      },
    });
    try {
      noteCampaignBlocked(campaign.id);
      useCampaignPersistenceStore.setState({
        saveState: 'idle',
        dirty: true,
        recoveredPendingWrite: true,
      });
      const { container } = render(
        <RepairSaveSummary campaignId={campaign.id} saveVersion={5} />,
      );
      expect(container).toBeEmptyDOMElement();
    } finally {
      cleanup();
      store.setState({ campaign: previous });
    }
  });

  it('announces a new pending state after a clean render', () => {
    useCampaignPersistenceStore.setState({ saveState: 'saved', dirty: false });
    render(<CampaignSaveIndicator campaignId={campaign.id} />);
    const region = screen.getByRole('status');
    act(() =>
      useCampaignPersistenceStore.setState({ saveState: 'idle', dirty: true }),
    );
    expect(region).toHaveTextContent('Unsaved Changes');
  });
});
