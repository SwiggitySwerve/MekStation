/**
 * Campaigns index legacy-adoption offer (task 1.4, design D8).
 *
 * The spec puts the offer here: "a device with a pre-existing
 * browser-persisted campaign loads the campaigns index... the campaign
 * SHALL be offered for adoption". The card already rendered for a
 * store-only campaign; what was missing was any indication that this one
 * lives nowhere but the browser, and any way to do something about it.
 *
 * The discriminating case is the campaign created THIS session: it is
 * also store-only for a moment, but it is new rather than legacy and must
 * keep its ordinary first save.
 */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import {
  CAMPAIGN_LIST_OMISSIONS_HEADER,
  encodeCampaignListOmissions,
} from '@/lib/campaign/persistence';
import { noteOpenCampaign } from '@/stores/campaign/campaignVisit';

const mockRouterPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    pathname: '/gameplay/campaigns',
    query: {},
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));

jest.mock('@/pages-modules/gameplay/campaigns/CampaignCoopEntryPanel', () => ({
  CampaignCoopEntryPanel: () => <div data-testid="campaign-coop-entry" />,
}));

interface MockCampaign {
  readonly id: string;
  readonly name: string;
  readonly factionId: string;
  readonly currentDate: Date;
  readonly forces: Map<string, unknown>;
  readonly missions: Map<string, unknown>;
}

const mockCampaignStoreState: {
  campaign: MockCampaign | null;
  rehydratedCampaignId: string | null;
  createCampaign: jest.Mock;
  createGuestMirrorCampaign: jest.Mock;
  getCampaign: jest.Mock;
} = {
  campaign: null,
  rehydratedCampaignId: null,
  createCampaign: jest.fn(),
  createGuestMirrorCampaign: jest.fn(),
  getCampaign: jest.fn(() => null),
};
const mockCampaignStoreApi = {
  getState: () => mockCampaignStoreState,
  getInitialState: () => mockCampaignStoreState,
  subscribe: () => () => undefined,
};
jest.mock('@/stores/campaign/useCampaignStore', () => ({
  useCampaignStore: () => mockCampaignStoreApi,
}));

jest.mock('@/stores/campaign/useCampaignRosterStore', () => ({
  useCampaignRosterStore: Object.assign(
    (selector: (state: { pilots: readonly unknown[] }) => unknown) =>
      selector({ pilots: [] }),
    { getState: () => ({ pilots: [] }) },
  ),
}));

const mockToast = jest.fn();
jest.mock('@/components/shared/Toast', () => ({
  toast: (...args: unknown[]) => mockToast(...args),
}));

const mockSaveFailure: {
  errorMessage: string | null;
  saveRefusal: { message: string } | null;
} = { errorMessage: null, saveRefusal: null };
const mockLoadCampaign = jest.fn<Promise<boolean>, [string]>(async () => true);
const mockAdoptLegacyCampaign = jest.fn<Promise<boolean>, []>(async () => true);
jest.mock('@/stores/campaign/useCampaignPersistenceStore', () => ({
  hasUnsettledCampaignPersistence: () => false,
  useCampaignPersistenceStore: {
    getState: () => ({
      loadCampaign: mockLoadCampaign,
      adoptLegacyCampaign: mockAdoptLegacyCampaign,
      ...mockSaveFailure,
    }),
  },
}));

import CampaignsListPage from '@/pages/gameplay/campaigns/index';

const LEGACY_ID = 'campaign-browser-only';

function browserCampaign(): MockCampaign {
  return {
    id: LEGACY_ID,
    name: 'Grey Death Legion',
    factionId: 'mercenary',
    currentDate: new Date('3025-06-01T00:00:00.000Z'),
    forces: new Map(),
    missions: new Map(),
  };
}

/** The server lists nothing: this browser copy is all there is. */
function emptyServerList(): void {
  (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(async () => ({
    ok: true,
    json: async () => [],
    headers: { get: () => null },
  }));
}

describe('campaigns index legacy adoption offer', () => {
  beforeEach(() => {
    mockRouterPush.mockReset();
    mockLoadCampaign.mockClear();
    mockAdoptLegacyCampaign.mockClear();
    mockToast.mockClear();
    mockSaveFailure.errorMessage = null;
    mockSaveFailure.saveRefusal = null;
    mockCampaignStoreState.campaign = null;
    mockCampaignStoreState.rehydratedCampaignId = null;
    emptyServerList();
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('offers only recovery for a cached record the server could not list', async () => {
    mockCampaignStoreState.campaign = browserCampaign();
    mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
    let respond!: (value: Partial<Response>) => void;
    const delayed = new Promise<Partial<Response>>((resolve) => {
      respond = resolve;
    });
    global.fetch = jest.fn().mockReturnValue(delayed);
    render(<CampaignsListPage />);
    expect(screen.queryByTestId(`campaign-adopt-${LEGACY_ID}`)).toBeNull();
    await act(async () =>
      respond({
        ok: true,
        json: async () => [],
        headers: new Headers({
          [CAMPAIGN_LIST_OMISSIONS_HEADER]: encodeCampaignListOmissions([
            { id: LEGACY_ID, name: 'Unreadable', reason: 'corrupt' },
          ]),
        }),
      }),
    );
    expect(screen.getByRole('link', { name: 'Unreadable' })).toHaveAttribute(
      'href',
      `/gameplay/campaigns/${LEGACY_ID}`,
    );
    expect(screen.queryByTestId(`campaign-card-${LEGACY_ID}`)).toBeNull();
    expect(mockAdoptLegacyCampaign).not.toHaveBeenCalled();
  });

  it('labels a rehydrated browser copy the server does not list', async () => {
    mockCampaignStoreState.campaign = browserCampaign();
    mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;

    await act(async () => {
      render(<CampaignsListPage />);
    });

    expect(
      await screen.findByTestId(`campaign-legacy-${LEGACY_ID}`),
    ).toBeInTheDocument();
  });

  it('does not label a campaign created this session as legacy', async () => {
    // Store-only for the same reason, but it has no prior history to
    // import - offering adoption would divert a brand-new campaign away
    // from its ordinary create.
    mockCampaignStoreState.campaign = browserCampaign();
    mockCampaignStoreState.rehydratedCampaignId = null;

    await act(async () => {
      render(<CampaignsListPage />);
    });

    expect(
      await screen.findByTestId(`campaign-card-${LEGACY_ID}`),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId(`campaign-legacy-${LEGACY_ID}`),
    ).not.toBeInTheDocument();
  });

  describe('with a campaign left in this browser before the server had it', () => {
    beforeEach(() => {
      const {
        forces: _forces,
        missions: _missions,
        ...copy
      } = browserCampaign();
      localStorage.setItem(
        `unsaved-campaign-${LEGACY_ID}`,
        JSON.stringify({
          window: 'one',
          campaign: JSON.stringify({ state: { campaign: copy } }),
          roster: null,
        }),
      );
      localStorage.setItem('unsaved-campaign-broken', '{"campaign":"{"}');
      mockLoadCampaign.mockImplementation(async (id) => {
        const previous = mockCampaignStoreState.campaign;
        mockCampaignStoreState.campaign = { ...browserCampaign(), id };
        noteOpenCampaign(mockCampaignStoreState, { campaign: previous });
        return false;
      });
    });
    afterEach(() => {
      localStorage.clear();
      mockLoadCampaign.mockImplementation(async () => true);
    });

    it('keeps the list usable when another browser copy has an unreadable name', async () => {
      const key = 'unsaved-campaign-damaged';
      const campaign = {
        ...browserCampaign(),
        id: 'damaged',
        name: { old: 'Name' },
      };
      const copy = JSON.stringify({
        window: 'one',
        campaign: JSON.stringify({ state: { campaign } }),
        roster: null,
      });
      localStorage.setItem(key, copy);
      await act(async () => {
        render(<CampaignsListPage />);
      });
      expect(
        await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`),
      ).toBeEnabled();
      expect(screen.queryByTestId('campaign-adopt-damaged')).toBeNull();
      expect(localStorage.getItem(key)).toBe(copy);
    });

    it('lists it, and opens it before it is adopted', async () => {
      await act(async () => {
        render(<CampaignsListPage />);
      });
      expect(
        await screen.findByTestId(`campaign-card-${LEGACY_ID}`),
      ).toHaveTextContent('Grey Death Legion');

      fireEvent.click(screen.getByTestId(`campaign-adopt-${LEGACY_ID}`));
      await waitFor(() =>
        expect(mockAdoptLegacyCampaign).toHaveBeenCalledTimes(1),
      );
      expect(mockLoadCampaign).toHaveBeenCalledWith(LEGACY_ID);
    });

    it.each([false, true])(
      'ignores the old Adopt read after a different campaign opened (came back: %s)',
      async (cameBack) => {
        let finish!: (loaded: boolean) => void;
        mockLoadCampaign.mockReturnValueOnce(
          new Promise<boolean>((resolve) => {
            finish = resolve;
          }),
        );
        render(<CampaignsListPage />);
        fireEvent.click(
          await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`),
        );
        expect(mockLoadCampaign).toHaveBeenCalledWith(LEGACY_ID);
        const other = { ...browserCampaign(), id: 'other' };
        mockCampaignStoreState.campaign = other;
        noteOpenCampaign({ campaign: other }, { campaign: null });
        if (cameBack) {
          mockCampaignStoreState.campaign = browserCampaign();
          noteOpenCampaign(mockCampaignStoreState, { campaign: other });
        }
        await act(async () => finish(false));
        expect(mockAdoptLegacyCampaign).not.toHaveBeenCalled();
        expect(mockToast).not.toHaveBeenCalled();
      },
    );

    it('adopts no other campaign when it cannot be opened', async () => {
      mockLoadCampaign.mockImplementation(async () => false);
      mockSaveFailure.errorMessage = 'Failed to fetch';
      await act(async () => {
        render(<CampaignsListPage />);
      });
      fireEvent.click(await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`));
      await act(async () => undefined);
      expect(mockLoadCampaign).toHaveBeenCalledTimes(1);
      expect(mockAdoptLegacyCampaign).not.toHaveBeenCalled();
      expect(mockToast).toHaveBeenCalledWith({
        variant: 'error',
        message: 'Could not open Grey Death Legion. Try Adopt again.',
      });
    });

    it('does not try to adopt a campaign that the read found on the server', async () => {
      mockLoadCampaign.mockImplementation(async () => {
        mockCampaignStoreState.campaign = browserCampaign();
        return true;
      });
      render(<CampaignsListPage />);
      fireEvent.click(await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`));
      await act(async () => undefined);
      expect(mockLoadCampaign).toHaveBeenCalledWith(LEGACY_ID);
      expect(mockAdoptLegacyCampaign).not.toHaveBeenCalled();
      expect(mockToast).not.toHaveBeenCalled();
    });

    it('leaves it out once the server lists it', async () => {
      (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(
        async () => ({
          ok: true,
          json: async () => [
            {
              id: LEGACY_ID,
              name: 'On the server',
              factionId: 'mercenary',
              currentDate: '3025-06-01T00:00:00.000Z',
            },
          ],
          headers: { get: () => null },
        }),
      );
      await act(async () => {
        render(<CampaignsListPage />);
      });
      expect(
        await screen.findByTestId(`campaign-card-${LEGACY_ID}`),
      ).toHaveTextContent('On the server');
      expect(screen.queryByText('Grey Death Legion')).toBeNull();
    });
  });

  it('distinguishes a missing answer from a refusal, and says nothing on success', async () => {
    mockCampaignStoreState.campaign = browserCampaign();
    mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
    mockSaveFailure.errorMessage = 'MekStation did not answer';
    await act(async () => {
      render(<CampaignsListPage />);
    });
    const adopt = async () => {
      fireEvent.click(await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`));
      await act(async () => undefined);
    };
    await adopt();
    expect(mockToast).not.toHaveBeenCalled();
    mockAdoptLegacyCampaign.mockResolvedValueOnce(false);
    await adopt();
    expect(mockToast).toHaveBeenCalledWith({
      variant: 'warning',
      message:
        'MekStation did not answer. If Grey Death Legion still shows Adopt, try again.',
    });
    mockSaveFailure.saveRefusal = { message: 'Update MekStation to continue.' };
    mockAdoptLegacyCampaign.mockResolvedValueOnce(false);
    await adopt();
    expect(mockToast).toHaveBeenLastCalledWith({
      variant: 'error',
      message:
        'Grey Death Legion could not be adopted. Update MekStation to continue.',
    });
  });

  it('waits for one adoption and never reports an error from a later visit', async () => {
    const original = browserCampaign();
    mockCampaignStoreState.campaign = original;
    mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
    let finish!: (adopted: boolean) => void;
    mockAdoptLegacyCampaign.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
    );
    render(<CampaignsListPage />);
    const button = await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`);
    fireEvent.click(button);
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Adopting');
    fireEvent.click(button);
    expect(mockAdoptLegacyCampaign).toHaveBeenCalledTimes(1);
    expect(mockRouterPush).not.toHaveBeenCalled();
    const other = { id: 'another-campaign' };
    noteOpenCampaign({ campaign: other }, { campaign: original });
    noteOpenCampaign({ campaign: original }, { campaign: other });
    mockSaveFailure.errorMessage = 'An error from a different visit';
    await act(async () => finish(false));
    expect(button).toBeEnabled();
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('adopts without also navigating into the campaign', async () => {
    mockCampaignStoreState.campaign = browserCampaign();
    mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
    await act(async () => {
      render(<CampaignsListPage />);
    });

    fireEvent.click(await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`));

    await waitFor(() => {
      expect(mockAdoptLegacyCampaign).toHaveBeenCalledTimes(1);
    });
    // The card navigates; the button inside it must not, or adopting
    // would always throw the player into the campaign as a side effect.
    expect(mockRouterPush).not.toHaveBeenCalled();
  });
});
