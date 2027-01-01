/**
 * Contract terms through the real store: an offer from the market generator is
 * bargained over, signed, saved and fought, and every term does what it says.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type {
  IContractTerms,
  IContractTermSteps,
} from '@/types/campaign/contracts/contractTerms';
import type { IContract } from '@/types/campaign/Mission';

import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { generateAtBContracts } from '@/lib/campaign/contractMarket';
import { wayToContract } from '@/lib/campaign/contracts/contractArrival';
import {
  declineBattle,
  refusedBattles,
} from '@/lib/campaign/contracts/contractBattles';
import {
  askForException,
  bargainRefusal,
  contractFieldsFromTerms,
  describeTerm,
  freeRaises,
  haggle,
  moveTerm,
  rollContractTerms,
  stepsToBetter,
} from '@/lib/campaign/contracts/contractTerms';
import { applyContractStanding } from '@/lib/campaign/factionStanding/contractStanding';
import { recruitRosterEntry } from '@/lib/campaign/markets/hiredRecruit';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { applyPreset } from '@/lib/campaign/presetService';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { scenarioGenerationProcessor } from '@/lib/campaign/processors/scenarioGenerationProcessor';
import { salvagePool } from '@/lib/campaign/salvage/storedSalvage';
import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import { buildStarmapTravelPreview } from '@/lib/starmap/starmapTravelPreview';
import { usePilotStore } from '@/stores/usePilotStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  acceptContractOffer,
  addAcquisitionRequest,
  removeAcquisitionRequest,
} from '../campaignCommandActions';
import { campaignDayStores } from '../campaignDayStores';
import {
  agreeContractTerms,
  askOfferException,
  haggleOverOffer,
} from '../contractNegotiationActions';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '../useCampaignStore';
import { serveCampaign } from './fakeCampaignRecord.test-helpers';
import { finishCampaignSave } from './finishCampaignSave.test-helpers';

const CONTRACT = 'contract-1';
const MATCH = 'match-1';
const state = () => campaignStore().getState();
const contract = () => state().campaign!.missions.get(CONTRACT) as IContract;

const OFFERED: IContractTermSteps = {
  pay: 7,
  support: 5,
  transport: 7,
  salvage: 5,
  command: 7,
};
const offer = () =>
  (state().campaign as ICampaignWithCommand).contractMarket!.offers[0];
const balance = () => state().campaign!.finances.balance.amount;

/** A campaign with an administrator and one generated offer on these steps. */
function market(offered: Partial<IContractTermSteps> = {}): IContract {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  serveCampaign();
  state().createCampaign('Gray Dawn', 'mercenary', {
    ...applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
    trackFactionStanding: true,
    payForRepairs: true,
  });
  const campaign = state().campaign!;
  const [generated] = generateAtBContracts(
    campaign,
    1,
    0,
    0,
    () => 0.5,
    () => CONTRACT,
  );
  const steps = { ...OFFERED, ...offered };
  const made: IContract = {
    ...generated,
    ...contractFieldsFromTerms({
      offered: steps,
      agreed: steps,
      fullPay: 1_000_000,
    }),
  };
  state().switchCampaign({
    ...campaign,
    rngSeed: 7,
    contractMarket: { offers: [made], declinedOfferIds: [] },
  } as ICampaignWithCommand);
  useCampaignRosterStore.setState({
    campaignId: campaign.id,
    pilots: [
      recruitRosterEntry(
        {
          id: 'admin-1',
          name: 'Ada Quill',
          role: CampaignPersonnelRole.ADMIN_COMMAND,
          skills: {},
          experienceLevel: MarketExperienceLevel.ELITE,
        },
        campaign.currentDate,
      ),
    ],
  });
  return made;
}

function sign(offered?: Partial<IContractTermSteps>): IContract {
  const made = market(offered);
  expect(acceptContractOffer(CONTRACT)).toEqual({ applied: true });
  return made;
}

/** A won battle that crippled five enemy units, applied and salvaged. */
function winAndSalvage(): void {
  const outcome: ICombatOutcome = {
    version: COMBAT_OUTCOME_VERSION,
    matchId: MATCH,
    contractId: CONTRACT,
    scenarioId: 'scenario-1',
    endReason: CombatEndReason.Destruction,
    capturedAt: '2026-01-01T00:00:00.000Z',
    report: {
      version: 1,
      matchId: MATCH,
      winner: GameSide.Player,
      reason: 'destruction',
      turnCount: 3,
      units: [],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [1, 2, 3, 4, 5].map((n) => ({
      unitId: `enemy-${n}`,
      side: GameSide.Opponent,
      destroyed: false,
      finalStatus: UnitFinalStatus.Crippled,
      armorRemaining: {},
      internalsRemaining: {},
      destroyedLocations: ['LL'],
      destroyedComponents: [],
      heatEnd: 0,
      ammoRemaining: {},
      pilotState: {
        conscious: false,
        wounds: 2,
        killed: false,
        finalStatus: PilotFinalStatus.Unconscious,
      },
    })),
  };
  state().enqueueOutcome(outcome);
  state().retryOutcomeApplication(MATCH);
  state().advanceDay();
}

/** What the player and the employer took from the battle. */
function split(): { player: number; total: number } {
  const allocation = state().campaign!.salvageAllocations![MATCH];
  return {
    player: allocation.mercenaryAward.candidates.length,
    total: salvagePool(allocation).candidates.length,
  };
}

beforeAll(loadStarMap);

beforeEach(() => {
  jest.useFakeTimers();
  registerBuiltinProcessors(campaignDayStores);
  usePilotStore.setState({ vaultLoaded: true });
});
afterEach(async () => {
  await finishCampaignSave();
  resetCampaignStore();
});

/** Saves, forgets and loads the campaign, as the server and browser do. */
function reload(): void {
  const stored = JSON.parse(
    JSON.stringify(serializeCampaign(state().campaign!)),
  );
  state().switchCampaign(deserializeCampaignBody(stored));
}

it('pays the player the salvage share the signed offer showed', () => {
  const made = sign({ salvage: 9 });
  expect(made).toMatchObject({
    salvagePercent: 60,
    salvageRights: 'Integrated',
    commandRights: 'House',
  });
  reload();
  expect(contract()).toMatchObject({ terms: made.terms, salvagePercent: 60 });
  winAndSalvage();
  expect(split()).toEqual({ player: 3, total: 5 });
});

it('gives no salvage and shows none when the employer keeps it all', () => {
  expect(sign({ salvage: 1 })).toMatchObject({
    salvagePercent: 0,
    salvageRights: 'None',
  });
  winAndSalvage();
  expect(split()).toEqual({ player: 0, total: 5 });
});

it('pays exchange salvage in cash once and leaves the wrecks', () => {
  sign({ salvage: 3 });
  winAndSalvage();
  expect(split()).toEqual({ player: 0, total: 5 });
  const paid = () =>
    state().campaign!.finances.transactions.filter(
      ({ type }) => type === TransactionType.Salvage,
    );
  expect(paid()).toHaveLength(1);
  const { salvageAllocations } = state().campaign!;
  expect(paid()[0].amount.amount).toBe(
    Math.round(salvageAllocations![MATCH].pool.totalEstimatedValue * 0.25),
  );
  reload();
  state().advanceDay();
  expect(paid()).toHaveLength(1);
});

it('raises pay for ground given on transport, and signs what was agreed', async () => {
  market();
  const agreed = { ...OFFERED, transport: 5, pay: 8 };
  expect(agreeContractTerms(CONTRACT, agreed)).toEqual({ applied: true });
  expect(offer().paymentTerms.basePayment.amount).toBe(1_100_000);
  // The same terms again change nothing more.
  agreeContractTerms(CONTRACT, agreed);
  expect(offer().paymentTerms.basePayment.amount).toBe(1_100_000);
  acceptContractOffer(CONTRACT);
  expect(contract().terms!.agreed).toEqual(agreed);
  expect((await agreeContractTerms(CONTRACT, OFFERED)).applied).toBe(false);
});

it.each([
  ['a raise nothing was given for', { pay: 8 }],
  ['ground given on three terms', { transport: 6, support: 4, salvage: 4 }],
  ['more than four steps given up', { transport: 4, support: 3 }],
  ['a third raise', { transport: 3, pay: 10 }],
])('refuses %s without reputation', async (_what, change) => {
  const made = market();
  const { options } = state().campaign!;
  state().updateCampaign({
    options: { ...options, reputationInBargaining: false },
  });
  expect(
    (await agreeContractTerms(CONTRACT, { ...OFFERED, ...change })).applied,
  ).toBe(false);
  expect(offer().terms).toEqual(made.terms);
});

it('lets reputation pay for raises once the option is on', async () => {
  const spend = async (
    reputationInBargaining: boolean | undefined,
    change: object,
  ) => {
    market();
    const campaign = state().campaign!;
    const { reputationInBargaining: _new, ...options } = campaign.options;
    state().updateCampaign({
      options:
        reputationInBargaining === undefined
          ? options
          : { ...options, reputationInBargaining },
    });
    const answer = await agreeContractTerms(CONTRACT, {
      ...OFFERED,
      ...change,
    });
    return answer.applied;
  };
  // A new company has 1: one raise, on whatever term.
  expect(await spend(true, { pay: 8 })).toBe(true);
  expect(offer().paymentTerms.basePayment.amount).toBe(1_100_000);
  expect(await spend(true, { pay: 8, salvage: 6 })).toBe(false);
  expect(await spend(true, { pay: 9 })).toBe(false);
  expect(await spend(false, { pay: 8 })).toBe(false);
  // A save from before the option.
  expect(await spend(undefined, { pay: 8 })).toBe(false);
});

it.each([
  [-3, 0],
  [0, 0],
  [1, 1],
  [2, 2],
  [7, 2],
])('pays with a reputation of %i for %i raises', (reputation, raises) => {
  expect(freeRaises({ reputationInBargaining: true }, reputation)).toBe(raises);
  expect(freeRaises({}, reputation)).toBe(0);
});

it('adds free raises to those paid with steps, one for each term', () => {
  const terms = { offered: OFFERED, agreed: OFFERED, fullPay: 1_000_000 };
  const refusal = (change: Partial<IContractTermSteps>, free: number) =>
    bargainRefusal(terms, { ...OFFERED, ...change }, free);
  const given = { transport: 5, command: 5 };
  expect(refusal({ ...given, pay: 9, salvage: 7 }, 2)).toBeUndefined();
  expect(refusal({ ...given, pay: 10, salvage: 7 }, 2)).toBe(
    'The employer agrees to 2 raises at most beyond those your reputation pays for.',
  );
  // Both points on one term: the second raise has to be paid.
  expect(refusal({ pay: 9 }, 2)).toBe(
    'Every raise your reputation does not pay for costs 2 steps given up on another term.',
  );
  // Agreed with a better reputation, a raise can still be taken back.
  expect(moveTerm(terms, { ...OFFERED, pay: 9 }, 'pay', -1)).toEqual({
    ...OFFERED,
    pay: 8,
  });
});

it('haggles once, and an older save gives the same answer', async () => {
  market();
  const before = state().campaign!;
  expect(haggleOverOffer(CONTRACT)).toEqual({ applied: true });
  const result = offer().terms!;
  expect(result.haggle).toMatchObject({ negotiator: 'Ada Quill' });
  expect(result.haggle!.moved).toHaveLength(Math.abs(result.haggle!.margin));
  expect(result.agreed).toEqual(result.offered);
  expect((await haggleOverOffer(CONTRACT)).applied).toBe(false);
  state().switchCampaign(before);
  haggleOverOffer(CONTRACT);
  expect(offer().terms).toEqual(result);
});

it('haggles only with an administrator on duty', async () => {
  market();
  useCampaignRosterStore.setState({ pilots: [] });
  expect((await haggleOverOffer(CONTRACT)).applied).toBe(false);
  expect(offer().terms!.haggle).toBeUndefined();
});

it('takes the employer share off parts a repair lacks, never off spares', () => {
  // Only a contract that has started pays: the company is there.
  const { systemId } = market({ support: 5 });
  state().updateCampaign({ currentSystemId: starMap().resolveId(systemId) });
  expect(acceptContractOffer(CONTRACT)).toEqual({ applied: true });
  state().updateCampaign({
    repairQueue: [
      {
        ticketId: 'ticket-1',
        matchId: MATCH,
        unitId: 'unit-1',
        kind: 'component',
        componentName: 'Medium Laser',
        expectedHours: 1,
        partsRequired: [
          { partId: 'medium-laser', quantity: 1, matched: false },
        ],
        source: 'combat',
        status: 'queued',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  });
  const order = (quantity: number) => {
    const funds = balance();
    const result = addAcquisitionRequest({
      partName: 'Medium Laser',
      partId: 'medium-laser',
      quantity,
      availability: AvailabilityRating.D,
      isConsumable: false,
    });
    expect(result.applied).toBe(true);
    return { id: result.requestId!, cost: funds - balance() };
  };
  const shared = order(1);
  const spare = order(1);
  expect(spare.cost).toBeGreaterThan(0);
  expect(shared.cost).toBe(Math.round(spare.cost * 0.3));
  // Cancelling gives back half of what was paid, not of the full price.
  const funds = balance();
  removeAcquisitionRequest(shared.id);
  expect(balance() - funds).toBe(shared.cost / 2);
});

it('signs for the day the company can be there, and keeps that over a reload', () => {
  const made = sign();
  const { startDate, endDate, lifecycle } = contract();
  const { days } = wayToContract(state().campaign!, contract());
  expect(days).toBeGreaterThan(0);
  const start = addCampaignDays(state().campaign!.currentDate, days);
  expect(startDate).toBe(start.toISOString());
  expect(endDate).toBe(
    addCampaignDays(start, lifecycle!.termDays).toISOString(),
  );
  expect(contract().systemId).toBe(made.systemId);
  reload();
  expect(contract()).toMatchObject({ startDate, endDate });
});

it('pays part of the journey to the contract and to nowhere else', () => {
  const made = sign({ transport: 7 });
  const there = starMap().resolveId(made.systemId)!;
  const elsewhere = there === 'tharkad' ? 'sian' : 'tharkad';
  const fee = (systemId: string) =>
    buildStarmapTravelPreview(state().campaign!, systemId, campaignDayStores)
      .travelFees.amount;
  const [shared, full] = [fee(there), fee(elsewhere)];
  state().updateCampaign({ missions: new Map() });
  // Half of an odd number of cents is rounded.
  expect(fee(there)).toBeCloseTo(shared * 2, 1);
  expect(fee(elsewhere)).toBe(full);
});

it('costs regard with the enemy once, and the end still counts', async () => {
  const made = sign();
  const regard = () =>
    state().campaign!.factionStandings[made.targetId]?.regard ?? 0;
  const afterSigning = regard();
  expect(afterSigning).toBeLessThan(0);
  acceptContractOffer(CONTRACT);
  expect(regard()).toBe(afterSigning);
  reload();
  const ended = {
    ...contract(),
    status: MissionStatus.SUCCESS,
  };
  const { factionStandings } = applyContractStanding(
    state().campaign!,
    ended,
    state().campaign!.currentDate,
  );
  expect(factionStandings[made.employerId].regard).toBeGreaterThan(0);
});

it.each([
  ['Integrated', 1, 1],
  ['House', 7, 1 / 3],
  ['Independent', 11, 1],
] as const)(
  'under %s command the right share of battles count when refused',
  (_rights, command, expected) => {
    sign({ command });
    const root = state().campaign!.forces.get(state().campaign!.rootForceId)!;
    let counting = 0;
    let offered = 0;
    for (let week = 0; week < 400; week += 1) {
      const date = new Date(Date.UTC(3025, 0, 3 + 7 * week));
      const { campaign } = scenarioGenerationProcessor.process(
        {
          ...state().campaign!,
          forces: new Map([[root.id, { ...root, unitIds: ['unit-1'] }]]),
          combatTeams: [
            {
              forceId: root.id,
              role: CombatRole.PATROL,
              battleChance: 100,
            },
          ],
          currentDate: date,
          missions: new Map([
            [CONTRACT, { ...contract(), endDate: undefined }],
          ]),
        },
        date,
      );
      const [battle] =
        (campaign.missions.get(CONTRACT) as IContract).battles ?? [];
      if (!battle) continue;
      offered += 1;
      const refused = declineBattle(
        campaign.missions.get(CONTRACT) as IContract,
        battle.id,
        date,
      );
      counting += refusedBattles(refused).length;
    }
    expect(offered).toBeGreaterThan(100);
    expect(Math.abs(counting / offered - expected)).toBeLessThan(0.1);
  },
);

it('names both parts of the support term from step 9', () => {
  expect([8, 9, 14, 15, 17].map((n) => describeTerm('support', n))).toEqual([
    '100%',
    '100% + 10% of Lost Units',
    '100% + 75% of Lost Units',
    '100% + 100% of Lost Units',
    '100% + 100% of Lost Units',
  ]);
  expect(stepsToBetter('support', 8)).toBe(1);
  expect(stepsToBetter('support', 15)).toBeUndefined();
});

it('raises support from the best rolled offer to step 10 and no further', () => {
  // A garrison offer on the highest rolls: support step 8.
  const terms = rollContractTerms(
    AtBContractType.GARRISON_DUTY,
    new Money(1_000_000),
    0,
    () => 0.999,
  );
  expect(terms.offered.support).toBe(8);
  let steps = { ...terms.agreed, transport: 7, salvage: 6 };
  const raise = () => moveTerm(terms, steps, 'support', 1);
  steps = raise() as IContractTermSteps;
  steps = raise() as IContractTermSteps;
  expect(describeTerm('support', steps.support)).toBe(
    '100% + 20% of Lost Units',
  );
  expect(raise()).toBe('The employer agrees to 2 raises at most.');
});

it('moves support over the top steps that are worth the same', () => {
  const steps = { ...OFFERED, support: 17 };
  const terms = { offered: steps, agreed: steps, fullPay: 1_000_000 };
  const lower = moveTerm(terms, steps, 'support', -1) as IContractTermSteps;
  expect(lower.support).toBe(14);
  expect(moveTerm(terms, lower, 'support', 1)).toEqual(steps);
  expect(moveTerm(terms, steps, 'support', 1)).toBe(
    'This term cannot go higher.',
  );
});

it('lets a haggle carry support past step 8', () => {
  market({ pay: 17, support: 8, transport: 8, salvage: 12, command: 11 });
  const negotiator = useCampaignRosterStore.getState().pilots[0];
  // The company rolls double sixes, the employer double ones; only support
  // is left to improve.
  const rolls = [0.999, 0.999, 0, 0];
  const result = haggle(
    offer().terms!,
    'davion',
    negotiator,
    () => rolls.shift() ?? 0,
  );
  expect(result.haggle!.margin).toBeGreaterThan(0);
  expect(result.offered.support).toBe(8 + result.haggle!.margin);
});

describe('non-negotiable terms', () => {
  it('locks each term of an offer one time in four', () => {
    // Eight dice for the four rolled terms, then one draw for each term.
    const draws = [...Array(8).fill(0.5), 0.2, 0.25, 0.9, 0.9, 0.1];
    const terms = rollContractTerms(
      AtBContractType.RECON_RAID,
      new Money(1000),
      0,
      () => draws.shift() as number,
    );
    expect(terms).toMatchObject({ locked: ['pay', 'command'] });
    expect(draws).toEqual([]);
  });

  /** The market's offer, saved and loaded, with these terms locked. */
  function lockedOffer(locked: IContractTerms['locked']) {
    market();
    const campaign = state().campaign as ICampaignWithCommand;
    const [made] = campaign.contractMarket!.offers;
    const terms: IContractTerms = { ...made.terms!, locked };
    const reloaded = deserializeCampaignBody(
      JSON.parse(
        JSON.stringify(
          serializeCampaign({
            ...campaign,
            contractMarket: {
              offers: [{ ...made, terms }],
              declinedOfferIds: [],
            },
          } as ICampaignWithCommand),
        ),
      ),
    ) as ICampaignWithCommand;
    state().switchCampaign({ ...campaign, ...reloaded });
  }

  it('can neither raise nor lower a locked term', () => {
    lockedOffer(['pay']);
    const refused = {
      applied: false,
      reason: 'A non-negotiable term cannot be changed.',
    };
    expect(
      agreeContractTerms(CONTRACT, { ...OFFERED, transport: 4, pay: 8 }),
    ).toEqual(refused);
    expect(agreeContractTerms(CONTRACT, { ...OFFERED, pay: 6 })).toEqual(
      refused,
    );
    expect(moveTerm(offer().terms!, OFFERED, 'pay', -1)).toBe(refused.reason);
  });

  it('does not haggle over a locked term', () => {
    market();
    const [negotiator] = useCampaignRosterStore.getState().pilots;
    // The company rolls two sixes, the employer two ones: a won check.
    const draws = [0.99, 0.99, 0, 0];
    const terms: IContractTerms = {
      ...offer().terms!,
      locked: ['pay', 'support', 'transport', 'salvage'],
    };
    const result = haggle(
      terms,
      'davion',
      negotiator,
      () => draws.shift() ?? 0,
    );
    expect(result.haggle!.moved.length).toBeGreaterThan(0);
    expect(new Set(result.haggle!.moved)).toEqual(new Set(['command']));
    expect(result.offered).toEqual({
      ...OFFERED,
      command: result.offered.command,
    });
  });

  it.each([
    [
      'frees locked terms when the company wins',
      [0.99, 0.99, 0, 0],
      ['pay', 'salvage'],
      [],
    ],
    [
      'locks free terms when the employer wins',
      [0, 0, 0.99, 0.99],
      ['pay'],
      undefined,
    ],
  ] as const)('an exception %s', (_what, rolls, locked, left) => {
    market();
    const [negotiator] = useCampaignRosterStore.getState().pilots;
    const draws: number[] = [...rolls];
    const terms: IContractTerms = { ...offer().terms!, locked };
    const result = askForException(
      terms,
      'davion',
      negotiator,
      () => draws.shift() ?? 0,
    );
    expect(result.offered).toEqual(OFFERED);
    expect(result.haggle!.kind).toBe('exception');
    if (left) expect(result.locked).toEqual(left);
    else expect(result.locked).toHaveLength(1 + result.haggle!.moved.length);
  });

  it('spends the one attempt on an exception, never on an open offer', async () => {
    market();
    expect((await askOfferException(CONTRACT)).applied).toBe(false);
    lockedOffer(['pay', 'support', 'transport', 'salvage', 'command']);
    expect(askOfferException(CONTRACT)).toEqual({ applied: true });
    expect((await haggleOverOffer(CONTRACT)).applied).toBe(false);
  });

  it('has nothing to haggle over when every term is locked', () => {
    lockedOffer(['pay', 'support', 'transport', 'salvage', 'command']);
    expect(haggleOverOffer(CONTRACT)).toEqual({
      applied: false,
      reason: 'Every term of this offer is non-negotiable.',
    });
  });
});
