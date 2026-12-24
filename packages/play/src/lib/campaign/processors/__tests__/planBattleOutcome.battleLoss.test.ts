/**
 * Battle loss compensation through the post-battle planner: the employer of
 * the battle's contract pays part of the price of a unit the battle destroys.
 */
import type { IContract } from '@/types/campaign/Mission';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { newContractRules } from '@/lib/campaign/contracts/contractCompletion';
import { summarizeFinancePeriod } from '@/lib/campaign/finances/financePeriodSummary';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import { UnitFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { logger } from '@/utils/logger';

import {
  planBattleOutcome,
  type ICampaignWithBattleState,
  type IPlanBattleOutcomeInput,
} from '../planBattleOutcome';
import {
  battleScenarios,
  NOW_ISO,
  outcomeFixture,
  unitDelta,
} from './planBattleOutcome.scenarios';

const PRICE = 1_000_000;

beforeEach(() => {
  jest.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

/** The victory scenario's campaign with one priced unit and a signed contract. */
function setup({
  step = 12,
  terms = true,
  priced = true,
  contractEnds = false,
} = {}): IPlanBattleOutcomeInput {
  const [victory] = battleScenarios();
  const steps = {
    pay: 7,
    support: step,
    transport: 7,
    salvage: 5,
    command: 7,
  };
  const contract: IContract = {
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
    // A staged contract stays open after a battle; an earlier one closes.
    ...(!contractEnds &&
      newContractRules({ startDate: '3025-06-01', endDate: '3025-09-01' })),
    ...(terms && {
      terms: { offered: steps, agreed: steps, fullPay: 1_000_000 },
    }),
  };
  const campaign: ICampaignWithBattleState = {
    ...victory.campaign,
    missions: new Map([[contract.id, contract]]),
    unitCombatStates: {},
    unitMaxStates: {
      'unit-1': {
        unitId: 'unit-1',
        maxArmorPerLocation: { center_torso: 20 },
        maxStructurePerLocation: { center_torso: 16 },
        maxAmmoPerBin: {},
        ...(priced && {
          newPrice: { cBills: PRICE, techBase: 'INNER_SPHERE' },
        }),
      },
    },
  };
  return {
    campaign,
    outcome: lossOutcome('match-1'),
    roster: victory.roster,
    pilots: victory.pilots,
    nowIso: NOW_ISO,
    writesVault: true,
  };
}

function lossOutcome(matchId: string, destroyed = true) {
  return outcomeFixture({
    matchId,
    contractId: 'contract-1',
    winner: GameSide.Player,
    unitDeltas: [
      unitDelta('unit-1', {
        destroyed,
        finalStatus: destroyed
          ? UnitFinalStatus.Destroyed
          : UnitFinalStatus.Damaged,
        armorRemaining: { center_torso: 0 },
        internalsRemaining: { center_torso: destroyed ? 0 : 5 },
      }),
    ],
  });
}

const paid = (campaign: ICampaignWithBattleState) =>
  campaign.finances.transactions.filter(
    ({ type }) => type === TransactionType.BattleLossCompensation,
  );

it.each([
  [8, 0],
  [9, 0.1],
  [10, 0.2],
  [11, 0.3],
  [12, 0.4],
  [13, 0.5],
  [14, 0.75],
  [15, 1],
  [16, 1],
  [17, 1],
])('pays for a lost unit on support step %i the share %f', (step, share) => {
  const input = setup({ step });
  const { campaign, events } = planBattleOutcome(input);
  expect(paid(campaign).map(({ amount }) => amount.amount)).toEqual(
    share ? [PRICE * share] : [],
  );
  expect(campaign.finances.balance.amount).toBe(
    input.campaign.finances.balance.amount + PRICE * share,
  );
  expect(
    events.filter(({ type }) => type === 'battle_loss_compensation'),
  ).toHaveLength(share ? 1 : 0);
});

it('takes the campaign price settings and counts as income', () => {
  const input = setup();
  const { campaign } = planBattleOutcome({
    ...input,
    campaign: {
      ...input.campaign,
      options: { ...input.campaign.options, clanPriceMultiplier: 2 },
      unitMaxStates: {
        'unit-1': {
          ...input.campaign.unitMaxStates!['unit-1'],
          newPrice: { cBills: PRICE, techBase: 'CLAN' },
        },
      },
    },
  });
  const [entry] = paid(campaign);
  expect(entry.id).toBe('tx-battle-loss-match-1-unit-1');
  expect(entry.amount.amount).toBe(PRICE * 2 * 0.4);
  expect(summarizeFinancePeriod(campaign.finances, {}).income.amount).toBe(
    PRICE * 0.8,
  );
});

it('pays once, however the battle is applied again', () => {
  const input = setup();
  const first = planBattleOutcome(input).campaign;
  const again = planBattleOutcome({ ...input, campaign: first }).campaign;
  expect(paid(again)).toHaveLength(1);
  // A later battle that reports the same wreck does not pay for it again.
  const later = planBattleOutcome({
    ...input,
    campaign: first,
    outcome: lossOutcome('match-2'),
  }).campaign;
  expect(paid(later)).toHaveLength(1);
  // The ledger alone stops a second payment of a match and unit.
  const forgotten = planBattleOutcome({
    ...input,
    campaign: { ...input.campaign, finances: first.finances },
  }).campaign;
  expect(paid(forgotten)).toHaveLength(1);
});

it('pays nothing for a unit that comes back damaged', () => {
  const input = setup({ step: 17 });
  const { campaign, events } = planBattleOutcome({
    ...input,
    outcome: lossOutcome('match-1', false),
  });
  expect(paid(campaign)).toHaveLength(0);
  expect(events.map(({ type }) => type)).not.toContain(
    'battle_loss_price_unknown',
  );
});

it('cancels the open repairs of a paid unit, so it cannot be rebuilt', () => {
  const input = setup();
  const ticket: IRepairTicket = {
    ticketId: 'old-ct',
    matchId: 'match-0',
    unitId: 'unit-1',
    kind: 'structure',
    location: 'center_torso',
    pointsToRestore: 4,
    expectedHours: 4,
    partsRequired: [],
    source: 'combat',
    status: 'queued',
    createdAt: NOW_ISO,
  };
  const { campaign } = planBattleOutcome({
    ...input,
    campaign: {
      ...input.campaign,
      repairQueue: [ticket, { ...ticket, ticketId: 'other', unitId: 'unit-2' }],
    },
  });
  expect(campaign.repairQueue?.map(({ status }) => status)).toEqual([
    'cancelled',
    'queued',
  ]);
});

it('keeps the final contract payment when the same battle ends it', () => {
  const input = setup({ contractEnds: true });
  const { campaign } = planBattleOutcome(input);
  const added = campaign.finances.transactions.slice(
    input.campaign.finances.transactions.length,
  );
  expect(added.map(({ amount }) => amount.amount)).toEqual([1000, PRICE * 0.4]);
  expect(campaign.finances.balance.amount).toBe(
    input.campaign.finances.balance.amount + 1000 + PRICE * 0.4,
  );
});

it('pays nothing on a contract without terms', () => {
  const { campaign, events } = planBattleOutcome(setup({ terms: false }));
  expect(paid(campaign)).toHaveLength(0);
  expect(events.map(({ type }) => type)).not.toContain(
    'battle_loss_price_unknown',
  );
});

it('pays nothing on a contract written by newer rules', () => {
  const input = setup();
  const { campaign } = planBattleOutcome({
    ...input,
    campaign: {
      ...input.campaign,
      missions: new Map(
        Array.from(input.campaign.missions, ([id, contract]) => [
          id,
          { ...contract, lifecycleRulesVersion: 99 } as unknown as IContract,
        ]),
      ),
    },
  });
  expect(paid(campaign)).toHaveLength(0);
});

it('says so when the price of a lost unit is not known', () => {
  const { campaign, events } = planBattleOutcome(setup({ priced: false }));
  expect(paid(campaign)).toHaveLength(0);
  expect(events).toContainEqual(
    expect.objectContaining({
      type: 'battle_loss_price_unknown',
      severity: 'warning',
    }),
  );
});

it('pays nothing on a co-op guest mirror', () => {
  const { campaign } = planBattleOutcome({ ...setup(), writesVault: false });
  expect(paid(campaign)).toHaveLength(0);
});

it('keeps the price and the payment through a save', () => {
  const planned = planBattleOutcome(setup()).campaign;
  const loaded = deserializeCampaignBody(
    JSON.parse(JSON.stringify(serializeCampaign(planned))),
  );
  expect(loaded.unitMaxStates?.['unit-1'].newPrice?.cBills).toBe(PRICE);
  expect(paid(loaded)[0].amount.amount).toBe(PRICE * 0.4);
});

/** The unit is destroyed with an arm gone and its center torso standing. */
function wreckOutcome(winner: GameSide) {
  return outcomeFixture({
    matchId: 'match-1',
    contractId: 'contract-1',
    winner,
    unitDeltas: [
      unitDelta('unit-1', {
        destroyed: true,
        finalStatus: UnitFinalStatus.Destroyed,
        armorRemaining: { center_torso: 0 },
        internalsRemaining: { center_torso: 5 },
      }),
    ],
  });
}

it.each([
  [GameSide.Player, 0],
  [GameSide.Opponent, 1],
])(
  'pays for a wreck with a center torso only when %s held the field',
  (winner, payments) => {
    const { campaign } = planBattleOutcome({
      ...setup(),
      outcome: wreckOutcome(winner),
    });
    expect(paid(campaign)).toHaveLength(payments);
    const loaded = deserializeCampaignBody(
      JSON.parse(JSON.stringify(serializeCampaign(campaign))),
    );
    const tickets = buildTicketsFromUnitState({
      state: loaded.unitCombatStates['unit-1'],
      maxState: loaded.unitMaxStates!['unit-1'],
      matchId: 'match-1',
      createdAt: NOW_ISO,
    });
    expect(tickets.length > 0).toBe(payments === 0);
  },
);
