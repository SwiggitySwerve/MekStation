/**
 * What the co-op host decides about contracts, forces, rented help and
 * prisoners is answered once it is saved. A refused save, a day being saved or
 * another campaign opened meanwhile leaves none of it behind.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';

import { DayPhase } from '@/lib/campaign/dayPipeline';
import { deserializeCampaignBody } from '@/lib/campaign/persistence/serializeCampaign';
import { loadStarMap } from '@/lib/starmap/starMap';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums';
import { PrisonerEventType } from '@/types/campaign/events/randomEventTypes';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

import {
  assignForceContract,
  assignForceRole,
  declineContractBattle,
  orderConvoyInterdiction,
} from '../contractBattleActions';
import { endContract } from '../endContractAction';
import {
  answerPrisonerDecision,
  ransomCaptives,
  ransomPrisoner,
  recruitPrisoner,
  releasePrisoner,
} from '../prisonerActions';
import { rentForContract, rentRepairBays } from '../rentFacilitiesAction';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { useCampaignStore as campaignStore } from '../useCampaignStore';
import {
  battleRosterEntry,
  buildDayWorld,
  type DayWorldMode,
  resetDayWorld,
} from './campaignDayWorld.test-helpers';
import { held } from './heldPrisoners.test-helpers';
import { jsonResponse } from './stubCampaignStore.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const DAY = '3025-06-10';
const live = (): ICampaignWithCommand => campaignStore().getState().campaign!;
const people = () => useCampaignRosterStore.getState().pilots;
const root = (): string => live().rootForceId;
let captive = '';

const contractOf = (id: string, battles: IContractBattle[]): IContract => ({
  ...createContract({
    id,
    name: id,
    employerId: 'Davion',
    targetId: 'Kurita',
    status: MissionStatus.ACTIVE,
    startDate: '3025-06-01T00:00:00.000Z',
    endDate: '3025-12-01T00:00:00.000Z',
  }),
  // Repair bays are for rent on garrison duty only.
  atbContractType: AtBContractType.GARRISON_DUTY,
  battles,
});

const battle = (forceId: string): IContractBattle => ({
  id: 'battle-1',
  forceId,
  role: CombatRole.FRONTLINE,
  enemy: 'Kurita',
  scenarioType: 'probe',
  conditions: {
    light: 'daylight',
    weather: 'clear',
    wind: 'none',
    gravity: 1,
    temperature: 20,
    atmosphere: 'standard',
  },
  strengthPercent: 100,
  offeredOn: DAY,
  dueOn: '3025-06-17',
});

/** Everything these choices change, as the page or the server has it. */
const factsOf = (
  campaign: ICampaign,
  pilots: readonly Pick<ICampaignRosterEntry, 'pilotId' | 'status'>[],
) =>
  JSON.parse(
    JSON.stringify({
      money: campaign.finances.balance.amount,
      payments: campaign.finances.transactions.length,
      contracts: Array.from(campaign.missions.values(), (mission) => {
        const { status, battles, rentedFacilities } = mission as IContract;
        return { status, battles, rentedFacilities };
      }),
      standings: campaign.factionStandings,
      teams: campaign.combatTeams,
      bays: campaign.rentedBays,
      prisoners: campaign.prisoners?.map(({ id }) => id),
      offer: campaign.prisonerRansomOffer,
      custody: campaign.prisonerCustody,
      captured: campaign.capturedPeople,
      asked: campaign.capturedRansomOffer,
      people: pilots.map(({ pilotId, status }) => ({ pilotId, status })),
    }),
  ) as Record<string, unknown>;
const facts = () => factsOf(live(), people());

/** A saved campaign in which every choice is open. */
async function hostWorld(mode: DayWorldMode = 'coop') {
  const world = await buildDayWorld(mode, {
    matchId: 'match-choices',
    date: new Date(`${DAY}T00:00:00Z`),
    processor: {
      id: 'nothing',
      phase: DayPhase.UNITS,
      displayName: 'Nothing',
      process: (campaign) => ({ campaign, events: [] }),
    },
    rosterEntry: (pilotId) => ({
      ...battleRosterEntry(pilotId),
      status: CampaignPilotStatus.MIA,
    }),
  });
  captive = world.pilotId;
  const force = live().forces.get(root())!;
  world.store.getState().switchCampaign({
    ...live(),
    options: {
      ...live().options,
      useAtBScenarios: true,
      usePrisonerEvents: true,
      useMASHTheatres: true,
      rentedHospitalPrice: 5_000,
      rentedRepairBayPrice: 500,
    },
    finances: { ...live().finances, balance: new Money(1_000_000) },
    forces: new Map([[force.id, { ...force, unitIds: ['unit-1'] }]]),
    missions: new Map([
      ['job', contractOf('job', [battle(force.id)])],
      ['free', contractOf('free', [])],
    ]),
    prisoners: held(4, { willingToDefect: true }),
    prisonerRansomOffer: {
      prisonerIds: ['prisoner-1'],
      amount: 5_000,
      offeredOn: '3025-06-01',
    },
    prisonerCustody: {
      decision: {
        kind: 'event',
        openedOn: DAY,
        eventType: PrisonerEventType.HOLIDAY,
      },
    },
    capturedPeople: [
      {
        pilotId: captive,
        faction: 'Kurita',
        capturedOn: '3025-06-01',
        contractId: 'job',
      },
    ],
    capturedRansomOffer: {
      pilotIds: [captive],
      amount: 250_000,
      offeredOn: '3025-06-01',
    },
  });
  useCampaignPersistenceStore.getState().markDirty();
  await useCampaignPersistenceStore.getState().saveCampaign();
  world.server.holdPuts = mode === 'coop';
  /** What the server has. */
  const stored = () => {
    const { body } = world.server.record!;
    return factsOf(
      deserializeCampaignBody(body),
      body.rosterProjection!
        .pilots as unknown as readonly ICampaignRosterEntry[],
    );
  };
  return { ...world, stored };
}
type World = Awaited<ReturnType<typeof hostWorld>>;

/** Waits until `started` has sent its save, then answers with how it ends. */
async function saving<T>(world: World, started: T | Promise<T>) {
  const answer = Promise.resolve(started);
  while (world.server.heldPuts.length === 0)
    await new Promise((resolve) => setTimeout(resolve, 0));
  return async (mode: 'ok' | 'fail'): Promise<T> => {
    world.server.holdPuts = false;
    world.server.heldPuts[0](mode);
    return answer;
  };
}

const contract = (id: string) => live().missions.get(id) as IContract;
const team = () => live().combatTeams?.find((one) => one.forceId === root());
const money = () => live().finances.balance.amount;

/** Each choice, and what it leaves. */
const CHOICES = [
  {
    choice: 'ending a contract',
    choose: () => endContract('job'),
    now: () => contract('job').status,
    then: MissionStatus.BREACH,
  },
  {
    choice: 'declining a battle',
    choose: () => declineContractBattle('job', 'battle-1'),
    now: () => contract('job').battles?.[0].declined,
    then: true,
  },
  {
    choice: 'ordering an interdiction',
    choose: () => orderConvoyInterdiction('free', root()),
    now: () => contract('free').battles?.length,
    then: 1,
  },
  {
    choice: 'a contract role',
    choose: () => assignForceRole(root(), CombatRole.PATROL),
    now: () => team()?.role,
    then: CombatRole.PATROL,
  },
  {
    choice: 'the contract of a force',
    choose: () => assignForceContract(root(), 'free'),
    now: () => team()?.contractId,
    then: 'free',
  },
  {
    choice: 'renting facilities',
    choose: () => rentForContract('job', { hospitalBeds: 2 }),
    now: () => [money(), contract('job').rentedFacilities],
    then: [990_000, { hospitalBeds: 2 }],
  },
  {
    choice: 'renting a repair bay',
    choose: () => rentRepairBays({ 'unit-1': 'factory' }),
    now: () => [money(), live().rentedBays?.units['unit-1'].kind],
    then: [990_000, 'factory'],
  },
  {
    choice: 'releasing a prisoner',
    choose: () => releasePrisoner('prisoner-0'),
    now: () => live().prisoners?.length,
    then: 3,
  },
  {
    choice: 'taking a ransom',
    choose: () => ransomPrisoner(),
    now: () => [money(), live().prisoners?.length],
    then: [1_005_000, 3],
  },
  {
    choice: 'answering a prisoner matter',
    choose: () => answerPrisonerDecision(DAY, 'celebrate'),
    now: () => [money(), live().prisonerCustody?.decision],
    then: [999_000, undefined],
  },
  {
    choice: 'buying people back',
    choose: () => ransomCaptives(),
    now: () => [money(), live().capturedPeople, people()[0].status],
    then: [750_000, undefined, CampaignPilotStatus.Active],
  },
];

const WAIT = 'Wait for the campaign clock to finish advancing.';

beforeAll(loadStarMap);
beforeEach(resetDayWorld);
afterEach(resetDayWorld);

describe.each(CHOICES)('$choice', ({ choose }) => {
  it('waits for a day that is being saved', async () => {
    const world = await hostWorld();
    const before = facts();
    const end = await saving(world, world.store.getState().advanceDay());
    expect(await choose()).toEqual({ applied: false, reason: WAIT });
    expect(facts()).toEqual(before);
    expect(await end('fail')).toBeNull();
    expect(facts()).toEqual(before);
    expect(await choose()).toMatchObject({ applied: true });
  });

  it.each(['ok', 'fail'] as const)(
    'leaves another campaign and a later visit alone (%s)',
    async (mode) => {
      const world = await hostWorld();
      const first = live();
      const pilots = people();
      const end = await saving(world, choose());
      const { switchCampaign } = world.store.getState();
      switchCampaign({ ...first, id: 'another' });
      switchCampaign(first);
      useCampaignRosterStore.setState({ pilots });
      const shown = facts();
      expect(await end(mode)).toMatchObject({ applied: mode === 'ok' });
      expect(facts()).toEqual(shown);
    },
  );

  it('is not for a guest', async () => {
    const world = await hostWorld();
    const { coopSession } = live();
    world.store.setState({
      campaign: { ...live(), coopSession: { ...coopSession!, mode: 'guest' } },
    });
    const before = live();
    expect(await choose()).toMatchObject({ applied: false });
    expect(live()).toBe(before);
    expect(world.server.heldPuts).toEqual([]);
  });

  it('is not done while the host has to sign in again', async () => {
    const world = await hostWorld();
    const before = facts();
    const answer = global.fetch;
    global.fetch = jest.fn(async (url: unknown, init?: RequestInit) =>
      init?.method === 'PUT'
        ? jsonResponse(401, {
            error: 'refused',
            kind: 'refused',
            code: 'HOST_SESSION_EXPIRED',
            reason: 'expired',
            matchId: 'match-choices',
          })
        : answer(url as string, init),
    ) as unknown as typeof fetch;
    expect(await choose()).toMatchObject({
      applied: false,
      reason: expect.stringContaining('refused'),
    });
    expect(facts()).toEqual(before);
    // Signed in again, the next save does not bring it back.
    global.fetch = answer;
    world.server.holdPuts = false;
    await campaignStore().getState().updateCampaign({ name: 'Renamed' });
    expect(facts()).toEqual(before);
    expect(world.stored()).toEqual(before);
  });
});

/** People come home by a trade, which keeps what a 500 may have stored. */
const TRADE = 'buying people back';

describe.each(CHOICES.filter(({ choice }) => choice !== TRADE))(
  '$choice, when the save fails',
  ({ choose, now, then }) => {
    it('is not done when the save is refused, and is when tried again', async () => {
      const world = await hostWorld();
      const before = facts();
      expect(world.stored()).toEqual(before);
      const refused = await (await saving(world, choose()))('fail');
      expect(refused).toEqual({
        applied: false,
        reason: 'MekStation answered with error 500',
      });
      expect(facts()).toEqual(before);

      expect(await choose()).toMatchObject({ applied: true });
      expect(now()).toEqual(then);
      // All of it is in the save that was answered.
      expect(world.stored()).toEqual(facts());
    });

    it('is lost with the day that was started on it', async () => {
      const world = await hostWorld();
      const before = facts();
      const { currentDate } = live();
      const end = await saving(world, choose());
      const day = world.store.getState().advanceDay();
      expect(await end('fail')).toMatchObject({ applied: false });
      expect(await day).toBeNull();
      expect(facts()).toEqual(before);
      expect(live().currentDate).toEqual(currentDate);
    });

    it('does not come back with a later change', async () => {
      const world = await hostWorld();
      const before = facts();
      await (
        await saving(world, choose())
      )('fail');
      await campaignStore().getState().updateCampaign({ name: 'Renamed' });
      expect(facts()).toEqual(before);
      expect(world.stored()).toEqual(before);
    });
  },
);

it('keeps the money and the people together while a ransom may be stored', async () => {
  const world = await hostWorld();
  const end = await saving(world, ransomCaptives());
  expect(await end('fail')).toEqual({
    applied: false,
    reason: expect.stringContaining('Check the save status'),
  });
  const kept = facts();
  expect([money(), people()[0].status]).toEqual([
    750_000,
    CampaignPilotStatus.Active,
  ]);
  // It is not paid twice, and is stored whole.
  expect(await ransomCaptives()).toMatchObject({ applied: false });
  await useCampaignPersistenceStore.getState().saveCampaign();
  expect(facts()).toEqual(kept);
  expect(world.stored()).toEqual(kept);
});

it('says when a day carries on with a ransom whose save failed', async () => {
  const world = await hostWorld();
  const end = await saving(world, ransomCaptives());
  const day = world.store.getState().advanceDay();
  expect(await end('fail')).toMatchObject({
    applied: false,
    reason: expect.stringContaining('Check the save status'),
  });
  expect(await day).not.toBeNull();
  expect([money(), people()[0].status]).toEqual([
    750_000,
    CampaignPilotStatus.Active,
  ]);
  expect(world.stored()).toEqual(facts());
});

it('says what came of a prisoner matter only once it is saved', async () => {
  const world = await hostWorld();
  const end = await saving(world, answerPrisonerDecision(DAY, 'celebrate'));
  expect(await end('fail')).not.toHaveProperty('note');
  expect(await answerPrisonerDecision(DAY, 'celebrate')).toMatchObject({
    note: expect.stringContaining('1,000 C-bills spent.'),
  });
});

it('buys people back once, although it is asked for twice', async () => {
  const world = await hostWorld();
  const first = ransomCaptives();
  const second = ransomCaptives();
  const end = await saving(world, first);
  expect(await end('ok')).toEqual({ applied: true });
  expect(await second).toMatchObject({ applied: false });
  expect(money()).toBe(750_000);
  expect(world.stored()).toEqual(facts());
});

it('saves an earlier change first, and then buys people back', async () => {
  const world = await hostWorld();
  world.server.holdPuts = false;
  world.store.setState({ campaign: { ...live(), name: 'Renamed' } });
  useCampaignPersistenceStore.getState().markDirty();
  expect(await ransomCaptives()).toEqual({ applied: true });
  expect([live().name, money()]).toEqual(['Renamed', 750_000]);
  expect(world.stored()).toEqual(facts());
});

it('buys nobody back when a day begins while an earlier change is being saved', async () => {
  const world = await hostWorld();
  useCampaignPersistenceStore.getState().markDirty();
  const before = facts();
  const end = await saving(world, ransomCaptives());
  const day = world.store.getState().advanceDay();
  expect(await end('ok')).toEqual({
    applied: false,
    reason: 'The campaign changed while it was saving. Check it and try again.',
  });
  expect(await day).not.toBeNull();
  expect(facts()).toEqual(before);
  expect(world.stored()).toEqual(facts());
});

it('buys nobody back when a day begins right after the press', async () => {
  const world = await hostWorld();
  world.server.holdPuts = false;
  const before = facts();
  const answer = ransomCaptives();
  const day = world.store.getState().advanceDay();
  expect(await answer).toEqual({ applied: false, reason: WAIT });
  expect(await day).not.toBeNull();
  expect(facts()).toEqual(before);
  expect(world.stored()).toEqual(before);
});

it('orders no interdiction in the campaign opened while the map loads', async () => {
  const world = await hostWorld();
  const order = orderConvoyInterdiction('free', root());
  world.store.getState().switchCampaign({ ...live(), id: 'another' });
  const other = live();
  expect(await order).toMatchObject({ applied: false });
  expect(live()).toBe(other);
});

it('recruits nobody in co-op, and sends no pilot record', async () => {
  const world = await hostWorld();
  const before = facts();
  const requests = world.held.length;
  expect(recruitPrisoner('prisoner-0')).toMatchObject({ applied: false });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(facts()).toEqual(before);
  expect(world.held).toHaveLength(requests);
  expect(world.server.heldPuts).toEqual([]);
});

it.each([
  ['recruiting', () => recruitPrisoner('prisoner-0')],
  ['buying people back', () => ransomCaptives()],
])(
  'answers %s at once in Solo, and saves both parts',
  async (_what, choose) => {
    const world = await hostWorld('single');
    const before = facts();
    expect(choose()).toEqual({ applied: true });
    const after = facts();
    expect(after.people).not.toEqual(before.people);
    await useCampaignPersistenceStore.getState().saveCampaign();
    expect(world.stored()).toEqual(after);
  },
);
