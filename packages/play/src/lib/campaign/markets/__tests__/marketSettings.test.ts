/**
 * The settings that decide what may be traded and how much comes back, each
 * beside a save from before the setting.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { UnitMarketType } from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';

import { refundOrder } from '../../repair/orderPayment';
import { partSaleRefusal } from '../partSale';
import { generateUnitOffers, purchaseUnit } from '../unitMarket';
import { UNIT_MARKET_DESIGNS } from '../unitMarketDesigns';
import { unitSaleRefusal } from '../unitSale';

/** A mercenary company in 3025 with money and no unit. */
function company(options: Partial<ICampaignOptions> = {}): ICampaign {
  return {
    id: 'campaign-settings',
    currentDate: new Date('3025-06-15T00:00:00Z'),
    campaignType: CampaignType.MERCENARY,
    forces: new Map([['root', { id: 'root', unitIds: [] }]]),
    rootForceId: 'root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(100_000_000) },
    options: { ...createDefaultCampaignOptions(), ...options },
    unitCombatStates: {},
    partsInventory: [{ partId: 'medium-laser', quantity: 1 }],
  } as unknown as ICampaign;
}

/** With every die 0 the first offer is a Locust, a light Inner Sphere 'Mech. */
const offersOf = (campaign: ICampaign) => generateUnitOffers(campaign, () => 0);
const enough = { unitMarketRarityModifier: 5 };
const noLight = {
  priceGroups: { 'mech/light|innerSphere': { mayBuy: false } },
};

describe('unit market settings', () => {
  it('prices an offer by its group, also in an older save', () => {
    const priceGroups = { 'mech/light|innerSphere': { multiplier: 3 } };
    const [locust] = UNIT_MARKET_DESIGNS;
    const priced = (campaign: ICampaign) => offersOf(campaign)[0]!.baseCost;
    const older = (campaign: ICampaign): ICampaign => {
      const { innerSphereUnitPriceMultiplier: _, ...saved } = campaign.options;
      return { ...campaign, options: saved as ICampaignOptions };
    };
    const set = company({ ...enough, priceGroups });
    expect(priced(set)).toBe(locust!.baseCost * 3);
    expect(priced(older(set))).toBe(locust!.baseCost * 3);
    expect(priced(older(company(enough)))).toBe(locust!.baseCost);
  });

  it('never offers a group that may not be bought', () => {
    const offered = offersOf(company({ ...enough, ...noLight })).map(
      ({ unitId }) => unitId,
    );
    expect(offered).not.toContain(UNIT_MARKET_DESIGNS[0]!.id);
  });

  it('refuses a standing offer of that group and names it', () => {
    const offers = offersOf(company(enough));
    const bought = purchaseUnit(company(noLight), offers[0]!.id, offers);
    expect(bought).toEqual({
      success: false,
      reason:
        "This campaign does not allow buying from the group Light 'Mechs (Inner Sphere).",
    });
  });

  it('adds the setting to how many units each market has', () => {
    // Ubiquitous rolls leave some: d6 + 10 - 10 - 3 civilians and platoons.
    const few = offersOf(company({ unitMarketRarityModifier: -10 }));
    expect(
      few.filter(
        ({ marketType, unitId }) =>
          marketType !== UnitMarketType.CIVILIAN &&
          !unitId.startsWith('infantry:'),
      ),
    ).toEqual([]);
    expect(few.length).toBeLessThan(15);
    expect(offersOf(company(enough)).length).toBeGreaterThan(
      offersOf(company()).length,
    );
  });
});

const live = {
  dayAdvanceInFlight: false,
  deployedUnitIds: [],
  battlePending: false,
};

describe('selling switched off', () => {
  it('refuses a unit sale', () => {
    expect(unitSaleRefusal(company({ sellUnits: false }), 'u', live)).toBe(
      "Selling units is off in this campaign's options.",
    );
    expect(
      unitSaleRefusal(company({ sellUnits: undefined }), 'u', live),
    ).toBeUndefined();
  });

  it('refuses a part sale', () => {
    const refusal = (sellParts?: boolean) =>
      partSaleRefusal(company({ sellParts }), 'medium-laser', 1, false);
    expect(refusal(false)).toBe(
      "Selling parts is off in this campaign's options.",
    );
    expect(refusal(undefined)).toBeUndefined();
  });
});

describe('cancelled orders', () => {
  const refunded = (cancelledOrderRefundMultiplier: number | undefined) =>
    refundOrder(company({ cancelledOrderRefundMultiplier }), {
      orderId: 'order-1',
      price: 101,
      description: 'Cancelled',
    }).transactions.map(({ amount }) => amount.amount);

  it('pays back the share in whole C-bills, all of it in an older save', () => {
    expect(refunded(0.5)).toEqual([51]);
    expect(refunded(undefined)).toEqual([101]);
    expect(refunded(0)).toEqual([]);
  });
});
