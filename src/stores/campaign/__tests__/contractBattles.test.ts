/**
 * Weekly contract battles, through the real store: signing, the day step,
 * fighting, declining, saving and the contract's end.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IContract } from '@/types/campaign/Mission';

import { toast } from '@/components/shared/Toast';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import {
  linkBattleEncounter,
  openBattles,
  refusedBattles,
} from '@/lib/campaign/contracts/contractBattles';
import { recommendedVerdict } from '@/lib/campaign/contracts/contractCompletion';
import { coopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { applyPreset } from '@/lib/campaign/presetService';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { loadStarMap } from '@/lib/starmap/starMap';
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
  type IUnitCombatDelta,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { acceptContractOffer } from '../campaignCommandActions';
import { campaignDayStores } from '../campaignDayStores';
import {
  assignForceContract,
  assignForceRole,
  declineContractBattle,
  orderConvoyInterdiction,
} from '../contractBattleActions';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '../useCampaignStore';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

beforeAll(loadStarMap);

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

/** What became of a unit of the employer that the computer played. */
const ally = (
  unitId: string,
  change: Partial<IUnitCombatDelta>,
): IUnitCombatDelta => ({
  unitId,
  unitRef: 'griffin-grf-1n',
  side: GameSide.Player,
  playedBy: 'computer',
  destroyed: false,
  finalStatus: UnitFinalStatus.Intact,
  armorRemaining: {},
  internalsRemaining: {},
  destroyedLocations: [],
  destroyedComponents: [],
  heatEnd: 0,
  ammoRemaining: {},
  pilotState: {
    conscious: true,
    wounds: 0,
    killed: false,
    finalStatus: PilotFinalStatus.Active,
  },
  ...change,
});
const wreck = { destroyed: true, finalStatus: UnitFinalStatus.Destroyed };

function fight(
  battleId: string,
  winner: GameSide,
  unitDeltas: readonly IUnitCombatDelta[] = [],
  matchId = `match-${battleId}`,
): void {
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
    unitDeltas,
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

it('takes one point for each of the employer’s units destroyed', () => {
  untilBattle();
  const [battle] = openBattles(contract());
  fight(battle.id, GameSide.Player, [
    ally('ally-1', wreck),
    ally('ally-2', wreck),
    ally('ally-3', wreck),
    // An abandoned 'Mech and one the company lost cost nothing.
    ally('ally-4', {
      exitReason: 'ejected',
      finalStatus: UnitFinalStatus.Ejected,
    }),
    ally('unit-1', { ...wreck, playedBy: undefined }),
  ]);
  // Won, but three units lost: 2 - 3.
  expect(recommendedVerdict(contract())).toMatchObject({
    verdict: MissionStatus.FAILED,
    score: -1,
  });
  state().saveCampaign();
  resetCampaignStore();
  expect(recommendedVerdict(contract())).toMatchObject({ score: -1 });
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

it('cannot decline a battle whose result is waiting to be applied', () => {
  untilBattle();
  const [battle] = openBattles(contract());
  state().enqueueOutcome({
    matchId: 'match-waiting',
    contractId: CONTRACT,
    scenarioId: battle.id,
  } as ICombatOutcome);
  expect(declineContractBattle(CONTRACT, battle.id)).toEqual({
    applied: false,
    reason: 'This battle was fought. Its result is waiting to be applied.',
  });
  expect(openBattles(contract())).toEqual([battle]);
});

it('sends an assigned force only against its own contract', () => {
  const rootId = state().campaign!.rootForceId;
  const second = { ...contract(), id: 'contract-2', name: 'Garrison' };
  state().updateCampaign({
    missions: new Map(state().campaign!.missions).set(second.id, second),
  });
  const offered = () =>
    [CONTRACT, second.id].map(
      (id) =>
        (state().campaign!.missions.get(id) as IContract).battles!.length > 0,
    );
  expect(assignForceContract(rootId, second.id)).toEqual({ applied: true });
  assignForceRole(rootId, CombatRole.PATROL);
  for (let day = 0; day < 28; day += 1) state().advanceDay();
  expect(offered()).toEqual([false, true]);

  // When that contract is over the force is free for the others again.
  const over = state().campaign!.missions.get(second.id) as IContract;
  state().updateCampaign({
    missions: new Map(state().campaign!.missions).set(second.id, {
      ...over,
      status: MissionStatus.SUCCESS,
    }),
  });
  for (let day = 0; day < 28; day += 1) state().advanceDay();
  expect(offered()).toEqual([true, true]);
  expect(assignForceContract(rootId, 'nowhere').applied).toBe(false);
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

/** The contract's first battle with an encounter opened for it. */
function opened() {
  untilBattle();
  const [battle] = openBattles(contract());
  state().updateCampaign({
    missions: new Map(state().campaign!.missions).set(
      CONTRACT,
      linkBattleEncounter(contract(), battle.id, 'enc-running'),
    ),
  });
  return () => contract().battles!.find(({ id }) => id === battle.id)!;
}

it('counts a battle that ends after its week has passed', () => {
  const battle = opened();
  for (let day = 0; day < 8; day += 1) state().advanceDay();
  expect(battle().refusedOn).toBeDefined();
  expect(refusedBattles(contract())).toContainEqual(battle());

  fight('enc-running', GameSide.Player, [], 'late');
  expect(battle().matchId).toBe('late');
  expect(refusedBattles(contract())).not.toContainEqual(battle());
  expect(
    contract().lifecycle?.results.filter(({ matchId }) => matchId === 'late'),
  ).toHaveLength(1);
});

it('counts nothing of a battle the player declined, but a hosted one', () => {
  const battle = opened();
  declineContractBattle(CONTRACT, battle().id);
  jest.mocked(toast).mockClear();
  fight('enc-running', GameSide.Player, [], 'late');
  expect(battle().matchId).toBeUndefined();
  expect(refusedBattles(contract())).toContainEqual(battle());
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringContaining('already settled or declined'),
    }),
  );

  // The server counts a hosted mission whatever this page says.
  const hosted = coopMissionMatchId(state().campaign!.id, 'session', CONTRACT);
  fight('enc-running', GameSide.Player, [], hosted);
  expect(battle().matchId).toBe(hosted);
  expect(refusedBattles(contract())).not.toContainEqual(battle());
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

it('stops a month on the last day of a battle nobody was asked about', () => {
  const reports = state().advanceDays(30) as readonly unknown[];
  const [battle] = openBattles(contract());
  // The day itself has not passed, so the battle can still be fought.
  expect(state().campaign!.currentDate.toISOString().slice(0, 10)).toBe(
    battle.dueOn,
  );
  expect(reports.length).toBeLessThan(30);
  expect(contract().battles?.some(({ refusedOn }) => refusedOn)).toBe(false);
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringContaining(formatCampaignDate(battle.dueOn)),
      variant: 'warning',
    }),
  );

  // Asked again and answered "Advance Anyway", the run goes on past it.
  state().advanceDays(2);
  expect(
    contract().battles?.find(({ id }) => id === battle.id)?.refusedOn,
  ).toBeDefined();
});

it('stops before a contract ends with a battle nobody was asked about', () => {
  untilBattle();
  const [{ offeredOn }] = openBattles(contract());
  sign();
  const end = new Date(offeredOn);
  end.setUTCDate(end.getUTCDate() + 3);
  state().updateCampaign({
    missions: new Map(state().campaign!.missions).set(CONTRACT, {
      ...contract(),
      endDate: end.toISOString(),
    } as IContract),
  });
  state().advanceDays(30);
  expect(state().campaign!.currentDate.toISOString()).toBe(end.toISOString());
  expect(openBattles(contract())).toHaveLength(1);
});

it('offers no battle to a company on the road', () => {
  untilBattle();
  const [{ offeredOn }] = openBattles(contract());
  sign();
  const arrival = new Date(offeredOn);
  arrival.setUTCDate(arrival.getUTCDate() + 1);
  state().updateCampaign({ arrivesOn: arrival.toISOString() });
  while (state().campaign!.currentDate < arrival) state().advanceDay();
  expect(contract().battles).toEqual([]);
});

describe('a convoy to interdict', () => {
  const force = () => state().campaign!.rootForceId;

  it('is one battle, free to call off, and the same if ordered again that day', async () => {
    sign();
    expect(await orderConvoyInterdiction(CONTRACT, force())).toEqual({
      applied: true,
    });
    const [battle] = openBattles(contract());
    expect(battle).toMatchObject({
      scenarioType: 'convoy_interdiction',
      enemy: 'Kurita',
      isAttacker: true,
      strengthPercent: 100,
    });
    // One battle at a time, as for every engagement of the player's own.
    expect(await orderConvoyInterdiction(CONTRACT, force())).toMatchObject({
      applied: false,
    });
    const before = recommendedVerdict(contract());
    declineContractBattle(CONTRACT, battle!.id);
    expect(openBattles(contract())).toEqual([]);
    expect(recommendedVerdict(contract())).toEqual(before);
    await orderConvoyInterdiction(CONTRACT, force());
    expect(openBattles(contract())).toEqual([battle]);
    expect(contract().battles).toHaveLength(1);
  });

  it('is not offered on a contract without weekly battles', async () => {
    sign({ weekly: false });
    expect(await orderConvoyInterdiction(CONTRACT, force())).toMatchObject({
      applied: false,
    });
  });
});
