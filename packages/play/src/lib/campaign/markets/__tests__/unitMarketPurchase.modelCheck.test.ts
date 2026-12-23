/**
 * Exhaustive bounded model check of unit-market purchases: money and stock.
 *
 * Every schedule of purchase clicks (including repeats of the same offer),
 * a one-off credit, the day-advance admission flag and the month rollover is
 * explored against `purchaseUnit`, `recordTransaction` and the registered
 * `unitMarketProcessor`. An independent oracle keeps its own balance and
 * stock and predicts every purchase outcome from the four offer prices
 * written below, never from production helpers.
 *
 * Scope boundary: `purchaseUnit` currently has no non-test callers in the
 * live app; it is a standalone market module verified ahead of UI wiring.
 * The live user-reachable campaign market money path today is personnel
 * hiring (`campaignHireOfferCommand.ts`), covered separately in
 * `campaignHireOfferCommand.modelCheck.test.ts`.
 *
 * Characterized contract (current main, not an assumption): an offer's
 * `unitId` names a design (`unit-atlas-as7d`), so one purchase of a design
 * consumes every other live offer for that design, and a design already in any
 * force can't be bought. Duplicate clicks need no client identity: the offer
 * id is the payment identity (`tx-purchase-<offerId>`).
 *
 * @spec openspec/specs/markets-system/spec.md
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IForce } from '@/types/campaign/Force';
import type { IUnitMarketOffer } from '@/types/campaign/markets/marketTypes';

import { assertLedgerReconciles } from '@/lib/campaign/fastForward/invariants/ledger';
import { recordTransaction } from '@/lib/finances/FinanceService';
import {
  formatModelCheckFailure,
  verifyStateMachine,
} from '@/test-utils/stateMachineModelChecker';
import { createCampaign } from '@/types/campaign/Campaign';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import {
  UnitMarketRarity,
  UnitMarketType,
} from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';

import { unitMarketProcessor } from '../../processors/marketProcessors';
import { purchaseUnit } from '../unitMarket';

const START_BALANCE = 650;
const CREDIT = 100;
const PRE_OWNED_UNIT = 'unit-griffin-grf1n';
const DATE = new Date('3025-06-15T00:00:00Z');
const NEXT_MONTH = new Date('3025-07-01T00:00:00Z');
const ADVANCING_REFUSAL = 'Wait for the campaign clock to finish advancing.';

interface IOfferFixture {
  readonly offerId: string;
  readonly unitId: string;
  readonly baseCost: number;
  readonly pricePercent: number;
  /** The oracle's own price: written out, never computed from the offer. */
  readonly price: number;
}

const FIXTURES: readonly IOfferFixture[] = [
  {
    offerId: 'umo-a',
    unitId: 'unit-atlas-as7d',
    baseCost: 400,
    pricePercent: 100,
    price: 400,
  },
  {
    offerId: 'umo-b',
    unitId: 'unit-wolverine-wvr6r',
    baseCost: 250,
    pricePercent: 120,
    price: 300,
  },
  // Same design as umo-a: a distinct offer, not a distinct unit.
  {
    offerId: 'umo-c',
    unitId: 'unit-atlas-as7d',
    baseCost: 350,
    pricePercent: 100,
    price: 350,
  },
  // A design the campaign already fields in a sub-force.
  {
    offerId: 'umo-d',
    unitId: PRE_OWNED_UNIT,
    baseCost: 100,
    pricePercent: 100,
    price: 100,
  },
];

const OFFERS: readonly IUnitMarketOffer[] = FIXTURES.map((f) => ({
  id: f.offerId,
  unitId: f.unitId,
  unitName: f.unitId,
  rarity: UnitMarketRarity.COMMON,
  marketType: UnitMarketType.OPEN,
  quality: 'C',
  pricePercent: f.pricePercent,
  baseCost: f.baseCost,
  expirationDate: '3025-06-30',
}));

type PurchaseAction =
  | { readonly kind: 'buy'; readonly offerId: string }
  | { readonly kind: 'credit' }
  | { readonly kind: 'toggle-day-advance' }
  | { readonly kind: 'month-rollover' };

const ACTIONS: readonly PurchaseAction[] = [
  ...FIXTURES.map((f) => ({ kind: 'buy' as const, offerId: f.offerId })),
  { kind: 'credit' },
  { kind: 'toggle-day-advance' },
  { kind: 'month-rollover' },
];

interface IOracle {
  readonly balance: number;
  readonly boughtOfferIds: readonly string[];
  readonly ownedUnitIds: readonly string[];
}

interface ILastPurchase {
  readonly offerId: string;
  readonly expected: boolean;
  readonly actual: boolean;
  readonly reason?: string;
  readonly onlyFundsBlocked: boolean;
  /** The call changed the campaign it was given (it must never do so). */
  readonly mutatedInput: boolean;
  /** A refusal that still returned a campaign for the caller to commit. */
  readonly refusalReturnedCampaign: boolean;
}

interface IPurchaseModelState {
  readonly campaign: ICampaignWithCommand;
  readonly dayAdvanceInFlight: boolean;
  readonly credited: boolean;
  readonly rolledOver: boolean;
  readonly oracle: IOracle;
  /** Offers refused only for funds; a later success is a funded retry. */
  readonly fundsRefusedOfferIds: readonly string[];
  /** Outcome of the purchase that produced this state; excluded from the key. */
  readonly last?: ILastPurchase;
}

function fixture(offerId: string): IOfferFixture {
  const found = FIXTURES.find((f) => f.offerId === offerId);
  if (!found) throw new Error(`Unknown offer ${offerId}`);
  return found;
}

function makeCampaign(unitMarket: 'live' | 'absent'): ICampaignWithCommand {
  const base = createCampaign('Economy model', 'mercenary', {
    startingFunds: START_BALANCE,
    unitMarketMethod: 'none',
  });
  const force = (
    id: string,
    unitIds: string[],
    parentForceId?: string,
  ): [string, IForce] => [
    id,
    {
      id,
      name: id,
      parentForceId,
      subForceIds: parentForceId ? [] : ['force-sub'],
      unitIds,
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.LANCE,
      createdAt: '3025-06-01T00:00:00Z',
      updatedAt: '3025-06-01T00:00:00Z',
    },
  ];
  const campaign: ICampaignWithCommand = {
    ...base,
    id: 'campaign-economy',
    currentDate: DATE,
    rootForceId: 'force-root',
    forces: new Map([
      force('force-root', []),
      force('force-sub', [PRE_OWNED_UNIT], 'force-root'),
    ]),
  };
  // `absent` is an older save without a stored pool: the caller's snapshot
  // is the only offer list `purchaseUnit` can read.
  return unitMarket === 'live' ? { ...campaign, unitMarket: OFFERS } : campaign;
}

function initialState(unitMarket: 'live' | 'absent'): IPurchaseModelState {
  return {
    campaign: makeCampaign(unitMarket),
    dayAdvanceInFlight: false,
    credited: false,
    rolledOver: false,
    oracle: {
      balance: START_BALANCE,
      boughtOfferIds: [],
      ownedUnitIds: [PRE_OWNED_UNIT],
    },
    fundsRefusedOfferIds: [],
  };
}

function allUnitIds(campaign: ICampaign): string[] {
  return Array.from(campaign.forces.values())
    .flatMap((f) => f.unitIds)
    .sort();
}

function purchaseTxCount(campaign: ICampaign, offerId: string): number {
  return campaign.finances.transactions.filter(
    (tx) => tx.id === `tx-purchase-${offerId}`,
  ).length;
}

/** Oracle prediction, from the spec text and the fixture table only. */
function predictPurchase(
  s: IPurchaseModelState,
  offerId: string,
): { readonly succeeds: boolean; readonly onlyFundsBlocked: boolean } {
  const offer = fixture(offerId);
  const admitted = !s.dayAdvanceInFlight;
  const live = !s.rolledOver;
  const unowned = !s.oracle.ownedUnitIds.includes(offer.unitId);
  const affordable = s.oracle.balance >= offer.price;
  return {
    succeeds: admitted && live && unowned && affordable,
    onlyFundsBlocked: admitted && live && unowned && !affordable,
  };
}

const coverage = new Set<string>();

function fingerprint(campaign: ICampaignWithCommand): string {
  return JSON.stringify([
    campaign.finances.balance.centsValue,
    campaign.finances.transactions.map((tx) => tx.id),
    Array.from(campaign.forces.values()).map((f) => [f.id, [...f.unitIds]]),
    campaign.unitMarket?.map((o) => o.id) ?? 'absent',
  ]);
}

function buy(s: IPurchaseModelState, offerId: string): IPurchaseModelState {
  const prediction = predictPurchase(s, offerId);
  const before = fingerprint(s.campaign);
  const result = purchaseUnit(
    s.campaign,
    offerId,
    OFFERS,
    s.dayAdvanceInFlight,
  );
  const actual = result.success && result.campaign !== undefined;
  const offer = fixture(offerId);
  const last: ILastPurchase = {
    offerId,
    expected: prediction.succeeds,
    actual,
    reason: result.reason,
    onlyFundsBlocked: prediction.onlyFundsBlocked,
    mutatedInput: fingerprint(s.campaign) !== before,
    refusalReturnedCampaign: !result.success && result.campaign !== undefined,
  };

  if (!actual) {
    if (s.oracle.boughtOfferIds.includes(offerId))
      coverage.add('repeat-click-refused');
    else if (
      s.oracle.ownedUnitIds.includes(offer.unitId) &&
      offer.unitId !== PRE_OWNED_UNIT
    )
      coverage.add('same-design-other-offer-refused');
    if (offer.unitId === PRE_OWNED_UNIT) coverage.add('owned-design-refused');
    if (prediction.onlyFundsBlocked) coverage.add('insufficient-funds');
    if (s.dayAdvanceInFlight) coverage.add('day-advance-refused');
    if (s.rolledOver) coverage.add('expired-refused');
  } else {
    if (s.fundsRefusedOfferIds.includes(offerId))
      coverage.add('retry-after-funds-refusal-succeeds');
    if (s.campaign.unitMarket === undefined)
      coverage.add('snapshot-only-purchase');
  }

  const oracle: IOracle = prediction.succeeds
    ? {
        balance: s.oracle.balance - offer.price,
        boughtOfferIds: [...s.oracle.boughtOfferIds, offerId].sort(),
        ownedUnitIds: [...s.oracle.ownedUnitIds, offer.unitId].sort(),
      }
    : s.oracle;
  const fundsRefused =
    !actual &&
    prediction.onlyFundsBlocked &&
    !s.fundsRefusedOfferIds.includes(offerId);
  return {
    ...s,
    campaign: (actual ? result.campaign : s.campaign) as ICampaignWithCommand,
    oracle,
    fundsRefusedOfferIds: fundsRefused
      ? [...s.fundsRefusedOfferIds, offerId].sort()
      : s.fundsRefusedOfferIds,
    last,
  };
}

function step(
  s: IPurchaseModelState,
  action: PurchaseAction,
): IPurchaseModelState | null {
  switch (action.kind) {
    case 'buy':
      return buy(s, action.offerId);
    case 'credit': {
      if (s.credited) return null;
      const finances = {
        ...s.campaign.finances,
        ...recordTransaction(s.campaign.finances, {
          id: 'tx-model-credit',
          type: TransactionType.Income,
          amount: new Money(CREDIT),
          date: s.campaign.currentDate,
          description: 'Model credit',
        }),
      };
      return {
        ...s,
        campaign: { ...s.campaign, finances },
        credited: true,
        oracle: { ...s.oracle, balance: s.oracle.balance + CREDIT },
        last: undefined,
      };
    }
    case 'toggle-day-advance':
      return {
        ...s,
        dayAdvanceInFlight: !s.dayAdvanceInFlight,
        last: undefined,
      };
    case 'month-rollover': {
      if (s.rolledOver) return null;
      const advanced = { ...s.campaign, currentDate: NEXT_MONTH };
      const processed = unitMarketProcessor.process(advanced, NEXT_MONTH);
      return {
        ...s,
        campaign: processed.campaign as ICampaignWithCommand,
        rolledOver: true,
        last: undefined,
      };
    }
  }
}

function stateKey(s: IPurchaseModelState): string {
  return JSON.stringify([
    s.campaign.finances.balance.centsValue,
    s.campaign.finances.transactions.map((tx) => tx.id).sort(),
    Array.from(s.campaign.forces.values()).map((f) => [f.id, f.unitIds]),
    s.campaign.unitMarket?.map((o) => o.id) ?? 'absent',
    s.campaign.currentDate.toISOString(),
    s.dayAdvanceInFlight,
    s.credited,
    s.rolledOver,
    s.oracle,
    s.fundsRefusedOfferIds,
  ]);
}

function ledgerReconciles(s: IPurchaseModelState): boolean {
  try {
    assertLedgerReconciles(
      new Money(START_BALANCE),
      s.campaign.finances.transactions,
      s.campaign.finances.balance,
    );
    return true;
  } catch {
    return false;
  }
}

function formatAction(action: PurchaseAction): string {
  return action.kind === 'buy' ? `buy(${action.offerId})` : action.kind;
}

describe('unit market purchase exhaustive model check (money and stock)', () => {
  it('pays at most once per offer, stocks exactly what was paid for, and never loses stock', () => {
    coverage.clear();
    const result = verifyStateMachine<IPurchaseModelState, PurchaseAction>({
      initialState: initialState('live'),
      extraInitialStates: [initialState('absent')],
      actions: ACTIONS,
      step,
      stateKey,
      maxStates: 20_000,
      maxDepth: 24,
      invariants: [
        {
          name: 'ledger-reconciles',
          check: ledgerReconciles,
        },
        {
          name: 'balance-matches-oracle',
          check: (s) =>
            s.campaign.finances.balance.centsValue === s.oracle.balance * 100,
          describeFailure: (s) =>
            `balance ${s.campaign.finances.balance.amount} != oracle ${s.oracle.balance}`,
        },
        {
          name: 'balance-never-negative',
          check: (s) => !s.campaign.finances.balance.isNegative(),
        },
        {
          name: 'one-payment-per-offer-and-only-for-oracle-purchases',
          check: (s) =>
            FIXTURES.every(
              (f) =>
                purchaseTxCount(s.campaign, f.offerId) ===
                (s.oracle.boughtOfferIds.includes(f.offerId) ? 1 : 0),
            ),
          describeFailure: (s) =>
            `purchase txs [${s.campaign.finances.transactions.map((t) => t.id).join(', ')}] vs oracle [${s.oracle.boughtOfferIds.join(', ')}]`,
        },
        {
          name: 'stock-equals-pre-owned-plus-paid-units',
          check: (s) =>
            JSON.stringify(allUnitIds(s.campaign)) ===
            JSON.stringify(s.oracle.ownedUnitIds),
          describeFailure: (s) =>
            `forces [${allUnitIds(s.campaign).join(', ')}] vs oracle [${s.oracle.ownedUnitIds.join(', ')}]`,
        },
        {
          name: 'paid-offers-leave-the-live-market',
          check: (s) =>
            s.campaign.unitMarket === undefined ||
            s.campaign.unitMarket.every(
              (o) => !s.oracle.boughtOfferIds.includes(o.id),
            ),
        },
      ],
      transitionInvariants: [
        {
          name: 'purchase-outcome-matches-oracle',
          check: (_from, action, to) =>
            action.kind !== 'buy' ||
            to.last === undefined ||
            to.last.expected === to.last.actual,
          describeFailure: (_from, action, to) =>
            `${formatAction(action)}: oracle expected ${String(to.last?.expected)}, production ${String(to.last?.actual)} (${to.last?.reason ?? 'no reason'})`,
        },
        {
          name: 'purchase-never-mutates-its-input-and-refusal-returns-nothing',
          check: (_from, action, to) =>
            action.kind !== 'buy' ||
            to.last === undefined ||
            (!to.last.mutatedInput && !to.last.refusalReturnedCampaign),
        },
        {
          name: 'refusal-reasons-name-funds-and-admission',
          check: (from, action, to) =>
            action.kind !== 'buy' ||
            to.last?.actual !== false ||
            (from.dayAdvanceInFlight
              ? to.last.reason === ADVANCING_REFUSAL
              : !to.last.onlyFundsBlocked ||
                to.last.reason === 'Insufficient funds'),
        },
        {
          name: 'successful-purchase-debits-exact-price-once',
          check: (from, action, to) =>
            action.kind !== 'buy' ||
            to.last?.actual !== true ||
            (from.campaign.finances.balance.centsValue -
              to.campaign.finances.balance.centsValue ===
              fixture(action.offerId).price * 100 &&
              to.campaign.finances.transactions.length ===
                from.campaign.finances.transactions.length + 1),
        },
        {
          name: 'stock-never-shrinks',
          check: (from, _action, to) => {
            const after = allUnitIds(to.campaign);
            return allUnitIds(from.campaign).every((id) => after.includes(id));
          },
        },
      ],
    });

    if (!result.proved) {
      throw new Error(formatModelCheckFailure(result, formatAction));
    }
    expect(result.proved).toBe(true);
    expect(result).toMatchObject({
      statesExplored: 96,
      transitionsExplored: 568,
      maxDepthReached: 6,
    });
    expect([...coverage].sort()).toEqual([
      'day-advance-refused',
      'expired-refused',
      'insufficient-funds',
      'owned-design-refused',
      'repeat-click-refused',
      'retry-after-funds-refusal-succeeds',
      'same-design-other-offer-refused',
      'snapshot-only-purchase',
    ]);
  });
});
