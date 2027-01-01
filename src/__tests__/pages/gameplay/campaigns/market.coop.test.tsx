/**
 * K14b PR4: the market pages on a co-op campaign.
 *
 * - Host Hire goes to the live campaign host as `HireOffer { offerId }` - the
 *   offer id and nothing else - and writes nothing locally. A committed hire
 *   re-reads the saved record; a refusal is shown in words.
 * - Host Accept goes to the live campaign host as `AcceptContract` naming the
 *   listed contract, the same way: nothing local, held until answered, a
 *   commit re-reads the record, a refusal is shown in words.
 * - A guest's Hire, Accept and Decline are disabled with the guest reason. The
 *   host's Decline is a save (coopUnitTrade.test.tsx).
 *
 * The page shell is mocked to hand each page one campaign and a store whose
 * updateCampaign is a spy. The co-op host transport is a fake registered in
 * the real transport registry, answering the way the live host does.
 *
 * Lives under src/__tests__/pages/ so Next does not treat the spec as a route.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  _resetCampaignSyncTransportsForTest,
  registerCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { COOP_GUEST_MARKET_REFUSAL } from '@/lib/campaign/markets/offerLifecycle';
import ContractMarketPage from '@/pages/gameplay/campaigns/[id]/contract-market';
import HiringPage from '@/pages/gameplay/campaigns/[id]/hiring';
import { SAMPLE_CANDIDATES } from '@/stores/campaign/__fixtures__/commandFixtures';
import { SAMPLE_OFFERS } from '@/stores/campaign/__fixtures__/commandFixtures';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { createCampaign } from '@/types/campaign/Campaign';

import {
  createFakeHostTransport,
  intentAck,
} from './coopCampaign.test-support';

const CAMPAIGN_ID = 'campaign-k14b-market';
const MATCH_ID = 'match-k14b-market';

const mockUpdateCampaign = jest.fn((_updates: unknown) => true);
let mockCampaign: ICampaign;

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  ...jest.requireActual('@/pages-modules/gameplay/campaigns/campaignPageShell'),
  useCampaignPageShell: () => ({
    campaign: mockCampaign,
    breadcrumbs: [],
    isClient: true,
    isLoadingCampaign: false,
    store: {
      getState: () => ({
        updateCampaign: mockUpdateCampaign,
        dayAdvanceInFlight: false,
      }),
    },
  }),
  renderPendingCampaignPage: () => null,
  getLoadedCampaign: () => mockCampaign,
  CampaignPageFrameFromShell: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

const CANDIDATE = SAMPLE_CANDIDATES[0];

function campaignOf(mode: 'host' | 'guest'): ICampaign {
  const campaign: ICampaignWithCommand = {
    ...createCampaign('K14b Market Co.', 'mercenary', {
      startingFunds: 1_000_000,
    }),
    id: CAMPAIGN_ID,
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    coopSession: { mode, roomCode: 'ABC234', matchId: MATCH_ID },
    personnelMarket: [{ ...CANDIDATE, expirationDate: '3999-12-31' }],
    contractMarket: { offers: SAMPLE_OFFERS, declinedOfferIds: [] },
  };
  return campaign;
}

/**
 * A host transport for MATCH_ID, registered; returns the intents it is sent.
 */
function fakeHostTransport(
  answer: (intent: Record<string, unknown>) => IServerMessage | null,
): Record<string, unknown>[] {
  const { transport, sent } = createFakeHostTransport(MATCH_ID, answer);
  registerCampaignSyncTransport(transport);
  return sent;
}

/** The live host's PilotHired answer to a HireOffer intent. */
function pilotHiredAnswer(intent: Record<string, unknown>): IServerMessage {
  const offerId = (intent.payload as { offerId: string }).offerId;
  return {
    kind: 'CampaignEvent',
    matchId: MATCH_ID,
    ts: '2026-11-08T00:00:00.000Z',
    event: {
      type: 'PilotHired',
      sequence: 2,
      campaignId: CAMPAIGN_ID,
      ts: '2026-11-08T00:00:00.000Z',
      authorPlayerId: 'pid_host',
      scope: 'campaign',
      payload: {
        pilot: { pilotId: `hired-${offerId}`, name: CANDIDATE.name },
        cost: CANDIDATE.hireCost,
      },
    },
  } as unknown as IServerMessage;
}

/** The live host's ContractAccepted answer to an AcceptContract intent. */
function contractAcceptedAnswer(
  intent: Record<string, unknown>,
): IServerMessage {
  const contractId = (intent.payload as { contract: { contractId: string } })
    .contract.contractId;
  return {
    kind: 'CampaignEvent',
    matchId: MATCH_ID,
    ts: '2026-11-08T00:00:00.000Z',
    event: {
      type: 'ContractAccepted',
      sequence: 2,
      campaignId: CAMPAIGN_ID,
      ts: '2026-11-08T00:00:00.000Z',
      authorPlayerId: 'pid_host',
      scope: 'campaign',
      payload: {
        contract: {
          contractId,
          name: 'Stored name',
          employerFactionId: 'stored-employer',
        },
      },
    },
  } as unknown as IServerMessage;
}

function refusalAnswer(reason: string) {
  return (intent: Record<string, unknown>): IServerMessage =>
    ({
      kind: 'Error',
      matchId: MATCH_ID,
      code: 'INVALID_INTENT',
      reason,
      intentId: intent.intentId,
    }) as unknown as IServerMessage;
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
}

describe('co-op market pages (K14b PR4)', () => {
  let refreshSpy: jest.Mock;

  beforeEach(() => {
    mockUpdateCampaign.mockClear();
    refreshSpy = jest.fn(async () => true);
    useCampaignPersistenceStore.setState({
      refreshAfterCommittedCommand: refreshSpy,
    } as never);
  });

  afterEach(() => {
    _resetCampaignSyncTransportsForTest();
  });

  describe('host Hire', () => {
    it('sends HireOffer naming only the offer, writes nothing locally, and re-reads the saved record', async () => {
      mockCampaign = campaignOf('host');
      const sent = fakeHostTransport(pilotHiredAnswer);
      render(<HiringPage />);

      const hire = screen.getByTestId(`candidate-hire-${CANDIDATE.id}`);
      expect(hire).toBeEnabled();
      fireEvent.click(hire);
      await settle();

      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        kind: 'HireOffer',
        campaignId: CAMPAIGN_ID,
        payload: { offerId: CANDIDATE.id },
      });
      expect(Object.keys(sent[0].payload as object)).toEqual(['offerId']);
      expect(mockUpdateCampaign).not.toHaveBeenCalled();
      expect(refreshSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('command-error')).not.toBeInTheDocument();
    });

    it('holds the Hire button while the host has not answered', async () => {
      mockCampaign = campaignOf('host');
      const sent = fakeHostTransport(() => null);
      render(<HiringPage />);

      fireEvent.click(screen.getByTestId(`candidate-hire-${CANDIDATE.id}`));
      await settle();
      fireEvent.click(screen.getByTestId(`candidate-hire-${CANDIDATE.id}`));
      await settle();

      expect(
        screen.getByTestId(`candidate-hire-${CANDIDATE.id}`),
      ).toBeDisabled();
      expect(sent).toHaveLength(1);
    });

    it("does not settle on another offer's hire", async () => {
      mockCampaign = campaignOf('host');
      fakeHostTransport((intent) =>
        pilotHiredAnswer({ ...intent, payload: { offerId: 'someone-else' } }),
      );
      render(<HiringPage />);

      fireEvent.click(screen.getByTestId(`candidate-hire-${CANDIDATE.id}`));
      await settle();

      expect(refreshSpy).not.toHaveBeenCalled();
      expect(
        screen.getByTestId(`candidate-hire-${CANDIDATE.id}`),
      ).toBeDisabled();
    });

    it('shows a host refusal in words and refreshes nothing', async () => {
      mockCampaign = campaignOf('host');
      fakeHostTransport(refusalAnswer('insufficient-funds'));
      render(<HiringPage />);

      fireEvent.click(screen.getByTestId(`candidate-hire-${CANDIDATE.id}`));
      await settle();

      expect(
        screen.getByText('The campaign cannot afford this hire.'),
      ).toBeInTheDocument();
      expect(refreshSpy).not.toHaveBeenCalled();
      expect(mockUpdateCampaign).not.toHaveBeenCalled();
    });

    it('says so when no live host connection exists, sending nothing', async () => {
      mockCampaign = campaignOf('host');
      render(<HiringPage />);

      fireEvent.click(screen.getByTestId(`candidate-hire-${CANDIDATE.id}`));
      await settle();

      expect(
        screen.getByText(
          'The co-op host connection is unavailable. Reconnect and try again.',
        ),
      ).toBeInTheDocument();
      expect(mockUpdateCampaign).not.toHaveBeenCalled();
    });
  });

  describe('host Accept', () => {
    const OFFER = SAMPLE_OFFERS[0];

    it('sends AcceptContract naming the listed contract, writes nothing locally, and re-reads the saved record', async () => {
      mockCampaign = campaignOf('host');
      const sent = fakeHostTransport(contractAcceptedAnswer);
      render(<ContractMarketPage />);

      const accept = screen.getByTestId(`offer-accept-${OFFER.id}`);
      expect(accept).toBeEnabled();
      expect(accept).not.toHaveAttribute('title');
      fireEvent.click(accept);
      await settle();

      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        kind: 'AcceptContract',
        campaignId: CAMPAIGN_ID,
        payload: { contract: { contractId: OFFER.id } },
      });
      expect(Object.keys(sent[0].payload as object)).toEqual(['contract']);
      expect(mockUpdateCampaign).not.toHaveBeenCalled();
      expect(refreshSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('command-error')).not.toBeInTheDocument();
    });

    it('holds Accept while the host has not answered and ignores another contract', async () => {
      mockCampaign = campaignOf('host');
      const sent = fakeHostTransport((intent) =>
        contractAcceptedAnswer({
          ...intent,
          payload: { contract: { contractId: 'someone-else' } },
        }),
      );
      render(<ContractMarketPage />);

      fireEvent.click(screen.getByTestId(`offer-accept-${OFFER.id}`));
      await settle();
      fireEvent.click(screen.getByTestId(`offer-accept-${OFFER.id}`));
      await settle();

      expect(screen.getByTestId(`offer-accept-${OFFER.id}`)).toBeDisabled();
      expect(sent).toHaveLength(1);
      expect(refreshSpy).not.toHaveBeenCalled();
    });

    it('shows a host refusal in words and refreshes nothing', async () => {
      mockCampaign = campaignOf('host');
      fakeHostTransport(refusalAnswer('offer-declined'));
      render(<ContractMarketPage />);

      fireEvent.click(screen.getByTestId(`offer-accept-${OFFER.id}`));
      await settle();

      expect(
        screen.getByText('This contract was declined and cannot be accepted.'),
      ).toBeInTheDocument();
      expect(refreshSpy).not.toHaveBeenCalled();
      expect(mockUpdateCampaign).not.toHaveBeenCalled();
    });

    it('no longer shows the proposal-controls refusal to a host', () => {
      mockCampaign = campaignOf('host');
      render(<ContractMarketPage />);

      expect(
        screen.queryByText(
          'Use the co-op proposal controls for market changes.',
        ),
      ).not.toBeInTheDocument();
    });
  });

  describe.each([
    {
      order: 'Hire',
      Page: HiringPage,
      button: `candidate-hire-${CANDIDATE.id}`,
      done: pilotHiredAnswer,
      maybe: /this recruit may already be hired/,
      no: /did not hire/,
    },
    {
      order: 'Accept',
      Page: ContractMarketPage,
      button: `offer-accept-${SAMPLE_OFFERS[0].id}`,
      done: contractAcceptedAnswer,
      maybe: /this contract may already be accepted/,
      no: /did not accept/,
    },
  ])(
    'host $order whose answer is lost',
    ({ Page, button, done, maybe, no }) => {
      const press = async (): Promise<void> => {
        fireEvent.click(screen.getByTestId(button));
        await settle();
      };
      /** The page, its order sent and the connection lost before an answer. */
      async function lostOrder(
        answers: ((intent: Record<string, unknown>) => IServerMessage)[],
      ) {
        mockCampaign = campaignOf('host');
        const host = createFakeHostTransport(MATCH_ID, (intent) =>
          host.sent.length > 1 ? answers[host.sent.length - 2](intent) : null,
        );
        registerCampaignSyncTransport(host.transport);
        render(<Page />);
        await press();
        await act(async () => host.drop());
        return host;
      }

      it('says that it may have been carried out, not that it was refused', async () => {
        await lostOrder([]);

        expect(screen.getByText(maybe)).toBeInTheDocument();
        expect(screen.queryByText(no)).not.toBeInTheDocument();
        expect(refreshSpy).not.toHaveBeenCalled();
        expect(screen.getByTestId(button)).toBeEnabled();
      });

      it('says the same when the server cannot tell if it was saved, and repeats it', async () => {
        // A campaign of its own, for which no other test left an order open.
        mockCampaign = { ...campaignOf('host'), id: 'campaign-unsaved' };
        const { transport, sent } = createFakeHostTransport(
          MATCH_ID,
          (intent) =>
            sent.length > 1
              ? intentAck(MATCH_ID, intent.intentId)
              : ({
                  ...refusalAnswer('order-save-unconfirmed')(intent),
                  code: 'STORE_FAILURE',
                } as IServerMessage),
        );
        registerCampaignSyncTransport(transport);
        render(<Page />);
        await press();
        expect(screen.getByText(maybe)).toBeInTheDocument();
        expect(screen.queryByText(no)).not.toBeInTheDocument();
        expect(refreshSpy).not.toHaveBeenCalled();

        await press();
        expect(sent).toEqual([sent[0], sent[0]]);
        expect(refreshSpy).toHaveBeenCalledTimes(1);
      });

      it('sends the same intent when pressed again, and the ack alone answers it', async () => {
        const { sent, listening } = await lostOrder([
          ({ intentId }) => intentAck(MATCH_ID, intentId),
        ]);
        await press();

        expect(sent).toHaveLength(2);
        expect(sent[1]).toEqual(sent[0]);
        expect(refreshSpy).toHaveBeenCalledTimes(1);
        expect(screen.queryByTestId('command-error')).not.toBeInTheDocument();
        expect(listening()).toBe(0);
      });

      it('stays uncertain when the repeat is turned away unread', async () => {
        const { sent } = await lostOrder([
          (intent) =>
            ({
              ...refusalAnswer('campaign-paused-gm-absent')(intent),
              code: 'MATCH_PAUSED',
            }) as IServerMessage,
          refusalAnswer('session-closed'),
          refusalAnswer('offer-expired'),
          done,
        ]);
        await press();
        expect(screen.getByText(maybe)).toBeInTheDocument();
        await press();
        expect(screen.getByText(maybe)).toBeInTheDocument();
        // This one the server gives only after it found no earlier commit.
        await press();
        expect(screen.getByTestId('command-error')).toHaveTextContent(
          /has (already ended|expired)/,
        );
        await press();

        const ids = sent.map(({ intentId }) => intentId);
        expect(new Set(ids.slice(0, 4)).size).toBe(1);
        expect(ids[4]).not.toBe(ids[0]);
      });

      it('stays uncertain without a connection to repeat it on', async () => {
        await lostOrder([]);
        _resetCampaignSyncTransportsForTest();
        await press();

        expect(screen.getByText(maybe)).toBeInTheDocument();
      });
    },
  );

  describe('guest', () => {
    it('disables Accept and Decline with the guest reason', () => {
      mockCampaign = campaignOf('guest');
      render(<ContractMarketPage />);
      const id = SAMPLE_OFFERS[0].id;

      expect(screen.getByTestId(`offer-accept-${id}`)).toHaveAttribute(
        'title',
        COOP_GUEST_MARKET_REFUSAL,
      );
      expect(screen.getByTestId(`offer-decline-${id}`)).toHaveAttribute(
        'title',
        COOP_GUEST_MARKET_REFUSAL,
      );
    });
  });
});
