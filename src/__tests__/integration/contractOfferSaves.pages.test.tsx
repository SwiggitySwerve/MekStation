/**
 * The Contract Market while a choice about an offer waits for its save: nothing
 * looks decided, nothing can be pressed twice, and the answer is told on the
 * visit of the campaign the choice was made in.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  _resetCampaignSyncTransportsForTest,
  registerCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { loadStarMap } from '@/lib/starmap/starMap';
import ContractMarketPage from '@/pages/gameplay/campaigns/[id]/contract-market';
import { resetDayWorld } from '@/stores/campaign/__tests__/campaignDayWorld.test-helpers';
import {
  buildOfferWorld,
  heldSave,
  leaveCampaign,
  live,
  LOCKED_OFFER,
  OFFER_MATCH,
  OPEN_OFFER,
} from '@/stores/campaign/__tests__/contractOfferWorld.test-helpers';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore as campaignStore } from '@/stores/campaign/useCampaignStore';

import { createFakeHostTransport } from '../pages/gameplay/campaigns/coopCampaign.test-support';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () =>
  jest
    .requireActual('./campaignPageShell.test-helpers')
    .campaignPageShellMock(),
);
/** While set, the star map is still being read. */
let mockMap: Promise<void> | undefined;
jest.mock('@/stores/campaign/withStarMap', () => ({
  ...jest.requireActual('@/stores/campaign/withStarMap'),
  withStarMap: (_failed: unknown, run: () => unknown) =>
    mockMap ? mockMap.then(run) : run(),
}));

const REFUSAL = 'MekStation answered with error 500';
const card = () => screen.queryByTestId(`offer-card-${OPEN_OFFER}`);
const accept = () => screen.getByTestId(`offer-accept-${OPEN_OFFER}`);
const decline = () => screen.getByTestId(`offer-decline-${OPEN_OFFER}`);
const button = (name: string) => screen.getByRole('button', { name });
const press = (element: HTMLElement) => userEvent.click(element);
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

type World = Awaited<ReturnType<typeof buildOfferWorld>>;
/** The save on its way, answered with everything that follows on the page. */
async function saveOf({ server }: World) {
  const reply = await act(() => heldSave(server));
  return async (mode: 'ok' | 'fail') => {
    reply(mode);
    await settle();
  };
}
async function negotiate(): Promise<void> {
  const [first] = screen.getAllByRole('button', { name: 'Negotiate' });
  await press(first);
}

beforeAll(loadStarMap);
beforeEach(() => {
  resetDayWorld();
  mockMap = undefined;
});
afterEach(() => {
  resetDayWorld();
  _resetCampaignSyncTransportsForTest();
});

describe('a declined offer', () => {
  it('stays until it is saved, and is declined once', async () => {
    const world = await buildOfferWorld();
    render(<ContractMarketPage />);
    await userEvent.dblClick(decline());
    const answer = await saveOf(world);
    expect(card()).toBeInTheDocument();
    expect(decline()).toBeDisabled();
    expect(accept()).toBeDisabled();
    await answer('ok');
    expect(card()).not.toBeInTheDocument();
    expect(live().contractMarket!.declinedOfferIds).toEqual([OPEN_OFFER]);
    expect(screen.queryByTestId('action-error')).not.toBeInTheDocument();
  });

  it('is on offer again when it is not saved, with the reason', async () => {
    const world = await buildOfferWorld();
    render(<ContractMarketPage />);
    await press(decline());
    await (
      await saveOf(world)
    )('fail');
    expect(card()).toBeInTheDocument();
    expect(screen.getByTestId('action-error')).toHaveTextContent(REFUSAL);

    await press(decline());
    await settle();
    expect(card()).not.toBeInTheDocument();
    expect(screen.queryByTestId('action-error')).not.toBeInTheDocument();
  });
});

describe('the Negotiate dialog', () => {
  it('tells the result of haggling only once it is saved', async () => {
    const world = await buildOfferWorld();
    render(<ContractMarketPage />);
    await negotiate();
    await press(button('Haggle Over the Offer'));
    const answer = await saveOf(world);
    expect(screen.queryByText(/^Ada Quill haggled/)).not.toBeInTheDocument();
    for (const name of ['Haggle Over the Offer', 'Agree to Terms', 'Cancel'])
      expect(button(name)).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(button('Close dialog')).toBeDisabled();
    await answer('ok');
    expect(screen.getByText(/^Ada Quill haggled/)).toBeInTheDocument();
  });

  it('says why haggling was not saved, and lets it be tried again', async () => {
    const world = await buildOfferWorld();
    render(<ContractMarketPage />);
    await negotiate();
    await press(button('Haggle Over the Offer'));
    await (
      await saveOf(world)
    )('fail');
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSAL);
    expect(screen.queryByText(/^Ada Quill haggled/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('action-error')).not.toBeInTheDocument();

    await press(button('Haggle Over the Offer'));
    await settle();
    expect(screen.getByText(/^Ada Quill haggled/)).toBeInTheDocument();
    expect(screen.queryByText(REFUSAL)).not.toBeInTheDocument();
  });

  it('closes on Agree to Terms once they are saved, and keeps the moves if not', async () => {
    const world = await buildOfferWorld();
    render(<ContractMarketPage />);
    await negotiate();
    await press(button('Lower Transport'));
    await press(button('Lower Transport'));
    await press(button('Raise Pay'));
    const pay = screen.getByTestId('term-pay').textContent;
    await press(button('Agree to Terms'));
    const answer = await saveOf(world);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await answer('fail');
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSAL);
    expect(screen.getByTestId('term-pay')).toHaveTextContent(pay!);

    await press(button('Agree to Terms'));
    await settle();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(live().contractMarket!.offers[0].terms!.agreed.pay).toBe(8);
  });
});

describe('when the campaign is left before the answer', () => {
  it.each(['ok', 'fail'] as const)(
    'tells it nowhere else and holds nothing there (%s)',
    async (mode) => {
      const world = await buildOfferWorld();
      render(<ContractMarketPage />);
      await press(decline());
      const answer = await saveOf(world);
      let left!: ReturnType<typeof leaveCampaign>;
      act(() => {
        left = leaveCampaign();
      });
      expect(screen.getByTestId(`offer-accept-${LOCKED_OFFER}`)).toBeEnabled();
      await answer(mode);
      expect(screen.queryByTestId('action-error')).not.toBeInTheDocument();
      act(() => left.comeBack());
      expect(screen.queryByTestId('action-error')).not.toBeInTheDocument();
    },
  );

  it('does not open the negotiation again on the way back', async () => {
    await buildOfferWorld();
    render(<ContractMarketPage />);
    await negotiate();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => leaveCampaign().comeBack());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('leaves the choice of a later visit alone', async () => {
    const world = await buildOfferWorld('single');
    let mapRead!: () => void;
    mockMap = new Promise((resolve) => {
      mapRead = resolve;
    });
    render(<ContractMarketPage />);
    await press(accept());
    act(() => leaveCampaign().comeBack());
    const first = mapRead;
    mockMap = new Promise(() => {});
    await press(accept());
    first();
    await settle();
    // The first one is over. The second one still waits, and says so.
    expect(accept()).toBeDisabled();
    expect(screen.queryByTestId('action-error')).not.toBeInTheDocument();
    expect(world.store.getState().campaign!.missions.size).toBe(0);
  });
});

describe('an accepted offer', () => {
  it('is not signed on another visit than the one it was pressed on', async () => {
    await buildOfferWorld('single');
    let mapRead!: () => void;
    mockMap = new Promise((resolve) => {
      mapRead = resolve;
    });
    render(<ContractMarketPage />);
    await press(accept());
    expect(accept()).toBeDisabled();
    act(() => leaveCampaign().comeBack());
    mapRead();
    await settle();
    expect(live().missions.has(OPEN_OFFER)).toBe(false);
    expect(campaignStore().getState().activityLog).toEqual([]);

    mockMap = undefined;
    await press(accept());
    expect(live().missions.has(OPEN_OFFER)).toBe(true);
    expect(card()).not.toBeInTheDocument();
  });

  /** Edits waiting to be saved, which go to the server before the signing. */
  async function hostWithEdits() {
    const world = await buildOfferWorld();
    const { transport, sent } = createFakeHostTransport(
      OFFER_MATCH,
      () => null,
    );
    registerCampaignSyncTransport(transport);
    useCampaignPersistenceStore.getState().markDirty();
    render(<ContractMarketPage />);
    await userEvent.dblClick(accept());
    return { sent, answer: await saveOf(world) };
  }

  it('goes to the campaign host once, after what was not saved', async () => {
    const { sent, answer } = await hostWithEdits();
    expect(sent).toEqual([]);
    await answer('ok');
    expect(sent).toHaveLength(1);
    expect(accept()).toBeDisabled();
    expect(live().missions.has(OPEN_OFFER)).toBe(false);
    expect(campaignStore().getState().activityLog).toEqual([]);
  });

  it('does not go to the campaign host when that save fails', async () => {
    const { sent, answer } = await hostWithEdits();
    await answer('fail');
    expect(sent).toEqual([]);
    expect(screen.getByTestId('action-error')).toHaveTextContent(REFUSAL);
    expect(accept()).toBeEnabled();
  });

  it('does not go to the campaign host from a later visit', async () => {
    const { sent, answer } = await hostWithEdits();
    act(() => leaveCampaign().comeBack());
    await answer('ok');
    expect(sent).toEqual([]);
    expect(screen.queryByTestId('action-error')).not.toBeInTheDocument();
  });
});

it('shows a guest the offers and lets nothing be pressed', async () => {
  const { store } = await buildOfferWorld();
  store.setState({
    campaign: {
      ...live(),
      coopSession: { ...live().coopSession!, mode: 'guest' },
    },
  });
  render(<ContractMarketPage />);
  expect(accept()).toBeDisabled();
  expect(decline()).toBeDisabled();
  expect(
    screen.queryByRole('button', { name: 'Negotiate' }),
  ).not.toBeInTheDocument();
  expect(screen.getByTestId(`offer-card-${LOCKED_OFFER}`)).toBeInTheDocument();
});
