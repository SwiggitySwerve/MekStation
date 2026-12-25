/**
 * A contract signed on the market runs to its end date through the real store
 * and day pipeline: battles count towards it, it pays each month, and it is
 * settled once. A routed enemy ends it early or, on garrison duty, comes back.
 *
 * Pin: MekHQ e7adc2c, `MHQMorale.java:646-743` (rout and reinforcements).
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { _resetDayPipeline } from '@/lib/campaign/dayPipeline';
import { _resetBuiltinRegistration } from '@/lib/campaign/processors';
import { planBattleOutcome } from '@/lib/campaign/processors/planBattleOutcome';
import { loadStarMap } from '@/lib/starmap/starMap';
import { acceptContractOffer } from '@/stores/campaign/campaignCommandActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { createContract, type IContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import { AtBMoraleLevel } from '@/types/campaign/scenario/scenarioTypes';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

beforeAll(loadStarMap);

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

const at = (day: string) => new Date(`${day}T12:00:00.000Z`);
const FUNDS = 10_000_000;

function offer(over: Partial<IContract> = {}): IContract {
  return {
    ...createContract({
      id: 'c1',
      name: 'Raid for Davion',
      employerId: 'davion',
      targetId: 'liao',
      status: MissionStatus.PENDING,
      startDate: at('3025-01-01').toISOString(),
      endDate: at('3025-04-01').toISOString(),
      paymentTerms: createPaymentTerms({
        basePayment: new Money(900),
        successPayment: new Money(300),
        failurePayment: new Money(50),
      }),
    }),
    ...over,
  };
}

const campaign = () => useCampaignStore().getState().campaign!;
const contract = () => campaign().missions.get('c1') as IContract;
const payments = () =>
  campaign()
    .finances.transactions.filter(
      ({ type }) => type === TransactionType.ContractPayment,
    )
    .map(({ amount }) => amount.amount);

function sign(over: Partial<IContract> = {}, rngSeed = 1): void {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  useCampaignRosterStore.getState().reset();
  const store = useCampaignStore();
  store.getState().createCampaign('Contracts', 'mercenary', {
    payForSalaries: false,
    payForMaintenance: false,
    useTurnover: false,
  });
  store.getState().updateCampaign({
    currentDate: at('3025-01-01'),
    rngSeed,
    finances: { transactions: [], balance: new Money(FUNDS) },
    contractMarket: { offers: [offer(over)], declinedOfferIds: [] },
  } as Partial<ICampaignWithCommand>);
  expect(acceptContractOffer('c1')).toEqual({ applied: true });
}

function change(over: Partial<IContract>): void {
  const updated = { ...contract(), ...over };
  useCampaignStore()
    .getState()
    .getMissionsStore()
    ?.getState()
    .addMission(updated);
  useCampaignStore()
    .getState()
    .updateCampaign({ missions: new Map([['c1', updated]]) });
}

/** Processes days until the campaign stands on `day`, not yet processed. */
function advanceTo(day: string): void {
  while (campaign().currentDate < at(day))
    expect(useCampaignStore().getState().advanceDay()).not.toBeNull();
}

function fight(
  matchId: string,
  winner: GameSide | 'draw',
  endReason = CombatEndReason.Destruction,
): void {
  const outcome: ICombatOutcome = {
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: 'c1',
    scenarioId: null,
    endReason,
    capturedAt: '2026-01-01T00:00:00.000Z',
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
  };
  const plan = planBattleOutcome({
    campaign: campaign(),
    outcome,
    roster: [],
    pilots: [],
    nowIso: '2026-01-01T00:00:00.000Z',
    writesVault: false,
  });
  change(plan.campaign.missions.get('c1') as IContract);
  useCampaignStore().getState().updateCampaign(plan.campaign);
}

it('pays monthly, keeps running after a battle and settles once at its end', () => {
  sign();
  fight('m1', GameSide.Player);
  fight('m1', GameSide.Player);
  expect(contract().status).toBe(MissionStatus.ACTIVE);
  expect(contract().lifecycle?.results).toHaveLength(1);
  expect(payments()).toEqual([]);

  advanceTo('3025-02-01');
  expect(payments()).toEqual([300]);
  change({ moraleLevel: AtBMoraleLevel.STALEMATE });
  advanceTo('3025-04-01');
  expect(contract().status).toBe(MissionStatus.ACTIVE);
  expect(payments()).toEqual([300, 300]);

  advanceTo('3025-04-05');
  expect(contract().status).toBe(MissionStatus.SUCCESS);
  expect(payments()).toEqual([300, 300, 600]);
  expect(campaign().finances.balance.amount).toBe(FUNDS + 1_200);
  expect(
    useCampaignStore()
      .getState()
      .activityLog.filter(({ message }) =>
        /payment.*Raid for Davion|Raid for Davion.*payment/.test(message),
      )
      .map(({ message }) => message.replace(/:.*/, ''))
      .sort(),
  ).toEqual([
    'Contract "Raid for Davion" final payment',
    'Monthly payment 1 for contract Raid for Davion',
    'Monthly payment 2 for contract Raid for Davion',
  ]);
});

it('offers a follow-up that outlasts the refresh of the day the contract ends', () => {
  const offers = () =>
    (campaign() as ICampaignWithCommand).contractMarket?.offers ?? [];
  let led = 0;
  for (let seed = 1; seed <= 8; seed++) {
    sign({}, seed);
    change({ moraleLevel: AtBMoraleLevel.STALEMATE });
    advanceTo('3025-04-01');
    change({ moraleLevel: AtBMoraleLevel.STALEMATE });
    advanceTo('3025-04-02');
    expect(contract().status).toBe(MissionStatus.SUCCESS);
    const [first] = offers();
    if (!first?.followUpOf) continue;
    led += 1;
    expect(offers()).toHaveLength(6);
    expect(first).toMatchObject({ followUpOf: 'c1', employerId: 'davion' });
    expect(
      useCampaignStore()
        .getState()
        .activityLog.filter(
          ({ campaignId, message }) =>
            campaignId === campaign().id &&
            /offers a follow-up contract/.test(message),
        ),
    ).toHaveLength(1);
    expect(acceptContractOffer(first.id)).toEqual({ applied: true });
    expect(campaign().missions.get(first.id)).toMatchObject({
      status: MissionStatus.ACTIVE,
      followUpOf: 'c1',
    });
    expect(offers()).toHaveLength(5);
  }
  expect(led).toBeGreaterThan(0);
  expect(led).toBeLessThan(8);
});

it('fails a contract with more defeats than victories', () => {
  sign();
  fight('m1', GameSide.Opponent);
  fight('m2', GameSide.Opponent);
  fight('m3', GameSide.Player);
  fight('m4', 'draw', CombatEndReason.TurnLimit);
  fight('m5', 'draw', CombatEndReason.Aborted);
  expect(contract().lifecycle?.results.map(({ result }) => result)).toEqual([
    'defeat',
    'defeat',
    'victory',
    'draw',
    'unscored',
  ]);
  advanceTo('3025-04-02');
  expect(contract().status).toBe(MissionStatus.FAILED);
  expect(payments()).toEqual([300, 300, 350]);
});

it('never pays an installment again when its record or its ledger entry is lost', () => {
  sign();
  advanceTo('3025-02-01');
  const { lifecycle } = contract();
  // The ledger kept the payment and the contract forgot it.
  change({
    lifecycle: {
      ...lifecycle!,
      installments: { paidThrough: 0, creditedCents: 0 },
    },
  });
  advanceTo('3025-02-03');
  expect(payments()).toEqual([300]);
  expect(contract().lifecycle?.installments).toEqual({
    paidThrough: 1,
    creditedCents: 30_000,
  });
  // The contract kept it and the ledger lost it.
  useCampaignStore()
    .getState()
    .updateCampaign({
      finances: { ...campaign().finances, transactions: [] },
    });
  advanceTo('3025-04-02');
  expect(payments()).toEqual([300, 600]);
});

/** The first seed whose February check ends at `level`. */
function signUntil(level: AtBMoraleLevel, over: Partial<IContract>): void {
  for (let seed = 1; seed < 60; seed++) {
    sign(over, seed);
    advanceTo('3025-02-01');
    if (contract().moraleLevel === AtBMoraleLevel.ROUTED) continue;
    change({ moraleLevel: AtBMoraleLevel.CRITICAL });
    advanceTo('3025-02-02');
    if (contract().moraleLevel === level) return;
  }
  throw new Error(`no seed reaches ${level}`);
}

it('ends early with the whole payment once the enemy is routed', () => {
  signUntil(AtBMoraleLevel.ROUTED, {
    atbContractType: AtBContractType.OBJECTIVE_RAID,
  });
  expect(contract().status).toBe(MissionStatus.ACTIVE);
  fight('m1', GameSide.Opponent);
  advanceTo('3025-02-03');
  expect(contract().status).toBe(MissionStatus.SUCCESS);
  expect(payments()).toEqual([300, 900]);
});

it('keeps a garrison in place until the routed enemy returns', () => {
  signUntil(AtBMoraleLevel.ROUTED, {
    atbContractType: AtBContractType.GARRISON_DUTY,
    endDate: at('3026-01-01').toISOString(),
  });
  const routedUntil = new Date(contract().lifecycle!.routedUntil!);
  expect(routedUntil >= at('3025-02-28')).toBe(true);
  expect(routedUntil <= at('3025-04-30')).toBe(true);
  while (contract().moraleLevel === AtBMoraleLevel.ROUTED) {
    expect(contract().status).toBe(MissionStatus.ACTIVE);
    expect(campaign().currentDate < at('3025-12-02')).toBe(true);
    expect(useCampaignStore().getState().advanceDay()).not.toBeNull();
  }
  expect(campaign().currentDate > routedUntil).toBe(true);
  expect(contract().lifecycle?.routedUntil).toBeUndefined();
  expect([
    AtBMoraleLevel.STALEMATE,
    AtBMoraleLevel.ADVANCING,
    AtBMoraleLevel.DOMINATING,
    AtBMoraleLevel.OVERWHELMING,
  ]).toContain(contract().moraleLevel);
  expect(contract().targetId).not.toBe('davion');
});

it('leaves a contract from an older save on the old rules', () => {
  sign();
  const { lifecycleRulesVersion: _v, lifecycle: _l, ...old } = contract();
  useCampaignStore().getState().getMissionsStore()?.getState().addMission(old);
  useCampaignStore()
    .getState()
    .updateCampaign({ missions: new Map([['c1', old]]) });
  advanceTo('3025-03-02');
  expect(contract().moraleLevel).toBeUndefined();
  expect(payments()).toEqual([]);
  fight('m1', GameSide.Player);
  expect(contract().status).toBe(MissionStatus.SUCCESS);
});
