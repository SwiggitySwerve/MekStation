/**
 * What the planet does to repair hours and maintenance checks.
 *
 * @module campaign/maintenance/__tests__/planetWork
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { loadStarMap } from '@/lib/starmap/starMap';
import {
  createCampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { CAMPAIGN_OPTION_SECTIONS } from '@/types/campaign/options/campaignOptionSectionList';
import { SUPPLY_OPTIONS } from '@/types/campaign/options/supplyOptions';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import { createTestForce } from '../../__tests__/marketCampaign.test-helpers';
import { applyPreset } from '../../presetService';
import { repairProgressProcessor } from '../../processors/repairProgressProcessor';
import { refitTarget } from '../../refit/refitCheck';
import { createMaintenanceProcessor } from '../maintenanceProcessor';
import { planetModifiers, planetWork } from '../planetWork';

const DATE = new Date('3050-06-15T00:00:00.000Z');

const contract = (id: string, atbContractType: AtBContractType) => ({
  ...createContract({
    id,
    name: id,
    employerId: 'davion',
    targetId: 'kurita',
    status: MissionStatus.ACTIVE,
  }),
  atbContractType,
});
const raid = contract('raid', AtBContractType.OBJECTIVE_RAID);
const garrison = contract('garrison', AtBContractType.GARRISON_DUTY);

function company(
  systemId: string | undefined,
  overrides: Partial<ICampaign> = {},
  option: boolean | 'absent' = true,
): ICampaign {
  const base = createCampaign('Test', 'davion', {}, CampaignType.MERCENARY);
  const root = createTestForce(
    base.rootForceId,
    'Company',
    undefined,
    [],
    ['unit'],
  );
  return {
    ...base,
    // The dice are seeded by it, so runs compare.
    id: 'company',
    rngSeed: 45,
    createdAt: DATE.toISOString(),
    currentDate: DATE,
    currentSystemId: systemId,
    forces: new Map([[root.id, root]]),
    unitCombatStates: {
      unit: {
        ...createInitialCombatState({
          unitId: 'unit',
          armorPerLocation: { CT: 10 },
          structurePerLocation: { CT: 6 },
          ammoPerBin: {},
        }),
        currentArmorPerLocation: { CT: 4 },
      },
    },
    unitMaxStates: {
      unit: {
        unitId: 'unit',
        maxArmorPerLocation: { CT: 10 },
        maxStructurePerLocation: { CT: 6 },
        maxAmmoPerBin: {},
      },
    },
    options: {
      ...base.options,
      planetAffectsRepairs: option === 'absent' ? undefined : option,
      checkMaintenance: true,
      // A quiet day moves the cycle a quarter, so each day checks.
      maintenanceCycleDays: 0.25,
      logMaintenance: true,
    },
    ...overrides,
  };
}

const onRaid = { missions: new Map([[raid.id, raid]]) };

const work = (campaign: ICampaign) => {
  const { modifiers, timeFactor } = planetWork(campaign, 'unit', DATE);
  return {
    rolls: modifiers.map(({ name, modifier }) => `${name} ${modifier}`),
    timeFactor,
  };
};
const NOTHING = { rolls: [], timeFactor: 1 };

const ticket = (expectedHours: number): IRepairTicket => ({
  ticketId: 'armor',
  unitId: 'unit',
  kind: 'armor',
  location: 'CT',
  pointsToRestore: 6,
  expectedHours,
  partsRequired: [],
  source: 'combat',
  matchId: 'match',
  createdAt: DATE.toISOString(),
  status: 'queued',
});

const repair = (campaign: ICampaign, hours: number) =>
  repairProgressProcessor.process(
    { ...campaign, repairQueue: [ticket(hours)] },
    DATE,
  );

const check = (campaign: ICampaign) => {
  const result = createMaintenanceProcessor({
    roster: {
      getState: () => ({
        pilots: [],
        units: [],
        applyPilotPatches: () => undefined,
      }),
    },
  }).process(campaign, DATE);
  return {
    last: result.campaign.unitMaintenance?.unit?.lastCheck,
    lines: result.events.map((event) => event.description),
  };
};

// First, while nothing has loaded the star map.
it('runs a day without the star map when no system is recorded', () => {
  const campaign = company(undefined);
  expect(work(campaign)).toEqual(NOTHING);
  expect(repair(campaign, 8).campaign.repairQueue?.[0].status).toBe(
    'completed',
  );
  expect(check(campaign).last).toBeDefined();
});

it('is on in new campaigns and off where a save lacks it', () => {
  expect(
    applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY)
      .planetAffectsRepairs,
  ).toBe(true);
  expect(createDefaultCampaignOptions().planetAffectsRepairs).toBeUndefined();
  expect(SUPPLY_OPTIONS.planetAffectsRepairs).toMatchObject({
    label: 'Planet Affects Repairs',
    defaultValue: false,
  });
  expect(
    CAMPAIGN_OPTION_SECTIONS.flatMap(({ options }) => options).find(
      ({ key }) => key === 'planetAffectsRepairs',
    ),
  ).toMatchObject({ whenAbsent: false, about: ['units'] });
});

describe('with the star map', () => {
  beforeAll(loadStarMap);

  it.each([
    ['agliana', 0.79, ['Low Gravity 1'], 1.25],
    ['abbeville', 0.8, [], 1],
    ['andurien', 1.2, [], 1],
    ['buena', 1.21, ['High Gravity 2'], 1.5],
    ['cadiz-dc', 1.99, ['High Gravity 2'], 1.5],
    ['brim', 2, ['Very High Gravity 4'], 2],
  ])('gravity on %s, %s G', (system, _gravity, rolls, timeFactor) => {
    // A basic site: the air of Brim does not count there.
    expect(work(company(system))).toEqual({ rolls, timeFactor });
  });

  it('slows an 8-hour shift on Colmar to 5⅓ repair hours', () => {
    expect(work(company('colmar'))).toEqual({
      rolls: ['High Gravity 2'],
      timeFactor: 1.5,
    });
    const { campaign, events } = repair(company('colmar'), 8);
    expect(campaign.repairQueue?.[0].expectedHours).toBe(8);
    expect(campaign.repairQueue?.[0].remainingHours).toBeCloseTo(8 / 3, 10);
    expect(events[0].data).toMatchObject({ hoursApplied: 8 / 1.5 });
  });

  it('counts air and heat only in the open, on Trelleborg', () => {
    expect(work(company('trelleborg', onRaid))).toEqual({
      rolls: [
        'High Gravity 2',
        'Tainted or Toxic Atmosphere 2',
        'Trace or Very High Pressure Atmosphere 1',
        'Extreme Temperature 1',
      ],
      // Taint takes the place of the pressure's time.
      timeFactor: 2.25,
    });
    expect(work(company('trelleborg'))).toEqual({
      rolls: ['High Gravity 2'],
      timeFactor: 1.5,
    });
  });

  it('adds up vacuum, gravity and cold on Novo Tressida', () => {
    expect(work(company('novo-tressida', onRaid))).toEqual({
      rolls: ['Low Gravity 1', 'Vacuum 2', 'Extreme Temperature 1'],
      timeFactor: 2,
    });
  });

  it('counts very high pressure without taint on Chirikof', () => {
    expect(work(company('chirikof', onRaid))).toEqual({
      rolls: ['Trace or Very High Pressure Atmosphere 1'],
      timeFactor: 1.25,
    });
  });

  it.each([
    [{ pressure: 'trace' as const }, 1, 1.25],
    [{ pressure: 'thin' as const }, 0, 1],
    [{ pressure: 'high' as const }, 0, 1],
    [{ temperature: -30 }, 0, 1],
    [{ temperature: -31 }, 1, 1.25],
    [{ temperature: 50 }, 0, 1],
    [{ temperature: 51 }, 1, 1.25],
  ])('a made-up planet with %o', (planet, roll, timeFactor) => {
    const found = planetModifiers(planet, true);
    expect(found.modifiers.reduce((sum, one) => sum + one.modifier, 0)).toBe(
      roll,
    );
    expect(found.timeFactor).toBe(timeFactor);
  });

  it('reads an unrecorded gravity as 1 G on Salonika', () => {
    expect(work(company('salonika'))).toEqual(NOTHING);
  });

  it('counts only gravity for a unit in a rented bay', () => {
    const base = company('trelleborg');
    const campaign = company('trelleborg', {
      missions: new Map([
        [garrison.id, garrison],
        [raid.id, raid],
      ]),
      options: { ...base.options, rentedRepairBayPrice: 1000 },
      rentedBays: {
        systemId: 'trelleborg',
        contractIds: ['garrison', 'raid'],
        units: { unit: { kind: 'maintenance', paidOn: DATE.toISOString() } },
      },
    });
    expect(work(campaign)).toEqual({
      rolls: ['High Gravity 2'],
      timeFactor: 1.5,
    });
  });

  it('applies nothing on the way to Colmar', () => {
    const arrivesOn = '3050-06-16T00:00:00.000Z';
    expect(work(company('colmar', { arrivesOn }))).toEqual(NOTHING);
    expect(
      work(company('colmar', { arrivesOn: DATE.toISOString() })).timeFactor,
    ).toBe(1.5);
  });

  it('changes nothing in a campaign without the option', () => {
    const run = (campaign: ICampaign) => ({
      repair: repair(campaign, 8),
      check: check(campaign),
    });
    const absent = run(company('colmar', {}, 'absent'));
    const elsewhere = run(company(undefined, {}, 'absent'));
    expect(absent.repair.events).toEqual(elsewhere.repair.events);
    expect(absent.repair.campaign.repairQueue).toEqual(
      elsewhere.repair.campaign.repairQueue,
    );
    expect(absent.check).toEqual(elsewhere.check);
  });

  it('rolls the same dice and names the planet in the report line', () => {
    const off = check(company('colmar', {}, false));
    const on = check(company('colmar'));
    expect(on.last?.roll).toBe(off.last?.roll);
    expect(on.last?.targetNumber).toBe((off.last?.targetNumber ?? 0) + 2);
    expect(on.lines.join()).toContain('High Gravity +2');
  });

  it('checks a unit nobody works on against the planet too', () => {
    const many = (systemId: string) => {
      const base = company(systemId);
      return check({
        ...base,
        options: { ...base.options, defaultMaintenanceTime: 20 },
      }).last;
    };
    expect(many('colmar')?.maintained).toBe(false);
    expect(many('colmar')?.targetNumber).toBe(
      (many('terra')?.targetNumber ?? 0) + 2,
    );
  });

  it('leaves a refit as it is', () => {
    expect(refitTarget(company('colmar'), undefined, 'unit', 3)).toBe(
      refitTarget(company('terra'), undefined, 'unit', 3),
    );
  });

  it('finishes 32 hours on Colmar in six shifts, not in a seventh', () => {
    let { campaign } = repair(company('colmar'), 32);
    for (let day = 2; day <= 5; day++)
      campaign = repairProgressProcessor.process(campaign, DATE).campaign;
    const last = repairProgressProcessor.process(campaign, DATE);
    expect(last.events.map(({ type }) => type)).toEqual(['repair_completed']);
  });

  it('takes the longer time of a finished job out of the same shift', () => {
    const { campaign } = repairProgressProcessor.process(
      {
        ...company('colmar'),
        repairQueue: [
          ticket(4),
          { ...ticket(4), ticketId: 'second', location: 'LT' },
        ],
      },
      DATE,
    );
    // 6 of 8 hours go to the first job; the other 2 do 1.33 of the second.
    expect(
      campaign.repairQueue?.find(({ ticketId }) => ticketId === 'second')
        ?.remainingHours,
    ).toBeCloseTo(4 - 2 / 1.5, 10);
  });

  it('keeps the hours of a ticket carried from Colmar to Galatea', () => {
    const begun = repair(company('colmar'), 16).campaign;
    expect(begun.repairQueue?.[0].expectedHours).toBe(16);
    expect(begun.repairQueue?.[0].remainingHours).toBeCloseTo(16 - 8 / 1.5, 10);
    const moved = repairProgressProcessor.process(
      { ...begun, currentSystemId: 'galatea' },
      DATE,
    ).campaign;
    expect(moved.repairQueue?.[0].expectedHours).toBe(16);
    expect(moved.repairQueue?.[0].remainingHours).toBeCloseTo(
      16 - 8 / 1.5 - 8,
      10,
    );
  });
});

it('names each condition plainly, and keeps the rule names on the rolls', () => {
  const work = planetModifiers(
    {
      gravity: 1.32,
      pressure: 'very_high',
      taint: 'toxic_poison',
      temperature: -100,
    },
    true,
  );
  expect(work.causes).toEqual([
    'high gravity',
    'toxic air',
    'very high pressure',
    'extreme cold',
  ]);
  expect(work.modifiers).toEqual([
    { name: 'High Gravity', modifier: 2 },
    { name: 'Tainted or Toxic Atmosphere', modifier: 2 },
    { name: 'Trace or Very High Pressure Atmosphere', modifier: 1 },
    { name: 'Extreme Temperature', modifier: 1 },
  ]);
});

it.each([
  [{ gravity: 0.5 }, 'low gravity'],
  [{ gravity: 2 }, 'very high gravity'],
  [{ taint: 'tainted_caustic' }, 'tainted air'],
  [{ pressure: 'vacuum' }, 'vacuum'],
  [{ pressure: 'trace' }, 'trace atmosphere'],
  [{ temperature: 60 }, 'extreme heat'],
] as const)('calls %o %s', (facts, cause) => {
  expect(planetModifiers(facts, true).causes).toEqual([cause]);
});
