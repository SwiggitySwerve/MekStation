/**
 * Exhaustive bounded model check of contract final payouts.
 *
 * Explores every schedule of battle outcomes (including re-delivery of an
 * applied match and later battles on a settled contract), day runs (including
 * re-runs), the clock passing the contract end date, and a newer reader
 * picking up an inert legacy contract. It drives the production owners:
 * `planBattleOutcome` (the pure core of every apply path) and
 * `contractProcessor` (expiry plus the legacy fulfillment queue). An
 * independent oracle keeps its own contract statuses and payouts from the
 * payment table below.
 *
 * Characterized contract: payout identity is the contract id, recorded in
 * `processedFulfilledContractIds`; outcome identity is the match id, recorded
 * in `processedBattleIds`. Expiry settles SUCCESS and pays nothing (D5).
 */
import type { IContract } from '@/types/campaign/Mission';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import {
  assertContractPayoutExactlyOnce,
  assertLedgerReconciles,
} from '@/lib/campaign/fastForward/invariants/ledger';
import {
  formatModelCheckFailure,
  verifyStateMachine,
} from '@/test-utils/stateMachineModelChecker';
import { createCampaign } from '@/types/campaign/Campaign';
import { LIFECYCLE_RULES_READER_MAX } from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { contractProcessor } from '../contractProcessor';
import {
  planBattleOutcome,
  type ICampaignWithBattleState,
} from '../planBattleOutcome';

const ACTIVE_ID = 'contract-active';
const LEGACY_ID = 'contract-legacy';
const START_DATE = new Date('3025-06-15T00:00:00Z');
const PAST_END_DATE = new Date('3025-06-21T00:00:00Z');
const APPLY_ISO = '3025-06-15T12:00:00.000Z';
/** A lifecycle level above this build's reader, so the contract is inert. */
const NEWER_RULES_VERSION = LIFECYCLE_RULES_READER_MAX + 1;

/** Oracle payout table (base 400 + outcome payment), in C-bills. */
const PAYOUT: Readonly<Record<string, number>> = {
  [MissionStatus.SUCCESS]: 1000,
  [MissionStatus.PARTIAL]: 600,
  [MissionStatus.FAILED]: 450,
};

type BattleResult = 'win' | 'loss' | 'draw' | 'withdraw';
type LegacyVariant = 'none' | 'queued' | 'queued-inert' | 'posted';

const RESULT_STATUS: Readonly<Record<BattleResult, MissionStatus | null>> = {
  win: MissionStatus.SUCCESS,
  loss: MissionStatus.FAILED,
  draw: MissionStatus.PARTIAL,
  withdraw: null,
};

type PayoutAction =
  | {
      readonly kind: 'battle';
      readonly matchId: string;
      readonly result: BattleResult;
    }
  | { readonly kind: 'day' }
  | { readonly kind: 'clock-past-end' }
  | { readonly kind: 'reader-upgrade' };

const RESULTS: readonly BattleResult[] = ['win', 'loss', 'draw', 'withdraw'];
const ACTIONS: readonly PayoutAction[] = [
  ...['match-1', 'match-2'].flatMap((matchId) =>
    RESULTS.map((result) => ({ kind: 'battle' as const, matchId, result })),
  ),
  { kind: 'day' },
  { kind: 'clock-past-end' },
  { kind: 'reader-upgrade' },
];

interface IOracle {
  readonly activeStatus: MissionStatus;
  readonly appliedMatches: readonly string[];
  readonly clockPastEnd: boolean;
  readonly legacyReadable: boolean;
  readonly legacyQueued: boolean;
  /** C-bills paid per contract id; a key exists only once paid. */
  readonly paid: Readonly<Record<string, number>>;
}

interface IPayoutModelState {
  readonly campaign: ICampaignWithBattleState;
  readonly oracle: IOracle;
  /** Observation of this edge only. Past emissions cannot change later steps. */
  readonly dayClosures?: readonly unknown[];
}

function contract(
  id: string,
  status: MissionStatus,
  endDate: string,
  lifecycleRulesVersion?: number,
): IContract {
  return {
    ...createContract({
      id,
      name: id,
      employerId: 'davion',
      targetId: 'liao',
      status,
      endDate,
      paymentTerms: createPaymentTerms({
        basePayment: new Money(400),
        successPayment: new Money(600),
        partialPayment: new Money(200),
        failurePayment: new Money(50),
      }),
    }),
    createdAt: '3025-06-01T00:00:00Z',
    updatedAt: '3025-06-01T00:00:00Z',
    ...(lifecycleRulesVersion === undefined ? {} : { lifecycleRulesVersion }),
  };
}

function initialState(
  legacy: LegacyVariant,
  repeated = false,
): IPayoutModelState {
  const active = contract(ACTIVE_ID, MissionStatus.ACTIVE, '3025-06-20');
  const missions = new Map<string, IContract>([[ACTIVE_ID, active]]);
  // Exercise the legacy processor input from before payouts posted at
  // apply (#1028). These are in-memory queues, outside save serialization.
  if (legacy !== 'none') {
    missions.set(
      LEGACY_ID,
      contract(
        LEGACY_ID,
        MissionStatus.SUCCESS,
        '3025-06-10',
        legacy === 'queued-inert' ? NEWER_RULES_VERSION : undefined,
      ),
    );
  }
  const base = createCampaign('Payout model', 'mercenary', {
    startingFunds: 0,
  });
  const posted = legacy === 'posted';
  const priorPayout = new Money(PAYOUT[MissionStatus.SUCCESS]);
  return {
    campaign: {
      ...base,
      id: 'campaign-payout',
      currentDate: START_DATE,
      missions,
      finances: posted
        ? {
            transactions: [
              {
                id: `tx-contract-close-${LEGACY_ID}-3025-06-10T00:00:00.000Z`,
                type: TransactionType.Income,
                amount: priorPayout,
                date: new Date('3025-06-10T00:00:00Z'),
                description: 'Final payment posted before this save',
              },
            ],
            balance: priorPayout,
          }
        : base.finances,
      // Stress duplicate delivery at the processor's input. Current battle
      // resolution pays immediately and does not create this legacy queue.
      pendingFulfilledContractIds:
        legacy === 'none'
          ? []
          : repeated
            ? [LEGACY_ID, LEGACY_ID]
            : [LEGACY_ID],
      processedFulfilledContractIds: posted ? [LEGACY_ID] : [],
      processedBattleIds: [],
    },
    oracle: {
      activeStatus: MissionStatus.ACTIVE,
      appliedMatches: [],
      clockPastEnd: false,
      legacyReadable: legacy !== 'queued-inert',
      legacyQueued: legacy === 'queued' || legacy === 'queued-inert',
      paid: posted ? { [LEGACY_ID]: PAYOUT[MissionStatus.SUCCESS] } : {},
    },
  };
}

function outcome(matchId: string, result: BattleResult): ICombatOutcome {
  const endReason =
    result === 'draw'
      ? CombatEndReason.TurnLimit
      : result === 'withdraw'
        ? CombatEndReason.Withdrawal
        : CombatEndReason.Destruction;
  const winner = result === 'loss' ? GameSide.Opponent : GameSide.Player;
  return {
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: ACTIVE_ID,
    scenarioId: null,
    endReason,
    report: {
      version: 1,
      matchId,
      winner,
      reason: 'destruction',
      turnCount: 5,
      units: [],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [],
    capturedAt: APPLY_ISO,
  };
}

const coverage = new Set<string>();

function status(campaign: ICampaignWithBattleState, id: string) {
  return campaign.missions.get(id)?.status;
}

function battle(
  s: IPayoutModelState,
  matchId: string,
  result: BattleResult,
): IPayoutModelState {
  const plan = planBattleOutcome({
    campaign: s.campaign,
    outcome: outcome(matchId, result),
    roster: [],
    pilots: [],
    nowIso: APPLY_ISO,
    writesVault: false,
  });
  const o = s.oracle;
  if (o.appliedMatches.includes(matchId)) {
    coverage.add('redelivered-outcome-skipped');
    return { ...s, campaign: plan.campaign };
  }
  const appliedMatches = [...o.appliedMatches, matchId].sort();
  const flipTo = RESULT_STATUS[result];
  if (o.activeStatus !== MissionStatus.ACTIVE) {
    coverage.add('later-battle-on-settled-contract-unpaid');
    return { campaign: plan.campaign, oracle: { ...o, appliedMatches } };
  }
  if (flipTo === null) {
    coverage.add('withdrawal-keeps-contract-active');
    return { campaign: plan.campaign, oracle: { ...o, appliedMatches } };
  }
  coverage.add('battle-settles-and-pays');
  return {
    campaign: plan.campaign,
    oracle: {
      ...o,
      appliedMatches,
      activeStatus: flipTo,
      paid: { ...o.paid, [ACTIVE_ID]: PAYOUT[flipTo] },
    },
  };
}

function day(s: IPayoutModelState): IPayoutModelState {
  const result = contractProcessor.process(s.campaign, s.campaign.currentDate);
  const o = s.oracle;
  const expires = o.clockPastEnd && o.activeStatus === MissionStatus.ACTIVE;
  if (expires) coverage.add('expiry-settles-unpaid');
  const drains = o.legacyQueued && o.legacyReadable;
  if (drains) coverage.add('legacy-queue-paid-once');
  if (drains && (s.campaign.pendingFulfilledContractIds?.length ?? 0) > 1)
    coverage.add('duplicate-in-one-drain');
  if (o.legacyQueued && !o.legacyReadable)
    coverage.add('inert-contract-carried-unpaid');
  if (o.paid[LEGACY_ID] !== undefined && !o.legacyQueued)
    coverage.add('posted-legacy-not-repaid');
  return {
    campaign: result.campaign as ICampaignWithBattleState,
    dayClosures: result.events
      .filter((event) => event.type === 'contract_closed')
      .map((event) => event.data?.contractId),
    oracle: {
      ...o,
      activeStatus: expires ? MissionStatus.SUCCESS : o.activeStatus,
      legacyQueued: o.legacyQueued && !drains,
      paid: drains
        ? { ...o.paid, [LEGACY_ID]: PAYOUT[MissionStatus.SUCCESS] }
        : o.paid,
    },
  };
}

function step(
  s: IPayoutModelState,
  action: PayoutAction,
): IPayoutModelState | null {
  switch (action.kind) {
    case 'battle':
      return battle(s, action.matchId, action.result);
    case 'day':
      return day(s);
    case 'clock-past-end':
      if (s.oracle.clockPastEnd) return null;
      return {
        campaign: { ...s.campaign, currentDate: PAST_END_DATE },
        oracle: { ...s.oracle, clockPastEnd: true },
      };
    case 'reader-upgrade': {
      const legacy = s.campaign.missions.get(LEGACY_ID);
      if (s.oracle.legacyReadable || !legacy) return null;
      if (s.oracle.legacyQueued) coverage.add('paid-after-reader-upgrade');
      const { lifecycleRulesVersion: _newer, ...readable } =
        legacy as IContract;
      const missions = new Map(s.campaign.missions);
      missions.set(LEGACY_ID, readable);
      return {
        campaign: { ...s.campaign, missions },
        oracle: { ...s.oracle, legacyReadable: true },
      };
    }
  }
}

/** Closure postings per contract; ids carry a wall-clock suffix, so key by prefix. */
function closures(campaign: ICampaignWithBattleState, contractId: string) {
  return campaign.finances.transactions.filter((tx) =>
    tx.id.startsWith(`tx-contract-close-${contractId}-`),
  );
}

function stateKey(s: IPayoutModelState): string {
  const c = s.campaign;
  return JSON.stringify([
    status(c, ACTIVE_ID),
    status(c, LEGACY_ID) ?? 'none',
    (c.missions.get(LEGACY_ID) as IContract | undefined)
      ?.lifecycleRulesVersion ?? 'readable',
    c.finances.balance.centsValue,
    [ACTIVE_ID, LEGACY_ID].map((id) =>
      closures(c, id).map((tx) => tx.amount.centsValue),
    ),
    c.finances.transactions.length,
    c.pendingFulfilledContractIds ?? [],
    c.processedFulfilledContractIds ?? [],
    [...(c.processedBattleIds ?? [])].sort(),
    c.currentDate.toISOString(),
    s.oracle,
  ]);
}

function holds(check: () => void): boolean {
  try {
    check();
    return true;
  } catch {
    return false;
  }
}

function formatAction(action: PayoutAction): string {
  return action.kind === 'battle'
    ? `battle(${action.matchId},${action.result})`
    : action.kind;
}

const CONTRACT_IDS = [ACTIVE_ID, LEGACY_ID] as const;

describe('contract payout exhaustive model check', () => {
  it('pays each settled contract exactly once across apply, re-delivery, day re-runs and legacy drain', () => {
    coverage.clear();
    const result = verifyStateMachine<IPayoutModelState, PayoutAction>({
      initialState: initialState('none'),
      extraInitialStates: [
        initialState('queued'),
        initialState('queued-inert'),
        initialState('posted'),
        initialState('queued', true),
        initialState('queued-inert', true),
      ],
      actions: ACTIONS,
      step,
      stateKey,
      maxStates: 20_000,
      maxDepth: 24,
      invariants: [
        {
          name: 'ledger-reconciles',
          check: (s) =>
            holds(() =>
              assertLedgerReconciles(
                Money.ZERO,
                s.campaign.finances.transactions,
                s.campaign.finances.balance,
              ),
            ),
        },
        {
          name: 'balance-equals-oracle-payouts',
          check: (s) =>
            s.campaign.finances.balance.centsValue ===
            Object.values(s.oracle.paid).reduce((sum, v) => sum + v * 100, 0),
          describeFailure: (s) =>
            `balance ${s.campaign.finances.balance.amount} vs oracle ${JSON.stringify(s.oracle.paid)}`,
        },
        {
          name: 'closure-postings-match-oracle-per-contract',
          check: (s) =>
            CONTRACT_IDS.every((id) => {
              const posted = closures(s.campaign, id);
              const expected = s.oracle.paid[id];
              return expected === undefined
                ? posted.length === 0
                : posted.length === 1 &&
                    posted[0].amount.centsValue === expected * 100;
            }),
          describeFailure: (s) =>
            `closure txs [${s.campaign.finances.transactions.map((t) => `${t.id}=${t.amount.amount}`).join(', ')}] vs oracle ${JSON.stringify(s.oracle.paid)}`,
        },
        {
          name: 'paid-exactly-once-and-recorded-processed',
          check: (s) =>
            CONTRACT_IDS.every((id) =>
              s.oracle.paid[id] === undefined
                ? !(s.campaign.processedFulfilledContractIds ?? []).includes(id)
                : holds(() =>
                    assertContractPayoutExactlyOnce(
                      id,
                      s.campaign.finances.transactions,
                      s.campaign.processedFulfilledContractIds ?? [],
                    ),
                  ),
            ),
        },
        {
          name: 'active-contract-status-matches-oracle',
          check: (s) => status(s.campaign, ACTIVE_ID) === s.oracle.activeStatus,
        },
        {
          name: 'each-match-applied-once',
          check: (s) =>
            JSON.stringify(
              [...(s.campaign.processedBattleIds ?? [])].sort(),
            ) === JSON.stringify(s.oracle.appliedMatches),
        },
      ],
      transitionInvariants: [
        {
          name: 'ledger-is-append-only',
          check: (from, _action, to) =>
            from.campaign.finances.transactions.every(
              (tx, i) => to.campaign.finances.transactions[i]?.id === tx.id,
            ),
        },
        {
          name: 'redelivered-outcome-changes-nothing',
          check: (from, action, to) =>
            action.kind !== 'battle' ||
            !from.oracle.appliedMatches.includes(action.matchId) ||
            to.campaign === from.campaign,
        },
        {
          name: 'one-closure-event-per-drained-contract',
          check: (from, action, to) =>
            action.kind !== 'day' ||
            (from.oracle.legacyQueued && from.oracle.legacyReadable
              ? to.dayClosures?.length === 1 && to.dayClosures[0] === LEGACY_ID
              : to.dayClosures?.length === 0),
        },
        {
          name: 'day-drains-readable-and-retains-inert-queue',
          check: (from, action, to) =>
            action.kind !== 'day' ||
            JSON.stringify(to.campaign.pendingFulfilledContractIds) ===
              JSON.stringify(
                from.oracle.legacyReadable
                  ? []
                  : from.campaign.pendingFulfilledContractIds,
              ),
        },
      ],
    });

    if (!result.proved) {
      throw new Error(formatModelCheckFailure(result, formatAction));
    }
    expect(result).toMatchObject({
      statesExplored: 224,
      transitionsExplored: 2176,
      maxDepthReached: 5,
    });
    expect([...coverage].sort()).toEqual([
      'battle-settles-and-pays',
      'duplicate-in-one-drain',
      'expiry-settles-unpaid',
      'inert-contract-carried-unpaid',
      'later-battle-on-settled-contract-unpaid',
      'legacy-queue-paid-once',
      'paid-after-reader-upgrade',
      'posted-legacy-not-repaid',
      'redelivered-outcome-skipped',
      'withdrawal-keeps-contract-active',
    ]);
  });
});
