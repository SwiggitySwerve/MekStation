/**
 * One campaign with every price setting at a different number, followed through
 * each place money changes hands. A wrong or missing setting changes a number
 * here; each is worked out by hand in the comment above it.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { maintenanceToday } from '@/lib/finances/FinanceService';
import { unitSaleValue } from '@/lib/finances/unitSaleValue';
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
import { applySalvage } from '../../processors/salvageProcessor';
import { orderRefund } from '../../repair/orderPayment';
import {
  orderedPartPrice,
  refitPrice,
  supplyPrice,
} from '../../repair/supplyPrice';
import { computeSalvage } from '../../salvage/salvageEngine';
import { partSalePrice } from '../partSale';
import { generateUnitOffers, purchaseUnit } from '../unitMarket';
import { UNIT_MARKET_DESIGNS } from '../unitMarketDesigns';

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
  report: { winner: GameSide.Player, log: [], units: [] },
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

/** The same settings with a price of their own for two groups. */
const grouped = {
  ...options,
  priceGroups: {
    'mech/light|innerSphere': { multiplier: 2 },
    'energy|innerSphere': { multiplier: 5 },
  },
};

/** What a unit file says the Locust costs new. */
const newPrice = {
  cBills: 1_512_400,
  techBase: 'INNER_SPHERE',
  priceGroup: 'mech/light',
};

it('the market, order, repair and sales of a group with its own price', () => {
  const dear = { ...campaign, options: grouped };
  const offers = generateUnitOffers(dear, () => 0);
  // 1,512,400 * 2 = 3,024,800; * 1.2.
  expect(purchaseUnit(dear, offers[0]!.id, offers).cost).toBe(3_629_760);
  // 3,024,800 * 0.6 * 0.7.
  const sold = { ...used(3), options: grouped };
  expect(unitSaleValue(sold, 'unit-1', locust, 1_512_400).price).toBe(
    1_270_416,
  );
  // 40,000 * 1.9 * 5 in place of 1.3, ordered or bought for the repair.
  expect(orderedPartPrice(grouped, 'medium-laser', 4)).toBe(1_520_000);
  const repair = (set: ICampaign['options']) =>
    supplyPrice(set, 'component', 'medium-laser', 1, newPrice);
  expect([repair(options), repair(grouped)]).toEqual([98_800, 380_000]);
});

it('refit has no price group, and maintenance by price has its unit one', () => {
  for (const set of [options, grouped])
    expect(refitPrice({ ...set, repairCostMultiplier: 1.5 }, 10_000, 1)).toBe(
      15_000,
    );
  const day = (set: ICampaign['options']) =>
    maintenanceToday({
      ...campaign,
      options: {
        ...set,
        payForMaintenance: true,
        maintenanceCostMultiplier: 1,
        maintenanceCostMethod: 'byPrice',
      },
      unitMaxStates: { 'unit-1': { ...maxStates['unit-1'], newPrice } },
    }).costOf(['unit-1'], 1);
  // 2% of 1,663,640 (or 3,024,800 in its group) a year, over 52 weeks of 28.
  expect([day(options), day(grouped)]).toEqual([22.85, 41.55]);
});

/** The Locust again, taken damaged and not destroyed. */
const damaged = {
  ...destroyed,
  unitRef: 'locust-lct-1v',
  destroyed: false,
  finalStatus: UnitFinalStatus.Damaged,
  internalsRemaining: { center_torso: 6 },
  destroyedComponents: ['Medium Laser'],
} as unknown as IUnitCombatDelta;
const newPrices = { 'locust-lct-1v': newPrice };

it('salvage of a design by its new price', () => {
  const values = (priceOptions: ICampaign['options'] | undefined) =>
    computeSalvage(
      { ...outcome, unitDeltas: [{ ...damaged, destroyed: true }] },
      null,
      { priceOptions, newPrices },
    ).pool.candidates.map(({ originalValue }) => originalValue);
  expect(values(options)).toEqual([1_663_640, 52_000]);
  expect(values(grouped)).toEqual([3_024_800, 200_000]);
  expect(values(undefined)).toEqual([1_512_400, 40_000]);
  // An older save: only what somebody set since applies.
  const older = {
    priceGroups: grouped.priceGroups,
  } as unknown as ICampaign['options'];
  expect(values(older)).toEqual([3_024_800, 200_000]);
});

it('a design with no known price keeps the battle value estimate', () => {
  const [unit] = computeSalvage({ ...outcome, unitDeltas: [damaged] }, null)
    .pool.candidates;
  // 1,000 battle value * 2,500.
  expect(unit!.originalValue).toBe(2_500_000);
});

it('salvage paid as a share or in cash is one number', () => {
  const resolve = (salvageRights: 'Integrated' | 'Exchange') => {
    const contract = {
      ...createContract({
        id: 'contract-1',
        name: 'Hold the Line',
        employerId: 'davion',
        targetId: 'liao',
      }),
      salvageRights,
      salvagePercent: 100,
    };
    const { campaign: after } = applySalvage(
      { ...outcome, unitDeltas: [damaged] },
      { ...campaign, missions: new Map([[contract.id, contract]]) },
      undefined,
      newPrices,
    );
    return after.salvageAllocations!['match-1']!;
  };
  // Light damage returns 75% of 1,663,640.
  expect(resolve('Integrated').mercenaryAward.totalValue).toBe(1_247_730);
  expect(resolve('Exchange').exchangePaid).toBe(1_247_730);
});

it('the employer payment for a unit whose group has its own price', () => {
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
    }),
    terms: { offered: steps, agreed: steps, fullPay: 1_000_000 },
  };
  const before = {
    ...campaign,
    options: grouped,
    missions: new Map([[contract.id, contract]]),
    unitMaxStates: { 'unit-1': { ...maxStates['unit-1'], newPrice } },
  } as unknown as ICampaign;
  const { campaign: after } = offerBattleLosses({
    before,
    after: { ...before, unitCombatStates: { 'unit-1': state(0) } },
    outcome,
    plan: {
      writes: [{ delta: destroyed, rosterUnitId: 'unit-1' }],
    } as unknown as IOutcomeUnitWritePlan,
  });
  // 3,024,800 * 0.5.
  expect(after.battleLossOffers?.map(({ amount }) => amount)).toEqual([
    1_512_400,
  ]);
});
