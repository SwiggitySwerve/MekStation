/**
 * Seam tests for audit findings D-5 + D-8 (2026-06-09 audit, remediation W3.4).
 *
 * D-5: a partial failure while applying a battle outcome must NOT leave
 * pilot XP/wound side effects behind — the outcome stays queued for retry,
 * and the retry must apply effects exactly once. The pre-fix code committed
 * roster patches BEFORE the contract/prestige steps, so a throw in either
 * left committed XP plus a queued outcome → retry double-applied.
 *
 * D-8: an applied outcome must increment the pilot's campaignMissions by 1
 * and campaignKills by the after-action report's per-unit kill count so
 * kill/mission auto-awards can ever fire.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IUnitReport } from '@/utils/gameplay/postBattleReport';

import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { applyOutcomePrestige } from '../../prestige/applyOutcomePrestige';
import { contractProcessor } from '../contractProcessor';
import {
  applyPostBattle,
  createPostBattleProcessor,
  type ICampaignWithBattleState,
} from '../postBattleProcessor';
import * as battleHelpers from '../postBattleProcessor.helpers';
import { outcomeFixture } from './planBattleOutcome.scenarios';
import {
  battleCampaign,
  battleDelta,
  battleReportRow,
  closureLoans,
  seedHeldPilot,
} from './postBattleFixtures.test-helpers';

const postBattleProcessor = createPostBattleProcessor(campaignDayStores);

jest.mock('../postBattleProcessor.helpers', () => {
  const actual = jest.requireActual<
    typeof import('../postBattleProcessor.helpers')
  >('../postBattleProcessor.helpers');
  return { ...actual, applyUnitDelta: jest.fn(actual.applyUnitDelta) };
});

// The prestige step runs AFTER pilot patches in the pre-fix ordering, so
// mocking it to throw once reproduces the audit's "partial failure" shape:
// downstream computation explodes after upstream side effects committed.
jest.mock('../../prestige/applyOutcomePrestige', () => {
  const actual = jest.requireActual(
    '../../prestige/applyOutcomePrestige',
  ) as typeof import('../../prestige/applyOutcomePrestige');
  return {
    __esModule: true,
    applyOutcomePrestige: jest.fn(actual.applyOutcomePrestige),
  };
});

const prestigeMock = applyOutcomePrestige as jest.MockedFunction<
  typeof applyOutcomePrestige
>;

// ----------------------------------------------------------------------------
// Fixtures (mirrors postBattleProcessor.test.ts)
// ----------------------------------------------------------------------------

/** Builds an outcome carrying one player delta + report kill rows. */
function createOutcome(
  matchId: string,
  units: readonly IUnitReport[] = [],
): ICombatOutcome {
  return outcomeFixture({
    matchId,
    units,
    unitDeltas: [battleDelta('unit-A', GameSide.Player)],
  });
}

/** Builds a unit report row so kill attribution flows from the report. */
function makeUnitReport(unitId: string, kills: number): IUnitReport {
  return {
    ...battleReportRow(unitId, GameSide.Player, kills, 25, 5),
    designation: `Unit ${unitId}`,
  };
}

/** Resets both Zustand stores to empty state. */
function clearStores(): void {
  useCampaignRosterStore.getState().reset();
  usePilotStore.setState({ pilots: [] });
}

/** Reads the live roster entry for assertions. */
function rosterEntry(pilotId: string): ICampaignRosterEntry {
  const entry = useCampaignRosterStore
    .getState()
    .pilots.find((p) => p.pilotId === pilotId);
  if (!entry) throw new Error(`roster entry ${pilotId} missing`);
  return entry;
}

// ----------------------------------------------------------------------------
// D-5 — retry after partial failure must not double-apply pilot effects
// ----------------------------------------------------------------------------

describe('postBattleProcessor retry idempotency (D-5)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    clearStores();
  });

  it('T3: a failed unit delta keeps the outcome queued with no side effects, and the retry applies once', () => {
    seedHeldPilot('unit-A');
    jest.spyOn(battleHelpers, 'applyUnitDelta').mockImplementationOnce(() => {
      throw new Error('unit data unavailable');
    });
    const outcome = createOutcome('match-partial-unit');
    const campaign = battleCampaign({ pendingBattleOutcomes: [outcome] });
    const result = postBattleProcessor.process(
      campaign,
      new Date('3025-06-15T00:00:00Z'),
    );
    expect(result.events).toContainEqual(
      expect.objectContaining({
        type: 'post_battle_apply_failed',
        severity: 'critical',
        data: {
          matchId: outcome.matchId,
          contractId: outcome.contractId,
          error: 'unit unit-A: unit data unavailable',
        },
      }),
    );
    const failed = result.campaign as ICampaignWithBattleState;
    expect(failed.pendingBattleOutcomes).toEqual([outcome]);
    expect(failed.processedBattleIds ?? []).not.toContain(outcome.matchId);
    expect(failed.unitCombatStates).toEqual(campaign.unitCombatStates);
    expect(failed.finances).toBe(campaign.finances);
    expect(rosterEntry('unit-A').campaignMissions).toBe(0);
    expect(rosterEntry('unit-A').xp).toBe(0);

    const again = postBattleProcessor.process(
      failed,
      new Date('3025-06-16T00:00:00Z'),
    );
    const applied = again.campaign as ICampaignWithBattleState;
    expect(applied.processedBattleIds).toContain(outcome.matchId);
    expect(applied.pendingBattleOutcomes).toEqual([]);
    expect(applied.unitCombatStates?.['unit-A']).toBeDefined();
    expect(rosterEntry('unit-A').campaignMissions).toBe(1);
    const third = postBattleProcessor.process(
      applied,
      new Date('3025-06-17T00:00:00Z'),
    );
    expect(third.events).toEqual([]);
    expect(rosterEntry('unit-A').campaignMissions).toBe(1);
  });

  it('a failed apply leaves no pilot XP behind and the retry applies exactly once', () => {
    // Control: a clean single apply with zero kills.
    seedHeldPilot('unit-A');
    const controlOutcome = createOutcome('match-control');
    postBattleProcessor.process(
      battleCampaign({ pendingBattleOutcomes: [controlOutcome] }),
      new Date('3025-06-15T00:00:00Z'),
    );
    const controlXp = rosterEntry('unit-A').xp;
    expect(controlXp).toBeGreaterThan(0);
    clearStores();

    // Day 1: prestige step throws → outcome must stay queued AND the
    // roster must be untouched (no committed XP from the failed apply).
    seedHeldPilot('unit-A');
    const outcome = createOutcome('match-retry');
    const campaign = battleCampaign({ pendingBattleOutcomes: [outcome] });
    prestigeMock.mockImplementationOnce(() => {
      throw new Error('induced mid-apply failure');
    });

    const day1 = postBattleProcessor.process(
      campaign,
      new Date('3025-06-15T00:00:00Z'),
    );
    const day1Campaign = day1.campaign as ICampaignWithBattleState;

    expect(day1.events.some((e) => e.type === 'post_battle_apply_failed')).toBe(
      true,
    );
    expect(day1Campaign.pendingBattleOutcomes).toEqual([outcome]);
    // The failed apply must be side-effect free.
    expect(rosterEntry('unit-A').xp).toBe(0);

    // Day 2: retry succeeds → effects applied exactly once.
    const day2 = postBattleProcessor.process(
      day1Campaign,
      new Date('3025-06-16T00:00:00Z'),
    );
    const day2Campaign = day2.campaign as ICampaignWithBattleState;

    expect(day2Campaign.processedBattleIds ?? []).toContain('match-retry');
    expect(rosterEntry('unit-A').xp).toBe(controlXp);
  });
});

// ----------------------------------------------------------------------------
// D-8 — kill / mission counters increment from battle outcomes
// ----------------------------------------------------------------------------

describe('campaign kill/mission counters (D-8)', () => {
  afterEach(() => {
    clearStores();
  });

  it('post-battle with 2 kills increments campaignKills by 2 and campaignMissions by 1', () => {
    seedHeldPilot('unit-A');
    const outcome = createOutcome('match-kills', [makeUnitReport('unit-A', 2)]);

    const { summary } = applyPostBattle(
      outcome,
      battleCampaign(),
      campaignDayStores,
    );

    expect(summary.skippedDuplicate).toBe(false);
    const entry = rosterEntry('unit-A');
    expect(entry.campaignKills).toBe(2);
    expect(entry.campaignMissions).toBe(1);
    expect(entry.xp).toBe(3);
    expect(entry.campaignXpEarned).toBe(3);
  });

  it('a unit with no report row still counts the mission with zero kills', () => {
    seedHeldPilot('unit-A');
    const outcome = createOutcome('match-no-kills', []);

    applyPostBattle(outcome, battleCampaign(), campaignDayStores);

    const entry = rosterEntry('unit-A');
    expect(entry.campaignKills).toBe(0);
    expect(entry.campaignMissions).toBe(1);
  });
});

/** A running contract that pays 400 base and 600 on success. */
const closingContract = (id: string, name: string) =>
  createContract({
    id,
    name,
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
    paymentTerms: createPaymentTerms({
      basePayment: new Money(400),
      successPayment: new Money(600),
    }),
  });

describe('contract payout commit point (M4)', () => {
  afterEach(() => {
    clearStores();
  });

  it('posts the final payment and processed closure id when apply flips a contract terminal', () => {
    const contract = closingContract(
      'contract-close-at-apply',
      'Close at Apply',
    );
    const campaign = battleCampaign({
      missions: new Map([[contract.id, contract]]),
    });
    const outcome = {
      ...createOutcome('match-contract-close-at-apply'),
      contractId: contract.id,
    };

    const result = applyPostBattle(outcome, campaign, campaignDayStores);
    const paymentTransactions = result.campaign.finances.transactions.filter(
      (transaction) =>
        transaction.id.startsWith(`tx-contract-close-${contract.id}-`),
    );

    expect(result.campaign.finances.balance.amount).toBe(1000);
    expect(paymentTransactions).toHaveLength(1);
    expect(paymentTransactions[0]).toMatchObject({
      type: TransactionType.Income,
      amount: expect.objectContaining({ amount: 1000 }),
    });
    expect(result.campaign.processedFulfilledContractIds).toContain(
      contract.id,
    );
    expect(result.campaign.pendingFulfilledContractIds ?? []).not.toContain(
      contract.id,
    );
  });

  it('preserves the loan ledger while posting the final payment at apply', () => {
    const loans = closureLoans('loan-apply-closure');
    const contract = closingContract(
      'contract-close-preserve-apply-loans',
      'Preserve Apply Loans',
    );
    const result = applyPostBattle(
      {
        ...createOutcome('match-contract-close-preserve-apply-loans'),
        contractId: contract.id,
      },
      battleCampaign({
        missions: new Map([[contract.id, contract]]),
        finances: { transactions: [], balance: new Money(0), loans },
      }),
      campaignDayStores,
    );
    const paymentTransactions = result.campaign.finances.transactions.filter(
      (transaction) =>
        transaction.type === TransactionType.Income &&
        transaction.id.startsWith(`tx-contract-close-${contract.id}-`),
    );

    expect(result.campaign.finances.balance.amount).toBe(1000);
    expect(paymentTransactions).toHaveLength(1);
    expect(result.campaign.finances.loans).toEqual(loans);
  });

  it('does not post a second final payment when the following day pipeline drains', () => {
    const contract = closingContract('contract-close-once', 'Close Once');
    const applied = applyPostBattle(
      {
        ...createOutcome('match-contract-close-once'),
        contractId: contract.id,
      },
      battleCampaign({ missions: new Map([[contract.id, contract]]) }),
      campaignDayStores,
    );
    const balanceAfterApply = applied.campaign.finances.balance.amount;
    const afterPostBattle = postBattleProcessor.process(
      applied.campaign,
      applied.campaign.currentDate,
    ).campaign;
    const afterContractDrain = contractProcessor.process(
      afterPostBattle,
      applied.campaign.currentDate,
    ).campaign as ICampaignWithBattleState;
    const paymentTransactions = afterContractDrain.finances.transactions.filter(
      (transaction) =>
        transaction.type === TransactionType.Income &&
        transaction.id.startsWith(`tx-contract-close-${contract.id}-`),
    );

    expect(afterContractDrain.finances.balance.amount).toBe(balanceAfterApply);
    expect(paymentTransactions).toHaveLength(1);
    expect(afterContractDrain.processedFulfilledContractIds).toContain(
      contract.id,
    );
  });
});
