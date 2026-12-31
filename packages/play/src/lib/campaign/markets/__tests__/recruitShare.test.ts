/** How many of the day's applicants a world of few people keeps. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IPersonnelMarketOffer } from '@/types/campaign/markets/marketTypes';

import { personnelMarketProcessor } from '@/lib/campaign/processors/marketProcessors';
import { createDailyRandom } from '@/lib/campaign/utils/campaignRng';
import { loadStarMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

import {
  generatePersonnelForDay,
  initializePersonnelMarket,
  PERSONNEL_MARKET_STREAM_ID,
} from '../personnelMarket';
import { recruitChance, recruitShare } from '../recruitShare';

const DAYS = 400;
const RARE: readonly CampaignPersonnelRole[] = [
  CampaignPersonnelRole.VEHICLE_CREW_VTOL,
  CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT,
  CampaignPersonnelRole.VESSEL_PILOT,
  CampaignPersonnelRole.VESSEL_GUNNER,
  CampaignPersonnelRole.VESSEL_CREW,
];

beforeAll(loadStarMap);

/** A campaign on `systemId`; `limits` undefined leaves the option out. */
function campaign(
  systemId: string | undefined,
  limits: boolean | undefined,
  patch: Partial<ICampaign> = {},
  multiplier = 1,
): ICampaign {
  const base = createCampaign('Market Co.', 'mercenary', {
    personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
    personnelMarketApplicantMultiplier: multiplier,
  });
  const { populationLimitsRecruits: _unused, ...options } = base.options;
  return {
    ...base,
    id: 'campaign-recruits',
    rngSeed: 42,
    currentDate: new Date('3025-06-15T00:00:00.000Z'),
    currentSystemId: systemId,
    options:
      limits === undefined
        ? options
        : { ...options, populationLimitsRecruits: limits },
    ...patch,
  };
}

const draw = (one: ICampaign): IPersonnelMarketOffer[] =>
  generatePersonnelForDay(
    one,
    createDailyRandom(one, one.currentDate, PERSONNEL_MARKET_STREAM_ID),
  );

/** `DAYS` days of offers, one list a day. */
const days = (one: ICampaign): IPersonnelMarketOffer[][] =>
  Array.from({ length: DAYS }, (_, day) =>
    draw({ ...one, currentDate: new Date(Date.UTC(3025, 0, 1 + day)) }),
  );

it.each([
  [0, 1 / 30],
  [3_750_000, 0.5],
  [7_499_999, 7_499_999 / 7_500_000],
  [7_500_000, 1],
  [7_500_001, 1],
])('gives a world of %d people a chance of %d', (population, chance) => {
  expect(recruitShare(population, 30)).toBe(chance);
});

it.each([
  ['3025-02-10', 28],
  ['3028-02-10', 29],
  ['3025-01-10', 31],
])("keeps a roll a month for nobody's world on %s", (date, length) => {
  const one = campaign('aalzorg', true, { currentDate: new Date(date) });
  expect(recruitChance(one)).toBe(1 / length);
});

describe('who is limited', () => {
  it('leaves a save without the option as it was', () => {
    const off = draw(campaign('alamagordo', false));
    expect(off.length).toBeGreaterThan(0);
    expect(recruitChance(campaign('alamagordo', undefined))).toBe(1);
    for (const day of days(campaign('alamagordo', undefined)).slice(0, 30))
      expect(day.length).toBeGreaterThan(0);
    expect(draw(campaign('alamagordo', undefined))).toEqual(off);
  });

  it('offers a crowded world what it offered before', () => {
    expect(days(campaign('galatea', true))).toEqual(
      days(campaign('galatea', false)),
    );
  });

  it('keeps about 29% on Alpheratz, each as they were', () => {
    const off = days(campaign('alpheratz', false));
    const on = days(campaign('alpheratz', true));
    on.forEach((day, index) => {
      for (const offer of day) expect(off[index]).toContainEqual(offer);
    });
    const share = on.flat().length / off.flat().length;
    expect(share).toBeGreaterThan(0.25);
    expect(share).toBeLessThan(0.34);
    // Each applicant has a chance of their own: some days keep some of them,
    // and the third of a day stays about as often as the first.
    expect(
      on.some((day, i) => day.length > 0 && day.length < off[i]!.length),
    ).toBe(true);
    expect(on.flat().some(({ id }) => id.endsWith('-2'))).toBe(true);
  });

  it('still sends about two a month to a world nobody lives on', () => {
    const count = days(campaign('aalzorg', true)).flat().length;
    expect(count).toBeGreaterThan(14);
    expect(count).toBeLessThan(60);
  });

  it('thins the rare applicants too', () => {
    const rare = (limits: boolean) =>
      days(campaign('alpheratz', limits, {}, 10))
        .flat()
        .filter(({ role }) => RARE.includes(role));
    const off = rare(false);
    const on = rare(true);
    expect(off.length).toBeGreaterThan(100);
    expect(on.length).toBeLessThan(off.length * 0.4);
    for (const offer of on) expect(off).toContainEqual(offer);
  });

  it('thins after the applicant multiplier', () => {
    const off = days(campaign('brim', false, {}, 10)).flat();
    const on = days(campaign('brim', true, {}, 10)).flat();
    expect(on.length / off.length).toBeGreaterThan(0.95);
    expect(on.length / off.length).toBeLessThan(0.99);
  });

  it('never takes a roll from the dice it is given', () => {
    const rolls = (limits: boolean) => {
      const random = jest.fn(() => 0.5);
      generatePersonnelForDay(campaign('aalzorg', limits), random);
      return random.mock.calls.length;
    };
    expect(rolls(true)).toBe(rolls(false));
  });

  it('rolls who stays on dice of its own', () => {
    const one = campaign('alpheratz', true, {}, 10);
    const random = createDailyRandom(
      one,
      one.currentDate,
      `${PERSONNEL_MARKET_STREAM_ID}-population`,
    );
    const everyone = draw(campaign('alpheratz', false, {}, 10));
    expect(draw(one)).toEqual(
      everyone.filter(() => random() < recruitChance(one)),
    );
  });

  it('gives the same people on the same day', () => {
    const one = campaign('alpheratz', true, {}, 10);
    expect(draw(one).length).toBeGreaterThan(0);
    expect(draw(one)).toEqual(draw(one));
  });
});

it('limits nothing on a system the star map does not know', () => {
  expect(recruitChance(campaign('no-such-system', true))).toBe(1);
});

describe('a journey', () => {
  const travelling = campaign(
    'galatea',
    true,
    { arrivesOn: '3025-06-20T00:00:00.000Z' },
    10,
  );

  it('brings nobody while the company is on its way', () => {
    expect(draw(campaign('galatea', true, {}, 10)).length).toBeGreaterThan(0);
    expect(draw(travelling)).toEqual([]);
  });

  it('brings nobody either when no system is recorded', () => {
    const { arrivesOn } = travelling;
    expect(recruitChance(campaign(undefined, true, { arrivesOn }))).toBe(0);
    expect(recruitChance(campaign(undefined, true))).toBe(1);
  });

  it('keeps the offers already there until they expire', () => {
    const [kept] = draw(campaign('galatea', false));
    const before: ICampaignWithCommand = {
      ...travelling,
      personnelMarket: [{ ...kept!, expirationDate: '3025-06-30' }],
    };
    const after = personnelMarketProcessor.process(before, before.currentDate)
      .campaign as ICampaignWithCommand;
    expect(after.personnelMarket).toEqual(before.personnelMarket);
  });

  it('brings people again on the day of arrival', () => {
    const arrived = {
      ...travelling,
      currentDate: new Date('3025-06-20T00:00:00.000Z'),
    };
    expect(draw(arrived).length).toBeGreaterThan(0);
  });
});

it('opens a market with the people of the eve', () => {
  const on = (date: string) =>
    recruitChance(
      campaign('antallos-port-krin', true, { currentDate: new Date(date) }),
    );
  expect(on('3035-06-01')).toBe(2_600_000 / 7_500_000);
  expect(on('3045-06-01')).toBe(6_400_000 / 7_500_000);
  expect(on('3050-06-01')).toBe(1);

  const newYear = { currentDate: new Date('3050-01-01T00:00:00.000Z') };
  const eve = { currentDate: new Date('3049-12-31T00:00:00.000Z') };
  const opened = initializePersonnelMarket(
    campaign('antallos-port-krin', true, newYear, 10),
  ).personnelMarket;
  expect(opened).toEqual(draw(campaign('antallos-port-krin', true, eve, 10)));
  expect(opened!.length).toBeLessThan(
    draw(campaign('antallos-port-krin', false, eve, 10)).length,
  );
});
