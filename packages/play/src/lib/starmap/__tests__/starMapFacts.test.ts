/**
 * What the committed map says of four worlds, from their source entries in
 * mm-data to what a screen shows or a rule does.
 */
import { createCampaign } from '@/types/campaign/Campaign';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

import {
  contractPlanet,
  planetWords,
} from '../../campaign/contracts/contractPlanet';
import { recruitChance } from '../../campaign/markets/recruitShare';
import {
  contractPlanetConditions,
  generateRandomConditions,
} from '../../campaign/scenario/scenarioConditions';
import { warNews } from '../../campaign/warNews';
import { planetFactLines } from '../planetFactLines';
import { loadStarMap, starMap, systemNameOn } from '../starMap';

const on = (date: string): Date => new Date(`${date}T00:00:00.000Z`);
const ASSUMED = 'Air Not Recorded, Assumed';

beforeAll(loadStarMap);

const atmosphereLine = (id: string): string | undefined =>
  planetFactLines(
    starMap().planetOn(id, on('3050-01-01')),
    contractPlanet({ systemId: id }, on('3050-01-01')).conditions,
  ).find(({ label }) => label === 'Atmosphere')?.text;

describe('air nobody recorded (Salonika, Suda Bay: belts with no air entry)', () => {
  it.each(['salonika', 'suda-bay'])('says so on the page of %s', (id) => {
    expect(atmosphereLine(id)).toBe('Not Recorded');
    expect(
      starMap().planetOn(id, on('3050-01-01')).unpublished ?? [],
    ).not.toContain('pressure');
  });

  it('leaves recorded air as it was', () => {
    expect(atmosphereLine('terra')).toBe('Breathable');
  });

  it('plays the battle in the same air and says it is assumed', () => {
    const planet = contractPlanet({ systemId: 'salonika' }, on('3050-01-01'));
    expect(planet.conditions.atmosphere).toBe('standard');
    expect(planet.airAssumed).toBe(true);
    expect(planetWords(planet.conditions, planet.airAssumed)).toContain(
      ASSUMED,
    );
    expect(
      contractPlanet({ systemId: 'terra' }, on('3050-01-01')).airAssumed,
    ).toBeUndefined();
  });

  it('draws no weather over an asteroid belt', () => {
    // 0.99 draws the last of each table: snow or worse, and a strong wind.
    const conditions = generateRandomConditions(
      () => 0.99,
      contractPlanetConditions({ systemId: 'salonika' }, on('3050-01-01')),
    );
    expect(conditions).toMatchObject({ weather: 'clear', wind: 'none' });
  });
});

describe('the people of Simpson Desert (670,000 there, 232 million on Keats’s Harvest)', () => {
  it('counts the whole system when it hires', () => {
    const date = on('3025-06-15');
    expect(
      starMap().systemPopulationOn('simpson-desert', date),
    ).toBeGreaterThan(2e8);
    const base = createCampaign('Gray Dawn', 'mercenary', {
      populationLimitsRecruits: true,
      personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
    });
    expect(
      recruitChance({
        ...base,
        currentDate: date,
        currentSystemId: 'simpson-desert',
      }),
    ).toBe(1);
    // The main planet keeps its own count, for what reads one planet.
    expect(
      starMap().findSystem('simpson-desert', date)?.population,
    ).toBeLessThan(1e6);
  });
});

describe('Hot Springs on 30 June 3050 (CJF from a book, FC from SUCS)', () => {
  it('passes to the holder the book names', () => {
    const change = starMap()
      .ownerChangesOn(on('3050-06-30'))
      .find(({ after }) => after.id === 'hot-springs');
    expect(change?.after.factionCodes).toEqual(['CJF']);
  });

  it('is in the news as the book has it', () => {
    const news = warNews(starMap(), on('3050-06-30'), {
      currentSystemId: 'hot-springs',
      missions: new Map(),
    });
    expect(news[0]?.text).toMatch(/Hot Springs, .*Clan Jade Falcon/);
    expect(news[0]?.text).not.toContain('to the Federated Commonwealth');
  });
});

describe('Adhara, renamed Trip on 1 January 3040', () => {
  const id = 'adhara-trip-3040';
  const nameOn = (date: string) => starMap().findSystem(id, on(date))?.name;

  it('shows the name of the day, under the same id', () => {
    expect(nameOn('3039-12-31')).toBe('Adhara');
    expect(nameOn('3040-01-01')).toBe('Trip');
    expect(contractPlanet({ systemId: id }, on('3040-01-01')).name).toBe(
      'Trip',
    );
    const listed = (date: string) =>
      starMap()
        .systemsOn(on(date))
        .find((system) => system.id === id)?.name;
    expect([listed('3039-12-31'), listed('3040-01-01')]).toEqual([
      'Adhara',
      'Trip',
    ]);
  });

  it('is called so at the stops of a route', () => {
    const end = (date: string) =>
      starMap().routeBetween(id, id, 30, on(date))?.at(-1)?.name;
    expect([end('3039-12-31'), end('3040-01-01')]).toEqual(['Adhara', 'Trip']);
  });

  it('is found by either name, as saved campaigns have it', () => {
    for (const name of ['Adhara', 'Trip', id]) {
      expect(starMap().resolveId(name)).toBe(id);
    }
    expect(starMap().findSystem(id, on('3025-01-01'))?.otherNames).toEqual([
      'Trip',
    ]);
    expect(starMap().findSystem(id, on('3045-01-01'))?.otherNames).toEqual([
      'Adhara',
    ]);
    expect(
      starMap().findSystem('terra', on('3045-01-01'))?.otherNames,
    ).toBeUndefined();
  });
});

describe('the name of the day for a system a campaign saved', () => {
  it.each([
    ['Adhara', '3039-12-31', 'Adhara'],
    ['Adhara', '3045-01-01', 'Trip'],
    ['baltazar-iii-himmels-3025', '2900-01-01', 'Helbrent'],
    ['no-such-system', '3045-01-01', 'no-such-system'],
  ])('calls %s on %s %s', (saved, date, name) => {
    expect(systemNameOn(saved, on(date))).toBe(name);
  });

  // Baltazar III was called Helbrent until 3025, and a system of its own was.
  it('lets a system keep its own name over one another had', () => {
    expect(starMap().resolveId('Helbrent')).toBe('andiron-helbrent-3025');
  });
});
