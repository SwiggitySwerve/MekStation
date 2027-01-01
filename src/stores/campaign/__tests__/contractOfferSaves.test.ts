/**
 * Declining a contract offer and bargaining over one in a co-op campaign: the
 * answer is the one its save got. Signing goes to the campaign host instead.
 */
import type { IContractTerms } from '@/types/campaign/contracts/contractTerms';

import { loadStarMap } from '@/lib/starmap/starMap';

import {
  acceptContractOffer,
  declineContractOffer,
} from '../campaignCommandActions';
import {
  agreeContractTerms,
  askOfferException,
  haggleOverOffer,
} from '../contractNegotiationActions';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignStore as campaignStore } from '../useCampaignStore';
import { resetDayWorld } from './campaignDayWorld.test-helpers';
import {
  AGREED,
  buildOfferWorld,
  heldSave,
  leaveCampaign,
  live,
  LOCKED_OFFER,
  OPEN_OFFER,
} from './contractOfferWorld.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const REFUSED = {
  applied: false,
  reason: 'MekStation answered with error 500',
};
const market = () => live().contractMarket!;
type Market = Pick<ReturnType<typeof market>, 'declinedOfferIds'> & {
  readonly offers: readonly {
    readonly id: string;
    readonly terms?: IContractTerms;
  }[];
};
const terms = ({ offers }: Market, id: string) =>
  offers.find((offer) => offer.id === id)?.terms;

const CHOICES = [
  {
    choice: 'declining',
    choose: () => declineContractOffer(OPEN_OFFER),
    isDone: ({ declinedOfferIds }: Market) =>
      declinedOfferIds.includes(OPEN_OFFER),
  },
  {
    choice: 'agreeing to terms',
    choose: () => agreeContractTerms(OPEN_OFFER, AGREED),
    isDone: (now: Market) => terms(now, OPEN_OFFER)?.agreed.pay === AGREED.pay,
  },
  {
    choice: 'haggling',
    choose: () => haggleOverOffer(OPEN_OFFER),
    isDone: (now: Market) => !!terms(now, OPEN_OFFER)?.haggle,
  },
  {
    choice: 'asking for an exception',
    choose: () => askOfferException(LOCKED_OFFER),
    isDone: (now: Market) =>
      terms(now, LOCKED_OFFER)?.haggle?.kind === 'exception',
  },
];

beforeAll(loadStarMap);
beforeEach(resetDayWorld);
afterEach(resetDayWorld);

describe.each(CHOICES)('$choice', ({ choose, isDone }) => {
  it('is not answered before the server has', async () => {
    const { server } = await buildOfferWorld();
    const answered = jest.fn();
    const answer = Promise.resolve(choose()).then(answered);
    const reply = await heldSave(server);
    expect(answered).not.toHaveBeenCalled();
    reply('ok');
    await answer;
    expect(answered).toHaveBeenCalledWith({ applied: true });
    expect(isDone(market())).toBe(true);
    expect(isDone(server.record!.body.contractMarket!)).toBe(true);
  });

  it('is taken back when the save is refused, and works the next time', async () => {
    const { server } = await buildOfferWorld();
    const before = market();
    const answer = Promise.resolve(choose());
    (await heldSave(server))('fail');
    expect(await answer).toEqual(REFUSED);
    expect(market()).toEqual(before);

    expect(await choose()).toEqual({ applied: true });
    expect(isDone(market())).toBe(true);
  });

  it('happens once when the answer is lost and it is tried again', async () => {
    const { server } = await buildOfferWorld();
    server.holdPuts = false;
    const send = global.fetch;
    let lost = false;
    global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
      const response = await send(url as string, init);
      if (lost || init?.method !== 'PUT') return response;
      lost = true;
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await choose()).toEqual({
      applied: false,
      reason: 'MekStation did not answer',
    });
    const { version } = server.record!;
    expect(isDone(market())).toBe(false);
    expect(await choose()).toEqual({ applied: true });
    expect(isDone(market())).toBe(true);
    expect(market().declinedOfferIds.length).toBeLessThan(2);
    expect(server.record!.version).toBeGreaterThanOrEqual(version);
  });

  it.each(['ok', 'fail'] as const)(
    'keeps its answer to the campaign it was made in (%s)',
    async (mode) => {
      const { server } = await buildOfferWorld();
      const answer = Promise.resolve(choose());
      const reply = await heldSave(server);
      leaveCampaign();
      const other = live();
      reply(mode);
      expect(await answer).toEqual(mode === 'ok' ? { applied: true } : REFUSED);
      expect(live()).toBe(other);
    },
  );

  it('is not for a guest, and waits for a day that is being saved', async () => {
    const { server, store } = await buildOfferWorld();
    store.setState({ dayAdvanceInFlight: true });
    let before = live();
    expect(await choose()).toEqual({
      applied: false,
      reason: 'Wait for the campaign clock to finish advancing.',
    });
    expect(live()).toBe(before);
    store.setState({
      dayAdvanceInFlight: false,
      campaign: {
        ...before,
        coopSession: { ...before.coopSession!, mode: 'guest' },
      },
    });
    before = live();
    expect(await choose()).toMatchObject({ applied: false });
    expect(live()).toBe(before);
    expect(server.heldPuts).toEqual([]);
  });
});

it('answers a solo campaign at once', async () => {
  await buildOfferWorld('single');
  expect(haggleOverOffer(OPEN_OFFER)).toEqual({ applied: true });
  expect(declineContractOffer(OPEN_OFFER)).toEqual({ applied: true });
  expect(acceptContractOffer(LOCKED_OFFER)).toEqual({ applied: true });
  expect(campaignStore().getState().activityLog).toHaveLength(1);
  expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
});

it('signs nothing while the browser storage is full, and loses nothing', async () => {
  await buildOfferWorld('single');
  const before = live();
  const full = jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
  expect(acceptContractOffer(OPEN_OFFER)).toEqual({
    applied: false,
    reason: "Nothing was signed: this browser's storage is full.",
  });
  full.mockRestore();
  expect(live()).toBe(before);
  expect(campaignStore().getState().activityLog).toEqual([]);

  expect(acceptContractOffer(OPEN_OFFER)).toEqual({ applied: true });
  void campaignStore().getState().saveCampaign();
  expect(live().missions.has(OPEN_OFFER)).toBe(true);
});

it('signs nothing when only the copy of the missions has no room', async () => {
  await buildOfferWorld('single');
  const before = live();
  const missions = campaignStore().getState().getMissionsStore()!;
  const { addMission } = missions.getState();
  missions.setState({
    addMission: (mission) => {
      addMission(mission);
      throw new Error("this browser's storage is full");
    },
  });
  expect(acceptContractOffer(OPEN_OFFER)).toMatchObject({ applied: false });
  missions.setState({ addMission });
  expect(live()).toBe(before);
  expect(campaignStore().getState().activityLog).toEqual([]);
  // A save takes the missions from that store.
  void campaignStore().getState().saveCampaign();
  expect(live().missions.has(OPEN_OFFER)).toBe(false);
});

it('neither signs nor logs a co-op contract here', async () => {
  const { server } = await buildOfferWorld();
  const before = live();
  const { activityLog } = campaignStore().getState();
  expect(acceptContractOffer(OPEN_OFFER)).toMatchObject({ applied: false });
  expect(live()).toBe(before);
  expect(campaignStore().getState().activityLog).toBe(activityLog);
  expect(server.heldPuts).toEqual([]);
});
