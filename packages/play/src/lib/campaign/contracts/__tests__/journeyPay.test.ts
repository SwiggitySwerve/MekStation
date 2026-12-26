/**
 * Real Journey Costs from the offer to the arrival: who pays what, once, and
 * under which offers.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IForce } from '@/types/campaign/Force';
import type { IContract } from '@/types/campaign/Mission';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { loadStarMap } from '@/lib/starmap/starMap';
import { buildStarmapTravelPreview } from '@/lib/starmap/starmapTravelPreview';
import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { ForceRole } from '@/types/campaign/enums/ForceRole';

import { campaignDayStores } from '../../__tests__/campaignDayStores.test-helpers';
import { acceptContract, generateAtBContracts } from '../../contractMarket';
import { createKeyedRandom } from '../../utils/campaignRng';
import { companyScale, loadCompanyBattleValues } from '../companyScale';
import { signedContract } from '../contractArrival';
import { contractFieldsFromTerms } from '../contractTerms';
import { fullJourneyPay, journeyPayAtSigning } from '../journeyPay';
import { offerJourney } from '../offerJourney';

const units = ['one', 'two'].map(
  (unitId) =>
    ({ unitId, unitRef: 'atlas-as7-d' }) as unknown as IRosterUnitProjection,
);

function company(options: Partial<ICampaignOptions> = {}): ICampaign {
  const campaign = createCampaign('Movers', 'mercenary', {
    startingFunds: 5_000_000,
    payForMaintenance: false,
    payForSalaries: false,
    useRoleBasedSalaries: false,
    ...options,
  });
  return {
    ...campaign,
    id: 'movers',
    rngSeed: 7,
    currentDate: new Date('3025-01-05T00:00:00.000Z'),
    currentSystemId: 'terra',
    rootForceId: 'root',
    forces: new Map([
      [
        'root',
        {
          id: 'root',
          forceType: ForceRole.STANDARD,
          unitIds: units.map(({ unitId }) => unitId),
          subForceIds: [],
        } as unknown as IForce,
      ],
    ]),
  };
}

const ON = { realJourneyCosts: true };
const offersOf = (campaign: ICampaign): readonly IContract[] =>
  generateAtBContracts(
    campaign,
    5,
    0,
    0,
    createKeyedRandom(campaign, 'offers'),
    String,
    // Without the stamps of the computer's clock.
  ).map((offer) => ({ ...offer, createdAt: '', updatedAt: '' }));

/** `offer` on transport step 7 (50%), 14 jumps away. */
const halfPaid = (offer: IContract): IContract => {
  const moved = { ...offer, systemId: 'luthien' };
  const terms = { ...offer.terms!, journeyPay: 0 };
  return {
    ...moved,
    ...contractFieldsFromTerms({
      ...terms,
      agreed: { ...terms.agreed, transport: 7 },
      journeyPay: fullJourneyPay(company(ON), moved),
    }),
  };
};

const travelTo = (campaign: ICampaign, systemId = 'luthien') =>
  buildStarmapTravelPreview(campaign, systemId, campaignDayStores);

beforeAll(async () => {
  await loadStarMap();
  campaignDayStores.roster.setState({
    units,
    pilots: units.map(
      ({ unitId }) =>
        ({
          pilotId: unitId,
          status: CampaignPilotStatus.Active,
        }) as ICampaignRosterEntry,
    ),
  });
});

describe('Real Journey Costs', () => {
  it('changes nothing about offers or prices while it is off or absent', () => {
    const { realJourneyCosts: _, ...before } = company().options;
    const old = { ...company(), options: before as ICampaignOptions };
    const offers = offersOf(old);
    expect(offersOf(company())).toEqual(offers);
    expect(offers.every(({ terms }) => !('journeyPay' in terms!))).toBe(true);
    expect(travelTo(old).travelFees).toEqual(travelTo(company()).travelFees);
    const [offer] = offers;
    expect(acceptContract(old, offer!).finances).toBe(old.finances);
    expect(offerJourney(old, offer!, campaignDayStores)).toBeUndefined();
  });

  it('adds only the journey money to the same offers', () => {
    const plain = offersOf(company());
    const real = offersOf(company(ON));
    expect(
      real.map(({ terms: { journeyPay: _, ...terms } = {}, ...offer }) => ({
        ...offer,
        terms,
      })),
    ).toEqual(plain);
    expect(real.every(({ terms }) => terms!.journeyPay! >= 0)).toBe(true);
  });

  it('says what the journey costs on every offer the market makes elsewhere', () => {
    const campaign = company(ON);
    const away = offersOf(campaign).filter(
      ({ terms }) => terms!.journeyPay! > 0,
    );
    expect(away.length).toBeGreaterThan(0);
    for (const offer of away)
      expect(
        offerJourney(campaign, offer, campaignDayStores)?.price.amount,
      ).toBeGreaterThan(0);
  });

  it('pays 500,000 a jump by the transport terms, once, at signing', () => {
    const campaign = company(ON);
    const offer = halfPaid(offersOf(campaign)[0]!);
    expect(offer.terms!.journeyPay).toBe(14 * 500_000);
    expect(journeyPayAtSigning(offer.terms)).toBe(3_500_000);
    const signed = acceptContract(campaign, offer);
    expect(signed.finances.balance.amount).toBe(8_500_000);
    expect(signed.finances.transactions.at(-1)).toMatchObject({
      id: `tx-journey-pay-${offer.id}`,
      type: 'contract_payment',
    });
    const again = acceptContract({ ...signed, missions: new Map() }, offer);
    expect(again.finances).toBe(signed.finances);
    // The final settlement pays `paymentTerms`, so the money is not there.
    expect(offer.paymentTerms.transportPayment.amount).toBe(0);
  });

  it('charges the whole journey although the employer has paid', () => {
    const campaign = company(ON);
    const offer = halfPaid(offersOf(campaign)[0]!);
    const without = travelTo(campaign);
    const preview = travelTo(
      acceptContract(campaign, signedContract(campaign, offer)),
    );
    expect(preview.employerShare).toBe(0);
    // 2 'Mechs 3,285, 2 people 3,285 and a collar 14,286 for 115 days.
    expect(preview.elapsedDays).toBe(115);
    expect(preview.travelFees.amount).toBe(20_856 * 115 + 1_400_000);
    expect(without.travelFees).toEqual(preview.travelFees);
    expect(offerJourney(campaign, offer, campaignDayStores)).toMatchObject({
      price: preview.travelFees,
      pay: 3_500_000,
      lowestFunds: preview.lowestFunds,
    });
    expect(preview.lowestFunds!.amount).toBe(8_500_000 - 3_798_440);
  });

  it('keeps the price each signed contract was offered under', () => {
    const plain = { ...halfPaid(offersOf(company())[0]!) };
    const { journeyPay: _, ...terms } = plain.terms!;
    const oldOffer = { ...plain, terms };
    const switchedOn = acceptContract(company(ON), oldOffer);
    const never = acceptContract(company(), oldOffer);
    expect(travelTo(switchedOn).travelFees).toEqual(travelTo(never).travelFees);
    expect(travelTo(switchedOn).employerShare).toBe(0.5);

    const real = acceptContract(company(ON), plain);
    const switchedOff = { ...real, options: company().options };
    expect(travelTo(switchedOff).travelFees).toEqual(travelTo(real).travelFees);
  });

  it('takes no share from an employer that has paid, beside an older contract', () => {
    const [first, second] = offersOf(company(ON)).map(halfPaid);
    const { journeyPay: _, ...terms } = first!.terms!;
    const old = {
      ...first!,
      terms: { ...terms, agreed: { ...terms.agreed, transport: 1 } },
    };
    const alone = acceptContract(company(ON), old);
    const both = acceptContract(alone, second!);
    expect(travelTo(both).employerShare).toBe(0);
    expect(travelTo(both).travelFees).toEqual(travelTo(alone).travelFees);
  });

  it('is free of charge without pay for travel', () => {
    const free = company({ ...ON, payForTransport: false });
    expect(travelTo(free).travelFees.isZero()).toBe(true);
    expect(offersOf(free)).toEqual(offersOf(company()));
  });

  it('doubles the money when the company leaves a hiring hall', () => {
    const offer = { ...offersOf(company(ON))[0]!, systemId: 'terra' };
    const hall = { ...company(ON), currentSystemId: 'galatea' };
    const jumps = travelTo(hall, 'terra').jumpCount;
    expect(fullJourneyPay(hall, offer)).toBe(jumps * 1_000_000);
    expect(fullJourneyPay(company(ON), offer)).toBe(0);
  });
});

describe('the scale of a company', () => {
  const read = jest.fn();
  const fetchBefore = global.fetch;
  afterEach(() => {
    global.fetch = fetchBefore;
  });

  it('grows with each begun 20,500 Battle Value in combat formations', async () => {
    const campaign = { ...company(ON), id: 'scaled' };
    expect(loadCompanyBattleValues(company(), units)).toBeNull();
    // Not read yet: never below 1 for a company that can fight.
    expect(companyScale(campaign)).toBe(1);
    global.fetch = read.mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: [{ id: 'atlas-as7-d', bv: 10_251 }],
      }),
    });
    await loadCompanyBattleValues(campaign, units);
    expect(companyScale(campaign)).toBe(2);
    expect(loadCompanyBattleValues(campaign, units)).toBeNull();
    const changed = [{ ...units[0]!, unitRef: 'locust-lct-1v' }];
    expect(loadCompanyBattleValues(campaign, changed)).not.toBeNull();
    expect(companyScale({ ...campaign, forces: new Map() })).toBe(0);
  });
});
