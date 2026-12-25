/** The follow-up a successful contract can lead to. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { loadStarMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract, type IContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';

import {
  followUpsToKeep,
  generateFollowupContract,
  offerFollowUp,
} from '../followUpContract';

const at = (day: string) => new Date(`${day}T12:00:00.000Z`);

const company = (
  options: Partial<ICampaign['options']> = {},
): ICampaignWithCommand => ({
  ...createCampaign('Follow-ups', 'mercenary', {
    variableContractLength: false,
    ...options,
  }),
  id: 'company',
  rngSeed: 7,
  currentDate: at('3025-04-02'),
});

/** Half a year at 100,000 a month. */
const ended = (over: Partial<IContract> = {}): IContract => ({
  ...createContract({
    id: 'c1',
    name: 'Security Duty for Kurita',
    employerId: 'Kurita',
    targetId: 'Davion',
    systemId: 'An Ting',
    status: MissionStatus.SUCCESS,
    startDate: at('3024-10-04').toISOString(),
    endDate: at('3025-04-02').toISOString(),
    paymentTerms: createPaymentTerms({ basePayment: new Money(600_000) }),
  }),
  atbContractType: AtBContractType.SECURITY_DUTY,
  ...over,
});

/** The follow-up in which the drawn type is the `index`th of its group. */
function next(
  campaign: ICampaign,
  completed: IContract,
  ...rolls: number[]
): IContract {
  let turn = 0;
  const offer = generateFollowupContract(
    campaign,
    completed,
    () => rolls[turn++] ?? 0.3,
  );
  if (!offer) throw new Error('no follow-up');
  return offer;
}

const monthly = ({ paymentTerms, startDate, endDate }: IContract): number =>
  (paymentTerms.basePayment.amount * 30 * 86_400_000) /
  (Date.parse(endDate!) - Date.parse(startDate!));

// Runs before any map is loaded, as a battle can.
it('names the same enemy with and without the star map', async () => {
  const enemies = () =>
    [0, 0.3, 0.6, 0.9].map((type) => {
      const { atbContractType, targetId } = next(
        company(),
        ended(),
        0,
        0.9,
        type,
      );
      return [atbContractType, targetId];
    });
  const without = enemies();
  await loadStarMap();
  expect(enemies()).toEqual(without);
  expect(without).toContainEqual([AtBContractType.RIOT_DUTY, 'Rebels']);
  expect(without).toContainEqual([AtBContractType.GARRISON_DUTY, 'Davion']);
});

it.each([0, 0.3, 0.6, 0.9])(
  'pays 10%% more a month for other work of the same employer (type roll %s)',
  (type) => {
    const offer = next(company(), ended(), 0, 0, type);
    expect(offer).toMatchObject({
      employerId: 'Kurita',
      systemId: 'An Ting',
      status: MissionStatus.PENDING,
      followUpOf: 'c1',
      startDate: at('3025-04-02').toISOString(),
    });
    expect(offer.atbContractType).not.toBe(AtBContractType.SECURITY_DUTY);
    expect(monthly(offer)).toBeCloseTo(110_000, 0);
  },
);

it('builds on the length that was signed, not on an early end', () => {
  const routed = ended({
    endDate: at('3024-11-04').toISOString(),
    lifecycleRulesVersion: 2,
    lifecycle: {
      termDays: 180,
      results: [],
      installments: { paidThrough: 0, creditedCents: 0 },
    },
  });
  expect(monthly(next(company(), routed))).toBeCloseTo(110_000, 0);
});

it('has terms to bargain over and counts the pay multiplier once', () => {
  const options = {
    contractBasePayMultiplier: 2,
    contractSalvageMultiplier: 0.5,
  };
  const offer = next(company(options), ended());
  expect(monthly(offer)).toBeCloseTo(110_000, 0);
  expect(offer.terms).toMatchObject({
    fullPay: offer.paymentTerms.basePayment.amount,
    multipliers: { salvage: 0.5 },
  });
});

it('comes from about half of the successful contracts, the same on every device', () => {
  const ids = Array.from({ length: 400 }, (_, index) => `contract-${index}`);
  const offered = () =>
    ids.filter((id) => offerFollowUp(company(), ended({ id })).events.length);
  const first = offered();
  expect(first.length).toBeGreaterThan(160);
  expect(first.length).toBeLessThan(240);
  expect(offered()).toEqual(first);
});

/** The first contract of this company that leads to a follow-up. */
const lucky = (): IContract => {
  for (let index = 0; index < 50; index++) {
    const contract = ended({ id: `contract-${index}` });
    if (offerFollowUp(company(), contract).events.length) return contract;
  }
  throw new Error('no contract leads to a follow-up');
};

it('goes on the market once, before the offers already there', () => {
  const other = ended({ id: 'other', status: MissionStatus.PENDING });
  const before: ICampaignWithCommand = {
    ...company(),
    contractMarket: { offers: [other], declinedOfferIds: ['other'] },
  };
  const { campaign, events } = offerFollowUp(before, lucky());
  const [offer, ...rest] = campaign.contractMarket!.offers;
  expect(offer).toMatchObject({ followUpOf: lucky().id });
  expect(rest).toEqual([other]);
  expect(campaign.contractMarket!.declinedOfferIds).toEqual(['other']);
  expect(events).toEqual([
    expect.objectContaining({
      type: 'contract_follow_up',
      description: `Kurita offers a follow-up contract: "${offer!.name}", at 10% more pay a month`,
    }),
  ]);
  expect(offerFollowUp(campaign, lucky())).toEqual({ campaign, events: [] });
  const signed: ICampaignWithCommand = {
    ...before,
    missions: new Map([[offer!.id, offer!]]),
  };
  expect(offerFollowUp(signed, lucky()).campaign).toBe(signed);
});

it.each([
  MissionStatus.PARTIAL,
  MissionStatus.FAILED,
  MissionStatus.BREACH,
  MissionStatus.ACTIVE,
])('never follows a contract that is %s', (status) => {
  const before = company();
  expect(offerFollowUp(before, { ...lucky(), status }).campaign).toBe(before);
});

it('stays away while the contract market is off', () => {
  const before = company({ contractMarketMethod: 'none' });
  expect(offerFollowUp(before, lucky()).campaign).toBe(before);
});

describe('the monthly refresh', () => {
  const made = (day: string, over: Partial<IContract> = {}) => ({
    ...next({ ...company(), currentDate: at(day) }, ended()),
    ...over,
  });
  const kept = (offer: IContract, day: string, declined: string[] = []) =>
    followUpsToKeep(
      {
        ...company(),
        contractMarket: { offers: [offer], declinedOfferIds: declined },
      },
      at(day),
    );
  const days = ({ startDate, endDate }: IContract) =>
    (Date.parse(endDate!) - Date.parse(startDate!)) / 86_400_000;

  it.each(['3025-04-02', '3025-04-30', '3025-05-01'])(
    'keeps one made on %s with its whole length, and only once',
    (day) => {
      const offer = made(day);
      const [first, ...none] = kept(offer, '3025-05-01');
      expect(none).toEqual([]);
      expect(first).toMatchObject({
        id: offer.id,
        paymentTerms: offer.paymentTerms,
        startDate: at('3025-05-01').toISOString(),
      });
      expect(days(first!)).toBe(days(offer));
      expect(kept(first!, '3025-06-01')).toEqual([]);
    },
  );

  it('drops a declined one and every ordinary offer', () => {
    const offer = made('3025-04-20');
    expect(kept(offer, '3025-05-01', [offer.id])).toEqual([]);
    expect(kept({ ...offer, followUpOf: undefined }, '3025-05-01')).toEqual([]);
  });

  it('counts across the new year', () => {
    expect(kept(made('3025-12-20'), '3026-01-01')).toHaveLength(1);
    expect(kept(made('3025-12-01'), '3026-01-01')).toEqual([]);
  });
});
