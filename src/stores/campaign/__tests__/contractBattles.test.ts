/**
 * Weekly contract battles, through the real store: signing, the day step,
 * fighting, declining, saving and the contract's end.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IContract } from '@/types/campaign/Mission';

import { openBattles } from '@/lib/campaign/contracts/contractBattles';
import { applyPreset } from '@/lib/campaign/presetService';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import {
  AtBMoraleLevel,
  CombatRole,
} from '@/types/campaign/scenario/scenarioTypes';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { acceptContractOffer } from '../campaignCommandActions';
import { campaignDayStores } from '../campaignDayStores';
import {
  assignForceRole,
  declineContractBattle,
} from '../contractBattleActions';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '../useCampaignStore';

const CONTRACT = 'contract-1';
const state = () => campaignStore().getState();
const contract = () => state().campaign!.missions.get(CONTRACT) as IContract;
const balance = () => state().campaign!.finances.balance.amount;

/** A new campaign that signed a 60-day contract on Saturday 1 January 3025. */
function sign({ weekly = true, seed = 7 } = {}): void {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  state().createCampaign('Gray Dawn', 'mercenary', {
    ...applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
    ...(weekly ? {} : { useAtBScenarios: false }),
    // Nothing but the contract moves money, and only the weekly roll offers
    // battles.
    useContractEvents: false,
    payForSalaries: false,
    payForMaintenance: false,
    useRoleBasedSalaries: false,
    useTurnover: false,
  });
  const campaign = state().campaign!;
  const root = campaign.forces.get(campaign.rootForceId)!;
  const start = new Date('3025-01-01T00:00:00.000Z');
  const end = new Date('3025-03-02T00:00:00.000Z');
  // Switching installs the forces in their own store too, as a load does.
  state().switchCampaign({
    ...campaign,
    rngSeed: seed,
    currentDate: start,
    forces: new Map([[root.id, { ...root, unitIds: ['unit-1'] }]]),
    contractMarket: {
      offers: [
        createContract({
          id: CONTRACT,
          name: 'Border Raid',
          employerId: 'Davion',
          targetId: 'Kurita',
          status: MissionStatus.PENDING,
          startDate: start.toISOString(),
          endDate: end.toISOString(),
          paymentTerms: createPaymentTerms({
            basePayment: new Money(1000),
            successPayment: new Money(1000),
            partialPayment: new Money(500),
            failurePayment: new Money(0),
          }),
        }),
      ],
      declinedOfferIds: [],
    },
  } as ICampaignWithCommand);
  expect(acceptContractOffer(CONTRACT)).toEqual({ applied: true });
  assignForceRole(root.id, CombatRole.PATROL);
}

function untilBattle(): void {
  for (let day = 0; day < 28 && !openBattles(contract()).length; day += 1)
    state().advanceDay();
  expect(openBattles(contract())).toHaveLength(1);
}

/** Runs the contract to its end, answering each day's battles first. */
function untilEnd(answer: () => void = () => undefined): void {
  for (
    let day = 0;
    day < 70 && contract().status === MissionStatus.ACTIVE;
    day++
  ) {
    answer();
    state().advanceDay();
    if (contract().moraleLevel === AtBMoraleLevel.ROUTED)
      throw new Error('This seed routs the enemy; pick another.');
  }
}

function fight(battleId: string, winner: GameSide): void {
  const matchId = `match-${battleId}`;
  const outcome: ICombatOutcome = {
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: CONTRACT,
    scenarioId: battleId,
    endReason: CombatEndReason.Destruction,
    capturedAt: '2026-01-01T00:00:00.000Z',
    report: {
      version: 1,
      matchId,
      winner,
      reason: 'destruction',
      turnCount: 3,
      units: [],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [],
  };
  state().enqueueOutcome(outcome);
  state().retryOutcomeApplication(matchId);
}

const fightAll = () =>
  openBattles(contract()).forEach(({ id }) => fight(id, GameSide.Player));

beforeEach(() => {
  jest.useFakeTimers();
  registerBuiltinProcessors(campaignDayStores);
  sign();
});
afterEach(() => {
  jest.useRealTimers();
  resetCampaignStore();
});

it('offers a battle on a Monday, once, and keeps it through a reload', () => {
  untilBattle();
  const [battle] = openBattles(contract());
  expect(new Date(battle.offeredOn).getUTCDay()).toBe(1);
  expect(battle).toMatchObject({
    forceId: state().campaign!.rootForceId,
    role: CombatRole.PATROL,
  });
  expect(battle.strengthPercent).toBeGreaterThanOrEqual(70);
  expect(battle.strengthPercent).toBeLessThanOrEqual(135);

  state().saveCampaign();
  resetCampaignStore();
  expect(openBattles(contract())).toEqual([battle]);
});

it('counts a fought battle and closes it', () => {
  untilBattle();
  const [battle] = openBattles(contract());
  fight(battle.id, GameSide.Player);
  expect(openBattles(contract())).toEqual([]);
  expect(contract().lifecycle?.results).toMatchObject([{ result: 'victory' }]);
});

it('lets a declined battle count as lost, once', () => {
  untilBattle();
  const [battle] = openBattles(contract());
  expect(declineContractBattle(CONTRACT, battle.id)).toEqual({ applied: true });
  expect(declineContractBattle(CONTRACT, battle.id).applied).toBe(false);
  untilEnd(() =>
    openBattles(contract()).forEach(({ id }) =>
      declineContractBattle(CONTRACT, id),
    ),
  );
  expect(contract().status).toBe(MissionStatus.FAILED);
});

it('refuses a battle that is not fought within its week', () => {
  untilBattle();
  const [battle] = openBattles(contract());
  for (let day = 0; day < 6; day += 1) state().advanceDay();
  expect(openBattles(contract()).map(({ id }) => id)).toContain(battle.id);
  state().advanceDay();
  expect(
    contract().battles?.find(({ id }) => id === battle.id)?.refusedOn,
  ).toBeDefined();
  untilEnd();
  expect(contract().status).toBe(MissionStatus.FAILED);
});

it('pays the whole contract when its battles are won', () => {
  const before = balance();
  untilBattle();
  untilEnd(fightAll);
  expect(contract().status).toBe(MissionStatus.SUCCESS);
  expect(balance() - before).toBe(contractPay('success'));
});

it('pays less when no battle ever came, and as before without weekly battles', () => {
  const inReserve = balance();
  assignForceRole(state().campaign!.rootForceId, CombatRole.RESERVE);
  untilEnd();
  expect(contract().battles).toEqual([]);
  expect(contract().status).toBe(MissionStatus.PARTIAL);
  expect(balance() - inReserve).toBe(contractPay('partial'));

  sign({ weekly: false });
  const before = balance();
  untilEnd();
  expect(contract().battles).toBeUndefined();
  expect(contract().status).toBe(MissionStatus.SUCCESS);
  expect(balance() - before).toBe(contractPay('success'));
});

const contractPay = (end: 'success' | 'partial'): number =>
  end === 'success' ? 2000 : 1500;
