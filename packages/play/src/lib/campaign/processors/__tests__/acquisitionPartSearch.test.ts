/**
 * A day's search for ordered parts: who rolls, how long a failure waits, what
 * cannot be found, other planets and held deliveries. MekHQ e7adc2c6f
 * Campaign.java:2151-2330 and 4840-4920.
 */
import type { IAcquisitionRequest } from '@/types/campaign/acquisition/acquisitionTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { supplyPlanets } from '../../acquisition/supplyPlanets';
import { createAcquisitionProcessor } from '../acquisitionProcessor';

jest.mock('../../acquisition/supplyPlanets', () => ({
  supplyPlanets: jest.fn(),
}));

const day = (date: string) => new Date(`${date}T00:00:00.000Z`);

const order = (
  id: string,
  extra: Partial<IAcquisitionRequest> = {},
): IAcquisitionRequest => ({
  id,
  partId: 'medium-laser',
  partName: id,
  quantity: 1,
  availability: AvailabilityRating.D,
  isConsumable: false,
  status: 'pending',
  attempts: 0,
  ...extra,
});

const tech = (pilotName: string, experienceLevel: MarketExperienceLevel) =>
  ({
    pilotName,
    experienceLevel,
    primaryRole: CampaignPersonnelRole.TECH,
    status: CampaignPilotStatus.Active,
  }) as ICampaignRosterEntry;

const REGULAR = [tech('Ann', MarketExperienceLevel.REGULAR)];

/** Run one day; every die shows the face `die` gives (6 unless said). */
function run(
  options: Partial<ICampaignOptions>,
  {
    items = [order('a')],
    roster = REGULAR,
    date = '3025-01-02',
    die = 0.99,
    campaign = {} as Partial<ICampaign>,
  } = {},
) {
  const base = createCampaign('Search Co.', 'davion');
  const result = createAcquisitionProcessor({
    roster: {
      getState: () => ({
        pilots: roster,
        units: [],
        applyPilotPatches: () => undefined,
      }),
    },
  }).process(
    {
      ...base,
      currentDate: day(date),
      options: { ...base.options, useAcquisitionSystem: true, ...options },
      shoppingList: { items },
      ...campaign,
    },
    day(date),
    () => die,
  );
  return {
    text: result.events.map((event) => event.description),
    items: result.campaign.shoppingList?.items ?? [],
  };
}

describe('who searches', () => {
  it('rolls against the skill and availability of the person named', () => {
    // Regular technician 6, availability D -1.
    expect(run({ partSearchSkill: 'anyTech' }).text).toEqual([
      'Acquisition successful: a (1x), arrives 3025-05-02. Ann rolled 12, needed 5.',
    ]);
    expect(
      run(
        { partSearchSkill: 'anyTech' },
        { roster: [tech('Eve', MarketExperienceLevel.ELITE)] },
      ).text[0],
    ).toContain('Eve rolled 12, needed 3.');
  });

  it('gives each person their searches and leaves the rest unmarked', () => {
    const { items } = run(
      { partSearchSkill: 'anyTech', maxAcquisitions: 1 },
      {
        items: [order('a'), order('b'), order('c')],
        roster: [...REGULAR, tech('Bo', MarketExperienceLevel.GREEN)],
      },
    );
    expect(items.map((item) => item.status)).toEqual([
      'in_transit',
      'in_transit',
      'pending',
    ]);
    expect(items[2].lastAttemptDate).toBeUndefined();
  });

  it('finds nothing and spends no wait without a searcher', () => {
    const { items, text } = run(
      { partSearchSkill: 'administration' },
      { items: [order('a'), order('b')] },
    );
    expect(text).toEqual(['No one can look for parts. Hire an administrator.']);
    expect(items.map((item) => item.attempts)).toEqual([0, 0]);
  });

  it.each([
    [undefined, '3025-01-08', 0],
    [undefined, '3025-01-09', 1],
    [3, '3025-01-05', 1],
    [0, '3025-01-03', 1],
    [0, '3025-01-02', 0],
  ])('waiting %s days, on %s looks %i times', (wait, date, times) => {
    const { text } = run(
      { partSearchSkill: 'anyTech', partSearchWaitDays: wait },
      {
        date,
        items: [
          order('a', {
            attempts: 1,
            lastAttemptDate: day('3025-01-02').toISOString(),
          }),
        ],
      },
    );
    expect(text).toHaveLength(times);
  });
});

describe('what cannot be found', () => {
  // ER Large Laser: extinct 2950, made again 3037.
  const laser = [
    order('a', { partId: 'er-large-laser', barredWhenOrdered: true }),
  ];

  it.each([
    [true, '3000-01-01', 'pending'],
    [true, '3040-01-01', 'in_transit'],
    [false, '3000-01-01', 'in_transit'],
  ])('with no extinct parts %s on %s is %s', (noExtinctParts, date, status) => {
    const { items } = run(
      { partSearchSkill: 'anyTech', noExtinctParts },
      { items: laser, date },
    );
    expect(items[0].status).toBe(status);
  });

  it('looks for an order placed while the part was made', () => {
    const { items } = run(
      { partSearchSkill: 'anyTech', noExtinctParts: true },
      { items: [order('a', { partId: 'er-large-laser' })], date: '3000-01-01' },
    );
    expect(items[0].status).toBe('in_transit');
  });

  it('counts availability X as extinct and says why', () => {
    expect(
      run(
        { partSearchSkill: 'anyTech', noExtinctParts: true },
        {
          items: [
            order('a', {
              availability: AvailabilityRating.X,
              barredWhenOrdered: true,
            }),
          ],
        },
      ).text,
    ).toEqual(['Acquisition failed: a (1x). Extinct.']);
  });

  it.each([
    [true, '3132-08-03', 5],
    [true, '3132-08-04', 9],
    [true, '3133-08-03', 5],
    [false, '3132-08-04', 5],
  ])('Gray Monday %s on %s needs %i', (simulateGrayMonday, date, needed) => {
    expect(
      run({ partSearchSkill: 'anyTech', simulateGrayMonday }, { date }).text[0],
    ).toContain(`needed ${needed}.`);
  });
});

describe('other planets', () => {
  const planet = (name: string, jumps: number, penalty: number) => ({
    systemId: name.toLowerCase(),
    name,
    jumps,
    modifiers: () => [{ name: 'Planet', value: penalty }],
    deliveryDays: () => 20,
  });

  beforeEach(() => {
    jest
      .mocked(supplyPlanets)
      .mockReturnValue([
        planet('Home', 0, 20),
        planet('Dead', 1, 99),
        planet('Galatea', 1, 0),
      ]);
  });

  const options = {
    partSearchSkill: 'anyTech',
    planetAffectsParts: true,
    partSearchJumps: 1,
  } as const;

  it('finds it further out, sent by that planet', () => {
    const { items, text } = run({
      ...options,
      reportEveryPlanetSearched: true,
    });
    expect(text).toEqual([
      'Searched for a (1x). Home: Ann rolled 12, needed 25.',
      'Searched for a (1x). Galatea: Ann rolled 12, needed 5.',
      'Acquisition successful: a (1x), arrives 3025-01-22. Found on Galatea. Ann rolled 12, needed 5.',
    ]);
    expect(items[0].deliveryDate?.slice(0, 10)).toBe('3025-01-22');
    expect(items[0].attempts).toBe(1);
  });

  it('spends a search on each planet where it can be had', () => {
    const { items } = run({ ...options, maxAcquisitions: 1 });
    expect(items[0]).toMatchObject({ status: 'pending', attempts: 1 });
  });

  it('searches every planet at the fixed odds when nobody is named', () => {
    const { items } = run({ ...options, partSearchSkill: 'nobody' });
    expect(items[0].status).toBe('in_transit');
  });

  it('marks a part not found anywhere once', () => {
    const { items, text } = run(options, { die: 0 });
    expect(items[0].attempts).toBe(1);
    expect(text).toHaveLength(1);
  });
});

describe('deliveries while travelling', () => {
  const due = [
    order('a', {
      status: 'in_transit',
      deliveryDate: day('3025-01-01').toISOString(),
    }),
  ];

  it.each([
    [true, '3025-01-02', 'in_transit'],
    [true, '3025-01-10', 'delivered'],
    [false, '3025-01-02', 'delivered'],
  ])('held %s, on %s the order is %s', (hold, date, status) => {
    const { items } = run(
      { holdDeliveriesInTransit: hold },
      {
        items: due,
        date,
        campaign: { arrivesOn: day('3025-01-10').toISOString() },
      },
    );
    expect(items[0].status).toBe(status);
  });
});
