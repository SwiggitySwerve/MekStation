/**
 * Battle loss compensation through the post-battle planner: the employer of
 * the battle's contract offers part of the price of a unit the battle destroys.
 * Nothing is paid before the player chooses (battleLossCompensation.test.ts).
 */
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import {
  keepBattleLossWreck,
  wreckClaimRefusal,
} from '@/lib/campaign/contracts/battleLossCompensation';
import { newContractRules } from '@/lib/campaign/contracts/contractCompletion';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import { PartQuality } from '@/types/campaign/quality/PartQuality';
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

const offers = (campaign: ICampaignWithBattleState) =>
  campaign.battleLossOffers ?? [];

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
])('offers for a lost unit on support step %i the share %f', (step, share) => {
  const input = setup({ step });
  const { campaign, events } = planBattleOutcome(input);
  expect(offers(campaign).map(({ amount }) => amount)).toEqual(
    share ? [PRICE * share] : [],
  );
  expect(paid(campaign)).toHaveLength(0);
  expect(campaign.finances.balance).toEqual(input.campaign.finances.balance);
  expect(
    events.filter(({ type }) => type === 'battle_loss_offer'),
  ).toHaveLength(share ? 1 : 0);
});

it('takes the campaign price settings', () => {
  const input = setup();
  const { campaign } = planBattleOutcome({
    ...input,
    campaign: {
      ...input.campaign,
      options: { ...input.campaign.options, clanUnitPriceMultiplier: 2 },
      unitMaxStates: {
        'unit-1': {
          ...input.campaign.unitMaxStates!['unit-1'],
          newPrice: { cBills: PRICE, techBase: 'CLAN' },
        },
      },
    },
  });
  expect(offers(campaign)).toEqual([
    expect.objectContaining({
      matchId: 'match-1',
      unitId: 'unit-1',
      amount: PRICE * 2 * 0.4,
    }),
  ]);
});

it('takes the multiplier of today, not the one saved on the offer', () => {
  const input = setup();
  const contract = input.campaign.missions.get('contract-1') as IContract;
  const { campaign } = planBattleOutcome({
    ...input,
    campaign: {
      ...input.campaign,
      options: { ...input.campaign.options, contractBattleLossMultiplier: 0.5 },
      missions: new Map([
        [
          contract.id,
          {
            ...contract,
            terms: { ...contract.terms!, multipliers: { battleLoss: 10 } },
          },
        ],
      ]),
    },
  });
  expect(offers(campaign).map(({ amount }) => amount)).toEqual([PRICE * 0.2]);
});

it('offers once, however the battle is applied again', () => {
  const input = setup();
  const first = planBattleOutcome(input).campaign;
  const again = planBattleOutcome({ ...input, campaign: first }).campaign;
  expect(offers(again)).toHaveLength(1);
  // A later battle that reports the same wreck does not offer for it again.
  const later = planBattleOutcome({
    ...input,
    campaign: first,
    outcome: lossOutcome('match-2'),
  }).campaign;
  expect(offers(later)).toEqual(offers(first));
});

it('offers nothing for a unit that comes back damaged', () => {
  const input = setup({ step: 17 });
  const { campaign, events } = planBattleOutcome({
    ...input,
    outcome: lossOutcome('match-1', false),
  });
  expect(offers(campaign)).toHaveLength(0);
  expect(events.map(({ type }) => type)).not.toContain(
    'battle_loss_price_unknown',
  );
});

it('cancels the open repairs of a wreck the employer offers to pay for', () => {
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
  expect(added.map(({ amount }) => amount.amount)).toEqual([1000]);
  expect(offers(campaign)).toHaveLength(1);
});

it('offers nothing on a contract without terms', () => {
  const { campaign, events } = planBattleOutcome(setup({ terms: false }));
  expect(offers(campaign)).toHaveLength(0);
  expect(events.map(({ type }) => type)).not.toContain(
    'battle_loss_price_unknown',
  );
});

it('offers nothing on a contract written by newer rules', () => {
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
  expect(offers(campaign)).toHaveLength(0);
});

it('says so when the price of a lost unit is not known', () => {
  const { campaign, events } = planBattleOutcome(setup({ priced: false }));
  expect(offers(campaign)).toHaveLength(0);
  expect(events).toContainEqual(
    expect.objectContaining({
      type: 'battle_loss_price_unknown',
      severity: 'warning',
    }),
  );
});

it('offers nothing on a co-op guest mirror', () => {
  const { campaign } = planBattleOutcome({ ...setup(), writesVault: false });
  expect(offers(campaign)).toHaveLength(0);
});

it('keeps the price and the offer through a save', () => {
  const planned = planBattleOutcome(setup()).campaign;
  const loaded = deserializeCampaignBody(
    JSON.parse(JSON.stringify(serializeCampaign(planned))),
  );
  expect(loaded.unitMaxStates?.['unit-1'].newPrice?.cBills).toBe(PRICE);
  expect(offers(loaded)).toEqual(offers(planned));
  expect(offers(loaded)[0].amount).toBe(PRICE * 0.4);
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
  'offers for a wreck with a center torso only when %s held the field',
  (winner, count) => {
    const { campaign } = planBattleOutcome({
      ...setup(),
      outcome: wreckOutcome(winner),
    });
    expect(offers(campaign)).toHaveLength(count);
    const loaded = deserializeCampaignBody(
      JSON.parse(JSON.stringify(serializeCampaign(campaign))),
    );
    const tickets = buildTicketsFromUnitState({
      state: loaded.unitCombatStates['unit-1'],
      maxState: loaded.unitMaxStates!['unit-1'],
      matchId: 'match-1',
      createdAt: NOW_ISO,
    });
    expect(tickets.length > 0).toBe(count === 0);
  },
);

it.each([
  [GameSide.Player, undefined],
  [GameSide.Opponent, 'left on a field the enemy held'],
])(
  'without an offer, sells a wreck only when %s held the field',
  (winner, reason) => {
    const { campaign } = planBattleOutcome({
      ...setup({ terms: false }),
      outcome: wreckOutcome(winner),
    });
    const loaded = deserializeCampaignBody(
      JSON.parse(JSON.stringify(serializeCampaign(campaign))),
    );
    const refusal = wreckClaimRefusal(loaded, 'unit-1');
    if (reason) expect(refusal).toContain(reason);
    else expect(refusal).toBeUndefined();
  },
);

it('leaves a wreck behind after a won battle against an interception', () => {
  const input = setup({ terms: false });
  const contract = input.campaign.missions.get('contract-1') as IContract;
  const battle = {
    id: 'own',
    encounterId: 'encounter-own',
    interceptedFrom: { battleId: 'main', unitIds: ['unit-1'] },
  } as unknown as IContractBattle;
  const { campaign } = planBattleOutcome({
    ...input,
    campaign: {
      ...input.campaign,
      missions: new Map(input.campaign.missions).set(contract.id, {
        ...contract,
        battles: [battle],
      } as IContract),
    },
    outcome: {
      ...wreckOutcome(GameSide.Player),
      scenarioId: 'encounter-own',
    },
  });
  expect(campaign.unitCombatStates['unit-1']).toMatchObject({
    leftOnField: true,
  });
});

it('sells a wreck kept instead of the money, also from a lost field', () => {
  const { campaign } = planBattleOutcome({
    ...setup(),
    outcome: wreckOutcome(GameSide.Opponent),
  });
  expect(wreckClaimRefusal(campaign, 'unit-1')).toContain('Choose first');
  const kept = {
    ...campaign,
    ...keepBattleLossWreck(campaign, offers(campaign)[0]),
  };
  expect(wreckClaimRefusal(kept, 'unit-1')).toBeUndefined();
});

it('pays the selling price of the unit as it went into the battle', () => {
  const input = setup();
  const { campaign, events } = planBattleOutcome({
    ...input,
    campaign: {
      ...input.campaign,
      options: {
        ...input.campaign.options,
        battleLossPaysSaleValue: true,
        usedPriceQualityD: 0.5,
      },
      unitMaintenance: { 'unit-1': { quality: PartQuality.D } },
    } as unknown as ICampaignWithBattleState,
  });
  // Whole before the battle, so no damaged price: half of new, then 40%.
  expect(offers(campaign).map(({ amount }) => amount)).toEqual([
    PRICE * 0.5 * 0.4,
  ]);
  expect(
    events.find(({ type }) => type === 'battle_loss_offer')?.description,
  ).toContain('40% of its selling price');
});
