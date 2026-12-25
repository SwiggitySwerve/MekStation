/** Fatigue over real campaign days: battles, Mondays, turnover and saving. */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  deserializeRosterEntry,
  serializeRosterEntry,
} from '@/lib/campaign/persistence/rosterEntry';
import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { ForceRole, MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';

import type { ICampaignWithBattleState } from '../../processors/planBattleOutcome';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { designFacts } from '../../maxState/unitMaxStateResolver';
import {
  makeRosterPilot,
  playDay,
  resetCampaignDays,
  rosterPilot,
} from '../../processors/__tests__/campaignDays.test-helpers';
import {
  outcomeFixture,
  unitDelta,
  vaultPilot,
} from '../../processors/__tests__/planBattleOutcome.scenarios';
import { getCombatTeamsForContract } from '../../processors/scenarioGenerationProcessor';
import { weeklyFatigueRecovery } from '../fatigue';
import { createFatigueProcessor } from '../fatigueProcessor';

const MONDAY = '3030-02-01T00:00:00.000Z';
const TUESDAY = '3030-02-02T00:00:00.000Z';

function campaignOn(date: string, options: object = {}): ICampaign {
  return {
    ...createCampaign('Tired', 'mercenary', {
      useRandomEvents: false,
      useTurnover: false,
      ...options,
    }),
    currentDate: new Date(date),
  };
}

/** One battle `p1` fought, waiting for the next day. */
function battle(campaign: ICampaign): ICampaignWithBattleState {
  usePilotStore.setState({ pilots: [vaultPilot('p1')] });
  return {
    ...campaign,
    pendingBattleOutcomes: [
      outcomeFixture({
        unitDeltas: [unitDelta('unit-A', { pilotRef: 'p1' })],
      }),
    ],
  };
}

const person = (overrides: Partial<ICampaignRosterEntry> = {}) =>
  makeRosterPilot('p1', overrides);

const news = (events: readonly { description: string }[]) =>
  events
    .map(({ description }) => description)
    .filter((text) => /tired|fatigued|exhausted/.test(text));

it('adds the rate once for a battle and reports the state reached', () => {
  resetCampaignDays([person({ fatigue: 3 })]);
  const start = battle(
    campaignOn(TUESDAY, { useFatigue: true, fatigueRate: 2 }),
  );
  const first = playDay(start);
  expect(rosterPilot('p1').fatigue).toBe(5);
  expect(news(first.events)).toEqual([
    'Pilot p1 is tired and in need of a break.',
  ]);

  // The same outcome queued again is not applied again.
  const again = playDay({
    ...first.campaign,
    pendingBattleOutcomes: start.pendingBattleOutcomes,
  } as ICampaignWithBattleState);
  expect(rosterPilot('p1').fatigue).toBe(5);
  expect(news(again.events)).toEqual([]);
});

it('leaves fatigue out of a battle while the option is off', () => {
  resetCampaignDays([person()]);
  const { events } = playDay(battle(campaignOn(TUESDAY)));
  expect(rosterPilot('p1').campaignMissions).toBe(1);
  expect(rosterPilot('p1')).not.toHaveProperty('fatigue');
  expect(news(events)).toEqual([]);
});

it('recovers on Monday only, 3 points without a contract, never below 0', () => {
  resetCampaignDays([
    person({ fatigue: 7 }),
    makeRosterPilot('p2', { fatigue: 2 }),
  ]);
  playDay(campaignOn(TUESDAY));
  expect(rosterPilot('p1').fatigue).toBe(7);
  playDay(campaignOn(MONDAY));
  expect(rosterPilot('p1').fatigue).toBe(4);
  expect(rosterPilot('p2').fatigue).toBe(0);
});

it.each([
  [{ useFatigue: true }, 3],
  [{}, undefined],
])('counts fatigue in a turnover check with options %p', (options, counted) => {
  resetCampaignDays([person({ fatigue: 30 })]);
  const { events } = playDay(
    campaignOn(MONDAY, {
      ...options,
      // Someone on leave is not checked for turnover.
      fatigueLeaveThreshold: 0,
      useTurnover: true,
      turnoverFixedTargetNumber: 40,
    }),
  );
  const departure = events.find(({ type }) => type === 'turnover_departure');
  const modifiers = departure?.data?.modifiers as {
    modifierId: string;
    value: number;
  }[];
  expect(modifiers.length).toBeGreaterThan(5);
  expect(
    modifiers.find(({ modifierId }) => modifierId === 'fatigue')?.value,
  ).toBe(counted);
});

it('keeps fatigue through saving and loading', () => {
  const saved = JSON.parse(
    JSON.stringify(serializeRosterEntry(person({ fatigue: 6 }))),
  );
  expect(deserializeRosterEntry(saved).fatigue).toBe(6);
});

it.each([
  [{}, CampaignPilotStatus.OnLeave, ['Pilot p1 has gone on leave.']],
  [{ fatigueLeaveThreshold: 0 }, CampaignPilotStatus.Active, []],
])(
  'sends the exhausted on leave after a battle with options %p',
  (options, status, leaveNews) => {
    resetCampaignDays([person({ fatigue: 12 })]);
    const { events } = playDay(
      battle(campaignOn(TUESDAY, { useFatigue: true, ...options })),
    );
    expect(rosterPilot('p1').status).toBe(status);
    expect(
      events.map((e) => e.description).filter((text) => /leave/.test(text)),
    ).toEqual(leaveNews);
  },
);

it.each([
  [{}, CampaignPilotStatus.Active, ['Pilot p1 has returned from leave.']],
  [{ fatigueLeaveThreshold: 0 }, CampaignPilotStatus.OnLeave, []],
])(
  'reports the recovered, back from leave with options %p',
  (options, status, returned) => {
    resetCampaignDays([
      person({
        fatigue: 3,
        status: CampaignPilotStatus.OnLeave,
        recoveringFromFatigue: true,
      }),
    ]);
    const { events } = playDay(
      campaignOn(MONDAY, { useFatigue: true, ...options }),
    );
    expect(rosterPilot('p1')).toMatchObject({
      fatigue: 0,
      status,
      recoveringFromFatigue: false,
    });
    expect(
      events.map((e) => e.description).filter((text) => /Pilot p1/.test(text)),
    ).toEqual(['Pilot p1 is no longer fatigued.', ...returned]);
  },
);

/** On contract, `p1` driving `unit-A` in a lance, `p2` on foot. */
function onContract(options: object = {}, kitchens = 0): ICampaign {
  const base = campaignOn(MONDAY, { useFatigue: true, ...options });
  const contract = createContract({
    id: 'raid',
    name: 'Raid',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
  });
  const lance = {
    ...base.forces.get(base.rootForceId)!,
    id: 'lance',
    name: 'Alpha',
    forceType: ForceRole.STANDARD,
    unitIds: ['unit-A'],
    subForceIds: [],
  };
  return {
    ...base,
    missions: new Map([[contract.id, contract]]),
    forces: new Map([[lance.id, lance]]),
    unitMaxStates: kitchens
      ? { 'unit-A': { fieldKitchens: kitchens } as never }
      : {},
  };
}

const UNIT = {
  unitId: 'unit-A',
  unitName: 'unit-A',
  chassisVariant: 'unit-A',
  readiness: 'Ready' as const,
  pilotId: 'p1',
};
const COMPANY = {
  units: [UNIT],
  pilots: [person({ assignedUnitId: 'unit-A' }), makeRosterPilot('p2')],
};

it.each([
  ['no kitchen', {}, 0, false, 1],
  ['a kitchen for everyone', {}, 1, false, 2],
  ['a kitchen too small', { fieldKitchenCapacity: 1 }, 1, false, 1],
  ['two that are enough', { fieldKitchenCapacity: 1 }, 2, false, 2],
  ['leave and a kitchen', {}, 1, true, 3],
])(
  'on contract, with %s, takes the points off',
  (_name, options, kitchens, onLeave, points) => {
    expect(
      weeklyFatigueRecovery(onContract(options, kitchens), {
        onLeave,
        company: COMPANY,
      }),
    ).toBe(points);
  },
);

it.each([
  [8, []],
  [9, ['lance']],
])(
  'with %i fatigue aboard, a lance is passed over for the week',
  (fatigue, stoodDown) => {
    resetCampaignDays([person({ fatigue })]);
    useCampaignRosterStore.setState({ units: [UNIT] });
    const campaign = onContract({ useAtBScenarios: true });
    const contract = campaign.missions.get('raid') as never;
    const { events } = createFatigueProcessor(campaignDayStores).process(
      campaign,
      new Date(MONDAY),
    );
    expect(events.flatMap((e) => e.data?.standDownForceId ?? [])).toEqual(
      stoodDown,
    );
    const teams = getCombatTeamsForContract(
      { ...campaign, _dayEventsSoFar: events } as ICampaign,
      contract,
    );
    expect(teams.map((team) => team.forceId)).toEqual(
      stoodDown.length ? [] : ['lance'],
    );
  },
);

it('counts the field kitchens a design mounts', () => {
  const equipment = [
    { id: 'fieldkitchen' },
    { id: 'fieldkitchen:omni' },
    { id: 'medium-laser' },
  ];
  const truck = { unitType: 'Vehicle', motionType: 'Wheeled' };
  expect(designFacts({ ...truck, equipment }).fieldKitchens).toBe(2);
  // A vehicle with none says so; anything else says nothing.
  expect(designFacts({ ...truck, equipment: [] }).fieldKitchens).toBe(0);
  expect(designFacts({ equipment: [] })).not.toHaveProperty('fieldKitchens');
});
