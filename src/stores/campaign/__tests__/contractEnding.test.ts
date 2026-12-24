import type { DayReport } from '@/lib/campaign/dayAdvancement';
/**
 * Ending a contract by choice and the events of each month, through the real
 * store and day step.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IContract } from '@/types/campaign/Mission';

import { openBattles } from '@/lib/campaign/contracts/contractBattles';
import { applyPreset } from '@/lib/campaign/presetService';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { loadStarMap } from '@/lib/starmap/starMap';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';

import { acceptContractOffer } from '../campaignCommandActions';
import { campaignDayStores } from '../campaignDayStores';
import { endContract } from '../endContractAction';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '../useCampaignStore';

beforeAll(loadStarMap);

const CONTRACT = 'contract-1';
const state = () => campaignStore().getState();
const contract = () => state().campaign!.missions.get(CONTRACT) as IContract;
const balance = () => state().campaign!.finances.balance.amount;

/** A 120-day contract paying 4,000, a thousand each month, signed on `start`. */
function sign(seed = 7, options = {}, start = '3025-01-01'): void {
  const startDate = new Date(`${start}T00:00:00.000Z`);
  const endDate = new Date(startDate.getTime() + 120 * 86_400_000);
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  state().createCampaign('Gray Dawn', 'mercenary', {
    ...applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
    payForSalaries: false,
    payForMaintenance: false,
    useRoleBasedSalaries: false,
    useTurnover: false,
    useRandomEvents: false,
    ...options,
  });
  const campaign = state().campaign!;
  const root = campaign.forces.get(campaign.rootForceId)!;
  state().switchCampaign({
    ...campaign,
    rngSeed: seed,
    currentDate: startDate,
    forces: new Map([[root.id, { ...root, unitIds: ['unit-1'] }]]),
    contractMarket: {
      offers: [
        createContract({
          id: CONTRACT,
          name: 'Border Raid',
          employerId: 'Davion',
          targetId: 'Kurita',
          status: MissionStatus.PENDING,
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString(),
          paymentTerms: createPaymentTerms({
            basePayment: new Money(4000),
            successPayment: new Money(1000),
            partialPayment: new Money(500),
            failurePayment: new Money(0),
          }),
        }),
      ],
      declinedOfferIds: [],
    },
  } as ICampaignWithCommand);
  expect(acceptContractOffer(CONTRACT)).toEqual({ applied: true });
}

const advance = (days: number): readonly DayReport[] =>
  Array.from({ length: days }, () => state().advanceDay() as DayReport);

beforeEach(() => {
  jest.useFakeTimers();
  registerBuiltinProcessors(campaignDayStores);
});
afterEach(() => {
  jest.useRealTimers();
  resetCampaignStore();
});

describe('ending a contract by choice', () => {
  it('keeps what was paid, pays nothing more and costs standing once', () => {
    sign(7, { useContractEvents: false });
    advance(32);
    const paid = balance();
    expect(contract().lifecycle?.installments.paidThrough).toBe(1);

    expect(endContract(CONTRACT)).toEqual({ applied: true });
    expect(contract().status).toBe(MissionStatus.BREACH);
    const regard = () => state().campaign!.factionStandings.Davion?.regard ?? 0;
    const after = regard();
    expect(after).toBeLessThan(-5);

    expect(endContract(CONTRACT).applied).toBe(false);
    state().saveCampaign();
    resetCampaignStore();
    expect(contract().status).toBe(MissionStatus.BREACH);
    advance(100);
    expect(contract().status).toBe(MissionStatus.BREACH);
    expect(balance()).toBe(paid);
    expect(regard()).toBe(after);
  });

  it('refuses a contract that is not running', () => {
    sign();
    expect(endContract('nothing').applied).toBe(false);
  });
});

describe('monthly contract events', () => {
  /** The first seed that brings an event of this kind on 1 February. */
  function newsOf(pattern: RegExp): { news: string; before: number } {
    for (let seed = 1; seed < 400; seed += 1) {
      sign(seed, {}, '3025-02-01');
      const before = balance();
      const [report] = advance(1);
      const news = report.news?.find((line) => pattern.test(line));
      if (news) return { news, before };
    }
    throw new Error('No seed brings this event');
  }

  it('adds a tenth of a month to the balance and says so', () => {
    const { news, before } = newsOf(/adds a tenth/);
    expect(news).toContain('100 C-bills');
    expect(balance() - before).toBe(100);
  });

  it('holds back half a month of pay', () => {
    const { before } = newsOf(/holds back half/);
    expect(balance() - before).toBe(-500);
  });

  it('offers a battle on the event day', () => {
    newsOf(/major battle/);
    const battle = openBattles(contract()).find(
      ({ scenarioType }) => scenarioType === 'big_battle',
    );
    expect(battle).toMatchObject({
      offeredOn: '3025-02-01',
      dueOn: '3025-02-08',
    });
    expect(battle!.strengthPercent).toBeGreaterThan(110);
  });

  it('moves enemy morale', () => {
    const { news } = newsOf(/Civil unrest.*Enemy morale is now/);
    expect(news).toContain(contract().moraleLevel!);
  });

  it('has none with the option off', () => {
    for (let seed = 1; seed < 30; seed += 1) {
      sign(seed, { useContractEvents: false }, '3025-02-01');
      const news = advance(1).flatMap((report) => report.news ?? []);
      expect(news.filter((line) => /tenth|half|unrest/.test(line))).toEqual([]);
    }
  });
});
