/**
 * K13 PR3: the Acquisitions page judges the day advance by its awaited
 * result, not by the Promise a co-op advance returns (which is truthy whether
 * or not the day was saved), and its Process Next Day button is disabled while
 * an advance is in flight and fires once.
 */

import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { DayReport } from '@/lib/campaign/dayReportTypes';
import type { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { COOP_GUEST_MARKET_REFUSAL } from '@/lib/campaign/markets/offerLifecycle';
import { initializePersonnelMarket } from '@/lib/campaign/markets/personnelMarket';
import AcquisitionsPage from '@/pages/gameplay/campaigns/[id]/acquisitions';
import ContractMarketPage from '@/pages/gameplay/campaigns/[id]/contract-market';
import HiringPage from '@/pages/gameplay/campaigns/[id]/hiring';
import {
  SAMPLE_CANDIDATES,
  SAMPLE_OFFERS,
} from '@/stores/campaign/__fixtures__/commandFixtures';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import {
  createHostCoopSession,
  createGuestCoopSession,
} from '@/types/campaign/CoopSession';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  useCampaignPageShell: () => {
    const store = jest
      .requireActual('@/stores/campaign/useCampaignStore')
      .useCampaignStore();
    return { campaign: store.getState().campaign, store, isClient: true };
  },
  useCampaignLoadStatus: () => ({
    saveState: 'idle',
    errorMessage: null,
    loadCampaign: jest.fn(),
  }),
  renderPendingCampaignPage: () => null,
  getLoadedCampaign: (shell: { campaign: unknown }) => shell.campaign,
  CampaignPageFrameFromShell: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CampaignCommandBody: ({
    actionError,
    children,
  }: React.PropsWithChildren<{ actionError?: string | null }>) => (
    <>
      {actionError && <p data-testid="action-error">{actionError}</p>}
      {children}
    </>
  ),
}));

const REPORT = { date: new Date('3025-01-01T00:00:00.000Z') } as DayReport;

describe('local hiring first-open compatibility', () => {
  afterEach(() => {
    useCampaignPersistenceStore.getState().reset();
    resetCampaignStore();
    jest.restoreAllMocks();
  });

  it('initializes an absent old-save pool through the same seeded owner', () => {
    const store = useCampaignStore();
    const legacy = {
      ...createCampaign('Old save', 'mercenary', {
        personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
      }),
      id: 'legacy-market',
      rngSeed: 42,
      currentDate: new Date('3025-06-15T00:00:00.000Z'),
    };
    const expected = initializePersonnelMarket(legacy).personnelMarket;
    store.setState({ campaign: legacy });
    const view = render(<HiringPage />);
    expect(
      (store.getState().campaign as ICampaignWithCommand).personnelMarket,
    ).toEqual(expected);
    view.unmount();
    const initialized = store.getState().campaign;
    render(<HiringPage />);
    expect(store.getState().campaign).toBe(initialized);
  });

  it.each(['campaign-store', 'every key'])(
    'opens with its candidates when the browser refuses to store %s',
    (refused) => {
      const store = useCampaignStore();
      store.getState().createCampaign('No room', 'mercenary');
      const { campaign } = store.getState();
      store.setState({
        campaign: {
          ...campaign!,
          options: {
            ...campaign!.options,
            personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
          },
        },
      });
      const before = localStorage.getItem('campaign-store');
      const write = Storage.prototype.setItem;
      jest
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(function (this: Storage, key, value) {
          if (refused === 'every key' || key === refused)
            throw new DOMException('full', 'QuotaExceededError');
          write.call(this, key, value);
        });
      const view = render(<HiringPage />);
      view.rerender(<HiringPage />);
      const { personnelMarket } = store.getState()
        .campaign as ICampaignWithCommand;
      expect(personnelMarket?.length).toBeGreaterThan(0);
      expect(
        screen.getAllByRole('button', { name: /hire/i }).length,
      ).toBeGreaterThan(0);
      expect(localStorage.getItem('campaign-store')).toBe(before);
    },
  );

  it('does not hide another failure of the first write', () => {
    const store = useCampaignStore();
    store.getState().createCampaign('Denied', 'mercenary');
    const { campaign } = store.getState();
    store.setState({
      campaign: {
        ...campaign!,
        options: {
          ...campaign!.options,
          personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
        },
      },
    });
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(() => render(<HiringPage />)).toThrow('denied');
  });

  it('seeds on first open after a local campaign enables its initially disabled market', () => {
    const store = useCampaignStore();
    store.getState().createCampaign('Enable later', 'mercenary');
    const disabled = store.getState().campaign as ICampaignWithCommand;
    expect(disabled.personnelMarket).toBeUndefined();
    store.getState().updateCampaign({
      options: {
        ...disabled.options,
        personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
      },
    });
    render(<HiringPage />);
    expect(
      (store.getState().campaign as ICampaignWithCommand).personnelMarket
        ?.length,
    ).toBeGreaterThan(0);
  });
});

function seed(advanceDay: () => unknown): void {
  act(() => {
    useCampaignStore().setState({
      campaign: createCampaign('Acquisitions Co.', 'mercenary'),
      advanceDay: advanceDay as never,
    });
  });
}

describe('Acquisitions page day advance', () => {
  afterEach(() => resetCampaignStore());

  it('(B11) an advance that resolves with no report shows the error, not success', async () => {
    seed(() => Promise.resolve(null));
    render(<AcquisitionsPage />);

    await userEvent.click(screen.getByTestId('acquisitions-advance-day'));

    expect(await screen.findByTestId('action-error')).toHaveTextContent(
      'The acquisition processor could not advance the day.',
    );
  });

  it('(B12) an advance that resolves with a report shows no error', async () => {
    const advanceDay = jest.fn(() => Promise.resolve(REPORT));
    seed(advanceDay);
    render(<AcquisitionsPage />);

    await userEvent.click(screen.getByTestId('acquisitions-advance-day'));

    await waitFor(() => expect(advanceDay).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('action-error')).not.toBeInTheDocument();
  });

  it('(B13) the button is disabled while the advance is in flight, so a second click starts nothing', async () => {
    const store = useCampaignStore();
    let settle: () => void = () => undefined;
    const advanceDay = jest.fn(
      () =>
        new Promise<DayReport | null>((resolve) => {
          store.setState({ dayAdvanceInFlight: true });
          settle = () => {
            store.setState({ dayAdvanceInFlight: false });
            resolve(REPORT);
          };
        }),
    );
    seed(advanceDay);
    render(<AcquisitionsPage />);
    const button = screen.getByTestId('acquisitions-advance-day');
    expect(button).toBeEnabled();

    await userEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    await userEvent.click(button);
    expect(advanceDay).toHaveBeenCalledTimes(1);

    await act(async () => settle());
    await waitFor(() => expect(button).toBeEnabled());
  });
});

describe('market pages local admission (K14a)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetCampaignStore();
  });
  afterEach(() => resetCampaignStore());

  // K14b PR4 superseded the single co-op refusal: the host's Hire and Accept
  // go to the campaign host as HireOffer / AcceptContract and a guest names no
  // market offer. What K14a pinned still holds: neither writes the local
  // campaign.
  it.each([
    ['host', []],
    ['guest', [COOP_GUEST_MARKET_REFUSAL]],
  ] as const)(
    'keeps populated local controls inert for a co-op %s',
    async (mode, contractStatuses) => {
      const store = useCampaignStore();
      const campaign: ICampaignWithCommand = {
        ...createCampaign('Market', 'mercenary'),
        personnelMarket: SAMPLE_CANDIDATES,
        contractMarket: { offers: SAMPLE_OFFERS, declinedOfferIds: [] },
        coopSession:
          mode === 'host'
            ? createHostCoopSession('ABCDEF', 'match')
            : createGuestCoopSession('match', 'ABCDEF'),
      };
      store.setState({ campaign });
      const before = store.getState().campaign;

      const hiring = render(<HiringPage />);
      const hire = screen.getByTestId(
        `candidate-hire-${SAMPLE_CANDIDATES[0].id}`,
      );
      if (mode === 'host') {
        // Sent to the campaign host, never hired locally - with no live
        // host connection here, the press is refused and writes nothing.
        expect(hire).toBeEnabled();
        await userEvent.click(hire);
        expect(await screen.findByTestId('action-error')).toBeInTheDocument();
      } else {
        expect(hire).toBeDisabled();
        expect(screen.getByRole('status')).toHaveTextContent(
          COOP_GUEST_MARKET_REFUSAL,
        );
      }
      expect(store.getState().campaign).toBe(before);
      hiring.unmount();

      render(<ContractMarketPage />);
      const offerId = SAMPLE_OFFERS[0].id;
      const decline = screen.getByTestId(`offer-decline-${offerId}`);
      expect(decline.hasAttribute('disabled')).toBe(mode === 'guest');
      expect(
        screen.queryAllByRole('status').map((status) => status.textContent),
      ).toEqual(contractStatuses);
      const accept = screen.getByTestId(`offer-accept-${offerId}`);
      if (mode === 'host') {
        // Likewise sent to the campaign host, never accepted locally.
        expect(accept).toBeEnabled();
        await userEvent.click(accept);
        expect(await screen.findByTestId('action-error')).toBeInTheDocument();
      } else {
        expect(accept).toBeDisabled();
      }
      expect(store.getState().campaign).toBe(before);
    },
  );

  it.each(['host', 'guest', 'advancing'] as const)(
    'never seeds either market while %s',
    (mode) => {
      const store = useCampaignStore();
      const campaign = createCampaign('Market', 'mercenary', {
        personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
        contractMarketMethod: 'atb_monthly',
      });
      store.setState({
        campaign: {
          ...campaign,
          ...(mode === 'advancing'
            ? {}
            : {
                coopSession:
                  mode === 'host'
                    ? createHostCoopSession('ABCDEF', 'match')
                    : createGuestCoopSession('match', 'ABCDEF'),
              }),
        },
        dayAdvanceInFlight: mode === 'advancing',
      });
      const before = store.getState().campaign;
      const view = render(<HiringPage />);
      expect(store.getState().campaign).toBe(before);
      // The co-op host's Hire is available (it goes to the campaign host),
      // so its page states no refusal; seeding is still refused.
      const expected = {
        advancing: 'Wait for the campaign clock to finish advancing.',
        guest: COOP_GUEST_MARKET_REFUSAL,
        host: null,
      }[mode];
      if (expected === null) {
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
      } else {
        expect(screen.getByRole('status')).toHaveTextContent(expected);
      }
      view.unmount();
      render(<ContractMarketPage />);
      expect(store.getState().campaign).toBe(before);
    },
  );

  it.each([HiringPage, ContractMarketPage])(
    'disables populated market controls during day advance and releases them afterward',
    (Page) => {
      const store = useCampaignStore();
      const campaign: ICampaignWithCommand = {
        ...createCampaign('Market', 'mercenary'),
        personnelMarket: SAMPLE_CANDIDATES,
        contractMarket: { offers: SAMPLE_OFFERS, declinedOfferIds: [] },
      };
      store.setState({ campaign, dayAdvanceInFlight: true });
      render(<Page />);
      for (const button of screen.getAllByRole('button'))
        expect(button).toBeDisabled();
      act(() => store.setState({ dayAdvanceInFlight: false }));
      for (const button of screen.getAllByRole('button'))
        expect(button).toBeEnabled();
    },
  );
});

describe('the roll an order needs', () => {
  const order = async (
    planetAffectsParts: boolean,
    availability: string,
    currentSystemId: string,
    partSearchJumps = 0,
  ) => {
    useCampaignStore().setState({
      campaign: {
        ...createCampaign('Orders', 'mercenary', {
          useAcquisitionSystem: true,
          planetAffectsParts,
          partSearchJumps,
        }),
        currentDate: new Date('3025-06-15T00:00:00.000Z'),
        currentSystemId,
        shoppingList: {
          items: [
            {
              id: 'order',
              partId: 'medium-laser',
              partName: 'Medium Laser',
              quantity: 1,
              availability: availability as AvailabilityRating,
              isConsumable: false,
              status: 'pending',
              attempts: 0,
            },
          ],
        },
      },
    });
    render(<AcquisitionsPage />);
    // A roll that counts the planet waits for the star map.
    return (await screen.findByTestId('acquisition-roll-order')).textContent;
  };

  afterEach(() => resetCampaignStore());

  it.each([
    [false, 'D', 'tamar', 'Found on a roll of 8 or more on two dice.'],
    [true, 'D', 'terra', 'Found on a roll of 10 or more on two dice.'],
    [true, 'F', 'terra', 'This part cannot be found on this planet.'],
    // Tamar has no output in 3025.
    [true, 'D', 'tamar', 'This part cannot be found on this planet.'],
  ])(
    'planet counts: %s, %s on %s: %s',
    async (planet, rating, system, text) => {
      expect(await order(planet, rating, system)).toBe(text);
    },
  );

  it('names the planet in reach where the part is easiest to find', async () => {
    expect(await order(true, 'D', 'tamar', 1)).toMatch(
      /^Best chance: [A-Z].*, on a roll of \d+ or more on two dice\.$/,
    );
  });
});
