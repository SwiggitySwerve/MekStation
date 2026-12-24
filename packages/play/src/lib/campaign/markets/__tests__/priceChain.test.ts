/**
 * One campaign with every price setting at a different number, followed through
 * each place money changes hands. A wrong or missing setting changes a number
 * here; each is worked out by hand in the comment above it.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import { PartQuality } from '@/types/campaign/quality/PartQuality';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import { UnitFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import type { IOutcomeUnitWritePlan } from '../../battleUnitManifest';

import { offerBattleLosses } from '../../contracts/battleLossCompensation';
import { orderRefund } from '../../repair/orderPayment';
import { orderedPartPrice } from '../../repair/supplyPrice';
import { computeSalvage } from '../../salvage/salvageEngine';
import { partSalePrice } from '../partSale';
import { generateUnitOffers, purchaseUnit } from '../unitMarket';
import { UNIT_MARKET_DESIGNS } from '../unitMarketDesigns';
import { unitSaleValue } from '../unitSale';

const options = {
  ...createDefaultCampaignOptions(),
  innerSphereUnitPriceMultiplier: 1.1,
  innerSpherePartPriceMultiplier: 1.3,
  clanUnitPriceMultiplier: 2.3,
  mixedTechUnitPriceMultiplier: 2.9,
  clanPartPriceMultiplier: 3.1,
  commonPartPriceMultiplier: 3.7,
  mixedTechPartPriceMultiplier: 4.1,
  acquisitionCostMultiplier: 1.9,
  damagedEquipmentMultiplier: 0.7,
  usedPriceQualityC: 0.6,
  unrepairablePartsValueMultiplier: 0.31,
  cancelledOrderRefundMultiplier: 0.37,
  // Enough offers that the first die roll cannot leave the market empty.
  unitMarketRarityModifier: 5,
  payForRepairs: true,
};

const campaign = {
  id: 'campaign-chain',
  currentDate: new Date('3025-06-15T00:00:00Z'),
  campaignType: CampaignType.MERCENARY,
  forces: new Map([['root', { id: 'root', unitIds: [] }]]),
  rootForceId: 'root',
  missions: new Map(),
  finances: { transactions: [], balance: new Money(10_000_000) },
  options,
  unitCombatStates: {},
} as unknown as ICampaign;

/** A Locust LCT-1V, list price 1,512,400. */
const locust = UNIT_MARKET_DESIGNS[0]!;

const state = (centerTorso: number) => ({
  ...createInitialCombatState({
    unitId: 'unit-1',
    armorPerLocation: { center_torso: 10 },
    structurePerLocation: { center_torso: 6 },
  }),
  currentStructurePerLocation: { center_torso: centerTorso },
});

const maxStates = {
  'unit-1': {
    unitId: 'unit-1',
    maxArmorPerLocation: { center_torso: 10 },
    maxStructurePerLocation: { center_torso: 6 },
    maxAmmoPerBin: {},
    newPrice: { cBills: 1_512_400, techBase: 'INNER_SPHERE' },
  },
};

const used = (centerTorso: number): ICampaign => ({
  ...campaign,
  unitCombatStates: { 'unit-1': state(centerTorso) },
  unitMaxStates: maxStates,
  unitMaintenance: {
    'unit-1': { quality: PartQuality.C },
  } as unknown as ICampaign['unitMaintenance'],
});

it('the market offer and what it charges', () => {
  const offers = generateUnitOffers(campaign, () => 0);
  const offer = offers[0]!;
  expect(offer.unitId).toBe(locust.id);
  // Both dice 1: 100 + (3 + 1 for the open market) * 5.
  expect(offer.pricePercent).toBe(120);
  const bought = purchaseUnit(campaign, offer.id, offers);
  // 1,512,400 * 1.1 = 1,663,640; * 1.2 = 1,996,368.
  expect(bought.cost).toBe(1_996_368);
  expect(bought.campaign!.finances.balance.amount).toBe(8_003_632);
});

it('the sale of a used unit, damaged and then beyond repair', () => {
  // 1,512,400 * 1.1 = 1,663,640; quality C 0.6 = 998,184; damaged 0.7.
  expect(unitSaleValue(used(3), 'unit-1', locust, 1_512_400).price).toBe(
    698_729,
  );
  // Center torso gone: 998,184 * 0.31, in place of the damaged price.
  expect(unitSaleValue(used(0), 'unit-1', locust, 1_512_400).price).toBe(
    309_437,
  );
});

it('a part order, its cancellation and its sale', () => {
  // 4 medium lasers at 40,000 * 1.9 to find them * 1.3 Inner Sphere.
  const ordered = orderedPartPrice(options, 'medium-laser', 4);
  expect(ordered).toBe(395_200);
  // 395,200 * 0.37.
  expect(orderRefund(campaign, ordered)).toBe(146_224);
  const stored = {
    ...campaign,
    partsInventory: [
      { partId: 'medium-laser', quantity: 4, quality: PartQuality.C },
    ] as unknown as ICampaign['partsInventory'],
  };
  // 395,200 * 0.6 for quality C.
  expect(partSalePrice(stored, 'medium-laser', 4)).toBe(237_120);
});

const destroyed = {
  unitId: 'unit-1',
  side: GameSide.Opponent,
  destroyed: true,
  finalStatus: UnitFinalStatus.Destroyed,
  internalsRemaining: { center_torso: 0 },
  armorRemaining: {},
  destroyedLocations: [],
  destroyedComponents: ['Medium Laser'],
  ammoRemaining: {},
  heatEnd: 0,
  pilotState: {},
};

const outcome = {
  matchId: 'match-1',
  contractId: 'contract-1',
  capturedAt: '3025-06-15T00:00:00Z',
  report: { log: [], units: [] },
  unitDeltas: [destroyed],
} as unknown as ICombatOutcome;

it('salvage values', () => {
  const salvage = (priceOptions?: ICampaign['options']) =>
    computeSalvage(outcome, null, {
      priceOptions,
      lookup: () => ({
        designation: 'Locust LCT-1V',
        tonnage: 20,
        battleValue: 432,
        unitType: 'BattleMech',
        techBase: 'INNER_SPHERE',
      }),
    }).pool.candidates.map(({ originalValue }) => originalValue);
  // 432 BV * 2,500 = 1,080,000 * 1.1; a medium laser 40,000 * 1.3.
  expect(salvage(options)).toEqual([1_188_000, 52_000]);
  expect(salvage()).toEqual([1_080_000, 40_000]);
});

it('the employer payment for a lost unit', () => {
  const steps = {
    pay: 7,
    support: 13,
    transport: 7,
    salvage: 5,
    command: 7,
  };
  const contract = {
    ...createContract({
      id: 'contract-1',
      name: 'Hold the Line',
      employerId: 'davion',
      targetId: 'liao',
      paymentTerms: createPaymentTerms({
        basePayment: new Money(400),
        successPayment: new Money(600),
        failurePayment: new Money(50),
      }),
    }),
    terms: { offered: steps, agreed: steps, fullPay: 1_000_000 },
  };
  const before = {
    ...campaign,
    missions: new Map([[contract.id, contract]]),
    unitMaxStates: maxStates,
  } as unknown as ICampaign;
  const { campaign: after } = offerBattleLosses({
    before,
    after: { ...before, unitCombatStates: { 'unit-1': state(0) } },
    outcome,
    plan: {
      writes: [{ delta: destroyed, rosterUnitId: 'unit-1' }],
    } as unknown as IOutcomeUnitWritePlan,
  });
  // 1,512,400 * 1.1 = 1,663,640; support step 13 pays half.
  expect(after.battleLossOffers?.map(({ amount }) => amount)).toEqual([
    831_820,
  ]);
});
