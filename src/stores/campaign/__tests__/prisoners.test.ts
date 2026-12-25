/**
 * Prisoners of war, through the real store: capture after a won battle,
 * release and recruit, ransom offers, holding capacity, the matters the player
 * answers, prisoner events and the reload.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IPrisoner } from '@/types/campaign/Prisoner';

import { EVENT_RESPONSES } from '@/lib/campaign/events/prisoner/eventResponses';
import { recruitRosterEntry } from '@/lib/campaign/markets/hiredRecruit';
import {
  deserializeCampaignBody,
  serializeCampaign as serializeBody,
} from '@/lib/campaign/persistence/serializeCampaign';
import { applyPreset } from '@/lib/campaign/presetService';
import {
  prisonerCapacity,
  prisonerWounds,
} from '@/lib/campaign/prisoners/capacity';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { loadStarMap } from '@/lib/starmap/starMap';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { MissionStatus } from '@/types/campaign/enums';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PrisonerEventType } from '@/types/campaign/events/randomEventTypes';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import { AtBMoraleLevel } from '@/types/campaign/scenario/scenarioTypes';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
  type ICombatOutcome,
  type IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import {
  GameEventType,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';

import { usePilotStore } from '../../usePilotStore';
import { acceptContractOffer } from '../campaignCommandActions';
import { campaignDayStores } from '../campaignDayStores';
import {
  answerPrisonerDecision,
  ransomCaptives,
  ransomPrisoner,
  recruitPrisoner,
  releasePrisoner,
} from '../prisonerActions';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '../useCampaignStore';
import {
  deserializeCampaign,
  serializeCampaign,
} from '../useCampaignStore.persistence';

// A month start draws contract offers, which need the map.
beforeAll(loadStarMap);

const CONTRACT = 'contract-1';
const state = () => campaignStore().getState();
const campaign = () => state().campaign!;
const prisoners = () => campaign().prisoners ?? [];
const balance = () => campaign().finances.balance.amount;

/** A new campaign that signed a contract on Saturday 1 January 3025. */
function sign({
  seed = 7,
  days = 400,
  usePrisonerEvents = true,
  allowPilotCapture = true,
} = {}): void {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  state().createCampaign('Gray Dawn', 'mercenary', {
    ...applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
    usePrisonerEvents,
    allowPilotCapture,
    // Nothing but prisoners moves money.
    useRandomEvents: false,
    useAtBScenarios: false,
    payForSalaries: false,
    payForMaintenance: false,
    useRoleBasedSalaries: false,
    useTurnover: false,
  });
  const start = new Date('3025-01-01T00:00:00.000Z');
  const end = new Date(start.getTime() + days * 86_400_000);
  state().switchCampaign({
    ...campaign(),
    rngSeed: seed,
    currentDate: start,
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
            basePayment: new Money(0),
            successPayment: new Money(0),
            partialPayment: new Money(0),
            failurePayment: new Money(0),
          }),
        }),
      ],
      declinedOfferIds: [],
    },
  } as ICampaignWithCommand);
  expect(acceptContractOffer(CONTRACT)).toEqual({ applied: true });
}

function enemy(
  unitId: string,
  unit: Partial<IUnitCombatDelta> = {},
  killed = false,
): IUnitCombatDelta {
  return {
    unitId,
    side: GameSide.Opponent,
    destroyed: true,
    finalStatus: UnitFinalStatus.Destroyed,
    armorRemaining: {},
    internalsRemaining: {},
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 0,
    ammoRemaining: {},
    pilotState: {
      conscious: true,
      wounds: 0,
      killed,
      finalStatus: killed ? PilotFinalStatus.KIA : PilotFinalStatus.Active,
    },
    ...unit,
  };
}

function fight(
  matchId: string,
  unitDeltas: readonly IUnitCombatDelta[],
  winner = GameSide.Player,
  log: ICombatOutcome['report']['log'] = [],
): void {
  const outcome: ICombatOutcome = {
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: CONTRACT,
    scenarioId: null,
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
      log,
    },
    unitDeltas,
  };
  state().enqueueOutcome(outcome);
  state().retryOutcomeApplication(matchId);
}

function held(count: number, over: Partial<IPrisoner> = {}): IPrisoner[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `prisoner-${index}`,
    name: `Captive ${index}`,
    faction: 'Kurita',
    gunnery: 4,
    piloting: 5,
    capturedOn: '3025-01-01',
    matchId: 'match-old',
    contractId: CONTRACT,
    willingToDefect: false,
    ...over,
  }));
}

function hold(list: readonly IPrisoner[]): void {
  state().updateCampaign({ prisoners: list });
}

function advanceUntil(done: () => boolean, days = 370): void {
  for (let day = 0; day < days && !done(); day += 1) state().advanceDay();
  expect(done()).toBe(true);
}

/**
 * Sets the calendar. The days the tests jump to are the ones on which seed 7
 * first does what they ask for, so that they do not play the months before it.
 */
function goTo(day: string): void {
  state().updateCampaign({ currentDate: new Date(`${day}T00:00:00.000Z`) });
}
/** A fortnightly check that brings 130 held prisoners no event. */
const OVERFLOW_DAY = '3025-03-21';

beforeEach(() => {
  jest.useFakeTimers();
  registerBuiltinProcessors(campaignDayStores);
  usePilotStore.setState({ vaultLoaded: true });
  sign();
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

it('takes living enemy pilots prisoner after a won battle, once', () => {
  const units = [
    enemy('wreck'),
    enemy('dead', {}, true),
    enemy('fled', {
      destroyed: false,
      finalStatus: UnitFinalStatus.Crippled,
      exitReason: 'retreated',
    }),
    enemy('whole', {
      destroyed: false,
      finalStatus: UnitFinalStatus.Intact,
    }),
    enemy('left-behind', {
      destroyed: false,
      finalStatus: UnitFinalStatus.Crippled,
    }),
    enemy('ours', { side: GameSide.Player }),
  ];
  // The battle's opening names each unit's skills.
  const created = {
    type: GameEventType.GameCreated,
    payload: { units: [{ id: 'wreck', gunnery: 3, piloting: 4 }] },
  } as unknown as ICombatOutcome['report']['log'][number];
  fight('match-1', units, GameSide.Player, [created]);
  expect(prisoners()[0]).toMatchObject({ gunnery: 3, piloting: 4 });
  expect(prisoners().map(({ id }) => id)).toEqual([
    'prisoner-match-1-wreck',
    'prisoner-match-1-left-behind',
  ]);
  expect(prisoners()[0]).toMatchObject({
    faction: 'Kurita',
    contractId: CONTRACT,
    capturedOn: '3025-01-01',
  });
  const first = prisoners();
  fight('match-1', units);
  expect(prisoners()).toEqual(first);
});

it('picks up only some of the pilots who ejected', () => {
  const ejected = Array.from({ length: 40 }, (_, index) =>
    enemy(`pod-${index}`, {
      destroyed: false,
      finalStatus: UnitFinalStatus.Ejected,
      exitReason: 'ejected',
    }),
  );
  fight('match-1', ejected);
  // Two rolls of 2d6 against 10 find about three in ten.
  expect(prisoners().length).toBeGreaterThan(0);
  expect(prisoners().length).toBeLessThan(30);
});

it('takes nobody after a lost battle or with prisoner events off', () => {
  fight('match-1', [enemy('wreck')], GameSide.Opponent);
  expect(prisoners()).toEqual([]);
  sign({ usePrisonerEvents: false });
  fight('match-2', [enemy('wreck')]);
  expect(prisoners()).toEqual([]);
});

it('releases a prisoner and recruits only a willing one', () => {
  hold([
    ...held(2),
    ...held(1, {
      id: 'willing',
      name: 'Turncoat',
      willingToDefect: true,
      gunnery: 3,
      piloting: 4,
    }),
  ]);
  expect(releasePrisoner('prisoner-0')).toEqual({ applied: true });
  expect(releasePrisoner('prisoner-0').applied).toBe(false);
  expect(recruitPrisoner('prisoner-1').applied).toBe(false);
  expect(recruitPrisoner('willing')).toEqual({ applied: true });
  expect(recruitPrisoner('willing').applied).toBe(false);
  expect(prisoners().map(({ id }) => id)).toEqual(['prisoner-1']);
  expect(useCampaignRosterStore.getState().pilots).toEqual([
    expect.objectContaining({
      pilotId: 'hired-willing',
      pilotName: 'Turncoat',
      statblockData: { name: 'Turncoat', gunnery: 3, piloting: 4 },
      experienceLevel: 'veteran',
    }),
  ]);
});

it('takes a bondsman into service once their weeks are over', () => {
  hold([
    ...held(1, { id: 'waiting', faction: 'Wolf', bondsmanFrom: '3025-01-08' }),
    ...held(1, { id: 'bound', faction: 'Wolf', bondsmanFrom: '3025-01-01' }),
  ]);
  expect(recruitPrisoner('waiting').applied).toBe(false);
  expect(recruitPrisoner('bound')).toEqual({ applied: true });
  expect(prisoners().map(({ id }) => id)).toEqual(['waiting']);
  expect(useCampaignRosterStore.getState().pilots).toEqual([
    expect.objectContaining({
      pilotId: 'hired-bound',
      isBondsman: true,
      originFaction: 'Wolf',
    }),
  ]);
});

it('recruits a wounded prisoner with the wounds they still have', () => {
  hold(held(1, { id: 'hurt', willingToDefect: true, wounds: 2 }));
  // Nine days of rest heal one wound and two days of the next.
  state().updateCampaign({
    currentDate: new Date('3025-01-10T00:00:00.000Z'),
  });
  expect(recruitPrisoner('hurt')).toEqual({ applied: true });
  expect(useCampaignRosterStore.getState().pilots[0]).toMatchObject({
    status: CampaignPilotStatus.Wounded,
    wounds: 1,
    recoveryTime: 5,
    injuries: [expect.objectContaining({ daysToHeal: 5, permanent: false })],
  });
});

/** A doctor of ours with one bed, whose checks succeed on any roll. */
function hireDoctor(medicineSkill = 2): void {
  enlist(CampaignPersonnelRole.DOCTOR, 1);
  useCampaignRosterStore
    .getState()
    .applyPilotPatches(new Map([['hired-Doctor-active-0', { medicineSkill }]]));
  state().updateCampaign({
    options: { ...campaign().options, maxPatientsPerDoctor: 1 },
  });
}
const woundsLeft = () =>
  prisoners().map((one) =>
    prisonerWounds(one, campaign().options, campaign().currentDate),
  );

it('has a doctor treat one prisoner per free bed, bondsmen first', () => {
  hold([
    ...held(1, { id: 'plain', wounds: 2 }),
    ...held(1, {
      id: 'bound',
      faction: 'Wolf',
      wounds: 2,
      bondsmanFrom: '3025-01-01',
    }),
  ]);
  hireDoctor();
  state().advanceDay();
  expect(woundsLeft()).toEqual([2, 1]);
  // The next wound starts its week again from the day worked, 1 January.
  expect(prisoners()[1]).toMatchObject({
    wounds: 1,
    treatedOn: '3025-01-01',
  });
  expect(prisoners()[0].treatedOn).toBeUndefined();
});

it('treats the company own wounded before any prisoner', () => {
  hold(held(1, { id: 'plain', wounds: 1 }));
  hireDoctor();
  enlist(CampaignPersonnelRole.PILOT, 1, CampaignPilotStatus.Wounded);
  useCampaignRosterStore.getState().applyPilotPatches(
    new Map([
      [
        'hired-Pilot-wounded-0',
        {
          wounds: 1,
          recoveryTime: 60,
          injuries: [
            {
              id: 'lost-arm',
              type: 'Broken Arm',
              location: 'Left Arm',
              severity: 1,
              daysToHeal: 60,
              permanent: false,
              acquired: campaign().currentDate,
            },
          ],
        },
      ],
    ]),
  );
  state().updateCampaign({
    options: { ...campaign().options, healingWaitingPeriod: 30 },
  });
  state().advanceDay();
  expect(prisoners()[0].treatedOn).toBeUndefined();
});

it('offers a monthly ransom, pays it once and lets it lapse', () => {
  hold(held(12));
  const offer = () => campaign().prisonerRansomOffer;
  goTo('3025-03-31');
  advanceUntil(() => !!offer(), 2);
  // A tenth of them, at a fifth of a regular MechWarrior's 25,000 each.
  expect(offer()).toMatchObject({ amount: 10_000 });
  expect(offer()!.prisonerIds).toHaveLength(2);
  const offered = offer()!.offeredOn;
  goTo('3025-04-30');
  advanceUntil(() => offer()?.offeredOn !== offered, 2);

  // The first offer's day once more, for an offer to pay.
  goTo('3025-03-31');
  advanceUntil(() => !!offer(), 2);
  const { amount, prisonerIds } = offer()!;
  const before = balance();
  expect(ransomPrisoner()).toEqual({ applied: true });
  expect(ransomPrisoner().applied).toBe(false);
  expect(balance() - before).toBe(amount);
  expect(prisoners()).toHaveLength(12 - prisonerIds.length);
  expect(offer()).toBeUndefined();
});

it('shrinks the offer when one of its prisoners goes', () => {
  hold(held(2));
  state().updateCampaign({
    prisonerRansomOffer: {
      prisonerIds: ['prisoner-0', 'prisoner-1'],
      amount: 10_000,
      offeredOn: '3025-01-01',
    },
  });
  releasePrisoner('prisoner-0');
  expect(campaign().prisonerRansomOffer).toMatchObject({
    prisonerIds: ['prisoner-1'],
    amount: 5_000,
  });
  releasePrisoner('prisoner-1');
  expect(campaign().prisonerRansomOffer).toBeUndefined();
});

it('offers the full ransom when the contract that took them ends', () => {
  sign({ days: 10 });
  hold(held(3));
  advanceUntil(() => !!campaign().prisonerRansomOffer, 20);
  expect(campaign().prisonerRansomOffer).toMatchObject({ amount: 75_000 });
  expect(campaign().prisonerRansomOffer!.prisonerIds).toHaveLength(3);
  expect(prisoners().every((one) => one.contractEnded)).toBe(true);
});

it('loses prisoners, money and morale to events when over capacity', () => {
  hold(held(400));
  const before = balance();
  const unrest = () =>
    (campaign().moraleTransitions ?? []).some(({ reason }) =>
      reason.includes('prisoners'),
    );
  advanceUntil(
    () => prisoners().length < 400 && balance() < before && unrest(),
    300,
  );
});

it('keeps prisoners and the offer through both saves', () => {
  hold(held(2, { willingToDefect: true, bondsmanFrom: '3025-01-08' }));
  const fallen = [
    { id: 'x', name: 'Kai', faction: 'Kurita', how: 'seppuku' as const },
  ];
  state().updateCampaign({ prisonerCustody: { fallen } });
  const offer = {
    prisonerIds: ['prisoner-0'],
    amount: 5_000,
    offeredOn: '3025-01-01',
  };
  state().updateCampaign({ prisonerRansomOffer: offer });
  const saved = serializeCampaign(campaign(), [], [], {});
  const local = deserializeCampaign(JSON.parse(JSON.stringify(saved)));
  const server = deserializeCampaignBody(
    JSON.parse(JSON.stringify(serializeBody(campaign()))),
  );
  for (const loaded of [local, server]) {
    expect(loaded.prisoners).toEqual(prisoners());
    expect(loaded.prisonerRansomOffer).toEqual(offer);
    expect(loaded.prisonerCustody).toEqual({ fallen });
  }
});

/** Twelve pilots of ours, all left on the field. */
function ourLosses(): IUnitCombatDelta[] {
  for (let index = 0; index < 12; index += 1)
    useCampaignRosterStore.getState().addPilot({
      ...recruitRosterEntry(
        {
          id: String(index),
          name: `Pilot ${index}`,
          role: CampaignPersonnelRole.PILOT,
          skills: { gunnery: 4, piloting: 5 },
          experienceLevel: MarketExperienceLevel.REGULAR,
        },
        campaign().currentDate,
      ),
    });
  return pilots().map(({ pilotId }) =>
    enemy(pilotId, { side: GameSide.Player, pilotRef: pilotId }),
  );
}
const pilots = () => useCampaignRosterStore.getState().pilots;
const captives = () => campaign().capturedPeople ?? [];
const missing = () =>
  pilots().filter(({ status }) => status === CampaignPilotStatus.MIA);

it('loses some of our pilots to the enemy in a lost battle, once', () => {
  const losses = ourLosses();
  fight('match-1', losses, GameSide.Opponent);
  const first = captives();
  expect(first.length).toBeGreaterThan(0);
  expect(first.length).toBeLessThan(12);
  expect(first[0]).toMatchObject({
    faction: 'Kurita',
    contractId: CONTRACT,
    capturedOn: '3025-01-01',
  });
  expect(missing().map(({ pilotId }) => pilotId)).toEqual(
    first.map(({ pilotId }) => pilotId),
  );
  fight('match-1', losses, GameSide.Opponent);
  expect(captives()).toEqual(first);
});

it('records what became of those who never come back', () => {
  const taken = () => {
    fight('match-1', ourLosses(), GameSide.Opponent);
    return pilots().filter(
      ({ status }) => status !== CampaignPilotStatus.Active,
    );
  };
  const plain = taken().map(({ pilotId }) => pilotId);
  sign();
  const losses = ourLosses();
  // Clan warriors held by a House perform bondsref on a 1 on a d6.
  useCampaignRosterStore
    .getState()
    .applyPilotPatches(
      new Map(
        pilots().map(({ pilotId }) => [pilotId, { originFaction: 'Wolf' }]),
      ),
    );
  fight('match-1', losses, GameSide.Opponent);
  const lost = pilots().filter(({ departureReason }) => departureReason);
  expect(lost.length).toBeGreaterThan(0);
  expect(lost[0]).toMatchObject({
    status: CampaignPilotStatus.KIA,
    departureReason: 'performed bondsref',
  });
  // The same people are taken as before; the lost are not held for ransom.
  expect(
    [
      ...captives().map(({ pilotId }) => pilotId),
      ...lost.map(({ pilotId }) => pilotId),
    ].sort(),
  ).toEqual([...plain].sort());
  expect(captives()).not.toContainEqual(
    expect.objectContaining({ pilotId: lost[0].pilotId }),
  );
});

it('loses nobody in a won battle, or with the capture switch off', () => {
  fight('match-1', ourLosses());
  expect(captives()).toEqual([]);
  sign({ usePrisonerEvents: false });
  fight('match-2', ourLosses(), GameSide.Opponent);
  expect(captives()).toEqual([]);
  sign({ allowPilotCapture: false });
  fight('match-3', ourLosses(), GameSide.Opponent);
  expect(captives()).toEqual([]);
  expect(missing()).toEqual([]);
});

it('buys captured people back at the enemy price, once', () => {
  fight('match-1', ourLosses(), GameSide.Opponent);
  const lost = captives().length;
  const offer = () => campaign().capturedRansomOffer;
  // The enemy asks nothing of a company that cannot pay.
  const rich = campaign().finances;
  state().updateCampaign({ finances: { ...rich, balance: new Money(1) } });
  // Over the month start on which the same company, rich, gets an offer below.
  goTo('3025-02-28');
  for (let day = 0; day < 2; day += 1) {
    state().advanceDay();
    expect(offer()).toBeUndefined();
  }
  sign();
  fight('match-1', ourLosses(), GameSide.Opponent);
  state().updateCampaign({
    finances: { ...campaign().finances, balance: new Money(5_000_000) },
  });
  goTo('3025-02-28');
  advanceUntil(() => !!offer(), 2);
  // One in ten, at ten times a regular's 25,000.
  expect(offer()).toMatchObject({ amount: 250_000 });
  const [pilotId] = offer()!.pilotIds;
  const before = balance();
  expect(ransomCaptives()).toEqual({ applied: true });
  expect(ransomCaptives().applied).toBe(false);
  expect(balance() - before).toBe(-250_000);
  expect(captives()).toHaveLength(lost - 1);
  expect(pilots().find((one) => one.pilotId === pilotId)?.status).toBe(
    CampaignPilotStatus.Active,
  );
});

function endContract(status: MissionStatus): void {
  const contract = campaign().missions.get(CONTRACT)!;
  state().updateCampaign({
    missions: new Map(campaign().missions).set(CONTRACT, {
      ...contract,
      status,
    }),
  });
}

it('brings captured people home when the contract is won', () => {
  fight('match-1', ourLosses(), GameSide.Opponent);
  endContract(MissionStatus.SUCCESS);
  const before = balance();
  state().advanceDay();
  expect(captives()).toEqual([]);
  expect(missing()).toEqual([]);
  expect(balance()).toBe(before);
});

it('sells captured people back at their plain value after a lost contract', () => {
  fight('match-1', ourLosses(), GameSide.Opponent);
  const lost = captives().length;
  const [{ pilotId }] = captives();
  state().updateCampaign({
    finances: { ...campaign().finances, balance: new Money(30_000) },
  });
  expect(ransomCaptives(pilotId).applied).toBe(false);
  endContract(MissionStatus.FAILED);
  state().advanceDay();
  expect(captives()).toHaveLength(lost);
  const before = balance();
  expect(ransomCaptives(pilotId)).toEqual({ applied: true });
  expect(ransomCaptives(pilotId).applied).toBe(false);
  expect(balance() - before).toBe(-25_000);
  // What is left does not pay for a second one.
  expect(ransomCaptives(captives()[0].pilotId).applied).toBe(false);
  expect(missing()).toHaveLength(lost - 1);
});

it('keeps captured people and the offer through both saves', () => {
  const capturedPeople = [
    {
      pilotId: 'a',
      faction: 'Kurita',
      capturedOn: '3025-01-01',
      contractId: CONTRACT,
    },
  ];
  const capturedRansomOffer = {
    pilotIds: ['a'],
    amount: 250_000,
    offeredOn: '3025-01-01',
  };
  state().updateCampaign({ capturedPeople, capturedRansomOffer });
  const local = deserializeCampaign(
    JSON.parse(JSON.stringify(serializeCampaign(campaign(), [], [], {}))),
  );
  const server = deserializeCampaignBody(
    JSON.parse(JSON.stringify(serializeBody(campaign()))),
  );
  for (const loaded of [local, server])
    expect(loaded).toMatchObject({ capturedPeople, capturedRansomOffer });
});

/** People of ours in one role, fit unless a status says otherwise. */
function enlist(
  role: CampaignPersonnelRole,
  count: number,
  status = CampaignPilotStatus.Active,
): void {
  for (let index = 0; index < count; index += 1)
    useCampaignRosterStore.getState().addPilot({
      ...recruitRosterEntry(
        {
          id: `${role}-${status}-${index}`,
          name: `${role} ${index}`,
          role,
          skills: { gunnery: 4, piloting: 5 },
          experienceLevel: MarketExperienceLevel.REGULAR,
        },
        campaign().currentDate,
      ),
      status,
    });
}
const capacity = () =>
  prisonerCapacity(campaign(), useCampaignRosterStore.getState()).total;
const custody = () => campaign().prisonerCustody;
const decision = () => custody()?.decision;
const overflow = () => {
  const open = decision();
  return open?.kind === 'overflow' ? open : undefined;
};
const regard = () => campaign().factionStandings?.Kurita?.regard ?? 0;
const enemyMorale = () =>
  (campaign().missions.get(CONTRACT) as { moraleLevel?: AtBMoraleLevel })
    .moraleLevel ?? AtBMoraleLevel.STALEMATE;

/** Holds more than can be guarded and advances until the choice is offered. */
function overcrowd(count = 130): void {
  hold(held(count));
  goTo(OVERFLOW_DAY);
  advanceUntil(() => !!overflow(), 1);
}

it('counts fit guards into the capacity and never goes below 100', () => {
  expect(capacity()).toBe(100);
  enlist(CampaignPersonnelRole.SOLDIER, 3);
  enlist(CampaignPersonnelRole.BATTLE_ARMOUR, 2);
  enlist(CampaignPersonnelRole.SOLDIER, 4, CampaignPilotStatus.Wounded);
  enlist(CampaignPersonnelRole.PILOT, 5);
  expect(capacity()).toBe(100 + 3 * 5 + 2 * 20);
  state().updateCampaign({ prisonerCustody: { capacityPercent: 80 } });
  expect(capacity()).toBe(124);
});

it('offers the choice only when more are held than can be guarded', () => {
  enlist(CampaignPersonnelRole.BATTLE_ARMOUR, 3);
  hold(held(130));
  // The check that asks below, when nobody guards them, and the one after it.
  goTo(OVERFLOW_DAY);
  for (let day = 0; day < 15; day += 1) {
    state().advanceDay();
    expect(overflow()).toBeUndefined();
  }
  sign();
  useCampaignRosterStore.getState().reset();
  overcrowd();
  const count = prisoners().length;
  expect(overflow()!.freeIds).toHaveLength(
    Math.max(1, Math.round((count - capacity()) * 1.1)),
  );
  expect(overflow()!.executeIds).toHaveLength(Math.round(count * 0.1));
});

it('frees the drawn prisoners once, and they may give away intelligence', () => {
  overcrowd();
  const { openedOn, freeIds } = overflow()!;
  const count = prisoners().length;
  const morale = enemyMorale();
  const result = answerPrisonerDecision(openedOn, 'free');
  expect(result.applied).toBe(true);
  expect(result.note).toContain(`${freeIds.length} prisoners were freed.`);
  expect(prisoners()).toHaveLength(count - freeIds.length);
  expect(prisoners().some(({ id }) => freeIds.includes(id))).toBe(false);
  expect(decision()).toBeUndefined();
  expect(enemyMorale() !== morale).toBe(result.note!.includes('intelligence:'));
  expect(answerPrisonerDecision(openedOn, 'free').applied).toBe(false);
  expect(prisoners()).toHaveLength(count - freeIds.length);
});

it('raises enemy morale on a breach in some campaigns and not in others', () => {
  const seen = new Set<AtBMoraleLevel>();
  for (let seed = 1; seed <= 40; seed += 1) {
    sign({ seed });
    hold(held(130));
    state().updateCampaign({
      prisonerCustody: {
        decision: {
          kind: 'overflow',
          openedOn: '3025-01-01',
          freeIds: held(10).map(({ id }) => id),
          executeIds: [],
        },
      },
    });
    answerPrisonerDecision('3025-01-01', 'free');
    seen.add(enemyMorale());
  }
  expect(seen).toEqual(
    new Set([AtBMoraleLevel.STALEMATE, AtBMoraleLevel.ADVANCING]),
  );
});

it('executes with its backfire, its notice and the lost standing', () => {
  const executeIds = held(13).map(({ id }) => id);
  const seen = new Set<string>();
  for (let seed = 1; seed <= 200 && seen.size < 4; seed += 1) {
    sign({ seed });
    const ask = () =>
      state().updateCampaign({
        rngSeed: seed,
        options: { ...campaign().options, trackFactionStanding: true },
        factionStandings: {},
        prisoners: held(130),
        prisonerCustody: {
          decision: {
            kind: 'overflow',
            openedOn: '3025-01-01',
            freeIds: [],
            executeIds,
          },
        },
      });
    ask();
    const result = answerPrisonerDecision('3025-01-01', 'execute');
    expect(result.applied).toBe(true);
    expect(prisoners()).toHaveLength(117);
    expect(answerPrisonerDecision('3025-01-01', 'execute').applied).toBe(false);
    expect(prisoners()).toHaveLength(117);
    const backfired = result.note!.includes('backfired');
    const noticed = result.note!.includes('Word got out.');
    expect(custody()!.capacityPercent).toBe(backfired ? 74 : 126);
    expect(regard()).toBeCloseTo(noticed ? -1.3 : 0);
    seen.add(`${backfired}-${noticed}`);
    // The same matter asked again rolls the same.
    ask();
    expect(answerPrisonerDecision('3025-01-01', 'execute').note).toBe(
      result.note,
    );
  }
  expect(seen.size).toBe(4);
});

it('leaves everyone held when the player does nothing', () => {
  overcrowd();
  const before = prisoners();
  const { openedOn } = overflow()!;
  expect(answerPrisonerDecision(openedOn, 'wait').applied).toBe(true);
  expect(answerPrisonerDecision(openedOn, 'free').applied).toBe(false);
  expect(prisoners()).toEqual(before);
  expect(decision()).toBeUndefined();
});

it('draws the same choice when the same day is run again', () => {
  overcrowd();
  const first = overflow()!;
  const count = prisoners().length;
  state().updateCampaign({ currentDate: new Date(first.openedOn) });
  state().advanceDay();
  expect(overflow()).toEqual(first);
  expect(prisoners()).toHaveLength(count);

  sign();
  hold(held(130));
  goTo(OVERFLOW_DAY);
  const saved = campaign();
  state().advanceDay();
  const drawn = decision();
  expect(drawn).toBeDefined();
  state().switchCampaign(saved);
  state().advanceDay();
  expect(decision()).toEqual(drawn);
});

it('lets the overflow choice lapse at the next check', () => {
  overcrowd();
  const { openedOn } = overflow()!;
  advanceUntil(() => decision()?.openedOn !== openedOn, 15);
});

it('drops the choice once all can be guarded again', () => {
  overcrowd();
  const { openedOn } = overflow()!;
  hold(held(50));
  expect(answerPrisonerDecision(openedOn, 'execute').applied).toBe(false);
  expect(prisoners()).toHaveLength(50);
  state().advanceDay();
  expect(decision()).toBeUndefined();
});

function askEvent(eventType: PrisonerEventType, count = 10): void {
  hold(held(count));
  state().updateCampaign({
    prisonerCustody: {
      decision: { kind: 'event', openedOn: '3025-01-01', eventType },
    },
  });
}

it('takes the mildest answer for an event nobody answered', () => {
  askEvent(PrisonerEventType.HOLIDAY);
  const before = balance();
  advanceUntil(() => !decision(), 20);
  expect(custody()!.capacityPercent).toBe(95);
  expect(balance()).toBe(before);
  // Two points back each Monday.
  advanceUntil(() => custody()!.capacityPercent === 97, 7);
  advanceUntil(() => custody()!.capacityPercent === 100, 14);
});

it('pays for an answer once, and refuses one the company cannot pay for', () => {
  askEvent(PrisonerEventType.HOLIDAY);
  const rich = campaign().finances;
  state().updateCampaign({ finances: { ...rich, balance: new Money(999) } });
  expect(answerPrisonerDecision('3025-01-01', 'celebrate').applied).toBe(false);
  expect(decision()).toBeDefined();
  state().updateCampaign({ finances: { ...rich, balance: new Money(5_000) } });
  const result = answerPrisonerDecision('3025-01-01', 'celebrate');
  expect(result.note).toContain('1,000 C-bills spent.');
  expect(answerPrisonerDecision('3025-01-01', 'celebrate').applied).toBe(false);
  expect(balance()).toBe(4_000);
  expect(custody()!.capacityPercent).toBe(110);
});

it('lets every listed answer be given', () => {
  state().updateCampaign({
    finances: { ...campaign().finances, balance: new Money(100_000) },
  });
  for (const [eventType, responses] of Array.from(EVENT_RESPONSES))
    for (const { id } of responses) {
      askEvent(eventType);
      expect(answerPrisonerDecision('3025-01-01', id).applied).toBe(true);
      expect(decision()).toBeUndefined();
    }
});

it('leaves the matters to the co-op host', () => {
  askEvent(PrisonerEventType.HOLIDAY);
  state().updateCampaign({
    coopSession: { mode: 'guest' } as ReturnType<
      typeof campaign
    >['coopSession'],
  });
  expect(answerPrisonerDecision('3025-01-01', 'routine').applied).toBe(false);
  expect(decision()).toBeDefined();
});

it('asks about events as they come up over capacity', () => {
  hold(held(400));
  goTo('3025-07-25');
  advanceUntil(() => decision()?.kind === 'event', 1);
});

it('loads an old save without the fields and keeps them through both saves', () => {
  hold(held(2));
  const load = () => {
    const local = deserializeCampaign(
      JSON.parse(JSON.stringify(serializeCampaign(campaign(), [], [], {}))),
    );
    const server = deserializeCampaignBody(
      JSON.parse(JSON.stringify(serializeBody(campaign()))),
    );
    return [local, server];
  };
  for (const loaded of load()) {
    expect(loaded.prisonerCustody).toBeUndefined();
    expect(prisonerCapacity(loaded, { pilots: [], units: [] }).total).toBe(100);
  }
  state().switchCampaign(load()[0]);
  hold(held(20));
  for (let day = 0; day < 60; day += 1) state().advanceDay();
  expect(prisoners()).toHaveLength(20);
  expect(custody()?.decision).toBeUndefined();

  const prisonerCustody = {
    capacityPercent: 74,
    mondayOn: '3025-01-06',
    decision: {
      kind: 'overflow' as const,
      openedOn: '3025-01-06',
      freeIds: ['prisoner-0'],
      executeIds: ['prisoner-1'],
    },
  };
  state().updateCampaign({ prisonerCustody });
  for (const loaded of load())
    expect(loaded.prisonerCustody).toEqual(prisonerCustody);
});

it('punishes once when the day of an event is run again', () => {
  hold(held(400));
  const lost = () => prisoners().length < 400 && balance() < 0;
  let day = campaign().currentDate;
  for (let index = 0; index < 370 && !lost(); index += 1) {
    hold(held(400));
    state().updateCampaign({
      finances: { ...campaign().finances, balance: new Money(0) },
    });
    day = campaign().currentDate;
    state().advanceDay();
  }
  expect(lost()).toBe(true);
  const after = { held: prisoners().length, funds: balance() };
  state().updateCampaign({ currentDate: day });
  state().advanceDay();
  expect({ held: prisoners().length, funds: balance() }).toEqual(after);
});
