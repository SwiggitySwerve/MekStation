import type { ICampaign } from '@/types/campaign/Campaign';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { loadStarMap, starMap, type IStarMap } from '@/lib/starmap/starMap';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';

import { warNews } from '../warNews';

const on = (date: string): Date => new Date(`${date}T00:00:00.000Z`);

/** A campaign with the company at `system` and open contracts on `contracts`. */
function company(system?: string, ...contracts: string[]) {
  const missions = contracts.map((systemId, index) =>
    createContract({
      id: `c${index}`,
      name: `Contract ${index}`,
      systemId,
      status: MissionStatus.ACTIVE,
      employerId: 'Davion',
      targetId: 'Kurita',
    }),
  );
  return {
    currentSystemId: system,
    missions: new Map(missions.map((mission) => [mission.id, mission])),
  } as Pick<ICampaign, 'currentSystemId' | 'missions'>;
}

const news = (date: string, campaign = company('galatea')) =>
  warNews(starMap(), on(date), campaign);

/** How many worlds the lines tell of. */
function worldsIn(lines: readonly string[]): number {
  return lines.reduce((sum, line) => {
    const counted = /(\d+)(?: more| independent)? worlds?\b/.exec(line);
    return sum + (counted ? Number(counted[1]) : 1);
  }, 0);
}

beforeAll(loadStarMap);

it('tells the near worlds first and groups the rest by pair of realms', () => {
  expect(news('3040-01-19')).toEqual([
    'Galatea: Federated Commonwealth Alliance takes it from the Lyran Commonwealth.',
    'Syrma: Federated Commonwealth Alliance takes it from the Lyran Commonwealth.',
    'Summer: Federated Commonwealth Alliance takes it from the Lyran Commonwealth.',
    'Mizar: Federated Commonwealth Alliance takes it from the Lyran Commonwealth.',
    'Zebebelgenubi: Federated Commonwealth Alliance takes it from the Lyran Commonwealth.',
    'Skye: Federated Commonwealth Alliance takes it from the Lyran Commonwealth.',
    'Federated Commonwealth Alliance takes 520 worlds from the Lyran Commonwealth.',
    'Federated Commonwealth Alliance takes 506 worlds from the Federated Suns.',
    'Federated Commonwealth Alliance takes 9 worlds from the Draconis Combine.',
    'Federated Commonwealth Alliance takes 1 world from the Federated Suns and the Free Worlds League.',
    'Federated Commonwealth Alliance takes 1 world from the Federated Suns and the Lyran Commonwealth.',
  ]);
});

it('gives a company with no change near it the pairs alone', () => {
  const lines = news('3040-01-19', company('luthien'));
  expect(lines).toHaveLength(5);
  expect(
    lines.every((line) =>
      line.startsWith('Federated Commonwealth Alliance takes '),
    ),
  ).toBe(true);
});

it.each(['galatea', 'luthien'])('counts every world once, from %s', (home) => {
  expect(worldsIn(news('3040-01-19', company(home)))).toBe(1043);
});

it('names at most five pairs and counts the worlds left', () => {
  const lines = news('3067-04-20');
  expect(lines.at(-1)).toMatch(/^And \d+ more worlds? elsewhere\.$/);
  expect(worldsIn(lines)).toBe(
    starMap().ownerChangesOn(on('3067-04-20')).length,
  );
  expect(lines.length).toBeLessThanOrEqual(12);
});

it('says nothing of the yearly list of 31 December', () => {
  expect(news('3059-12-31')).toEqual([]);
});

it('says nothing of an entry that only restates the owner', () => {
  const changed = starMap()
    .ownerChangesOn(on('3059-03-31'))
    .map(({ after }) => after.id);
  expect(changed).not.toContain('australia');
  expect(changed.length).toBeGreaterThan(0);
});

it('puts the near worlds in order of distance', () => {
  expect(
    news('3059-09-30', company('luthien'))
      .slice(0, 3)
      .map((line) => line.split(':')[0]),
  ).toEqual(['Jeronimo', 'Albiero', 'Savinsville']);
});

it('has nothing to tell of a quiet day', () => {
  expect(news('3028-08-20')).toEqual([]);
});

it('puts a contract world far away before the near ones', () => {
  const lines = news('3040-01-19', company('galatea', 'biloela'));
  expect(lines[0]).toMatch(/^Biloela: /);
  expect(lines[1]).toMatch(/^Galatea: /);
  expect(worldsIn(lines)).toBe(1043);
});

it('finds a contract world by the name a contract saves', () => {
  expect(news('3040-01-19', company('galatea', 'Biloela'))[0]).toMatch(
    /^Biloela: /,
  );
});

it('takes a company without a system to be on Terra', () => {
  expect(news('3040-01-19', company(undefined))).toEqual(
    news('3040-01-19', company('terra')),
  );
});

it('answers the same twice', () => {
  expect(news('3040-01-19')).toEqual(news('3040-01-19'));
});

it.each([
  [
    '3059-09-30',
    'jeronimo',
    'Jeronimo: Clan Smoke Jaguar takes it from the Draconis Combine.',
  ], // prettier-ignore
  ['3075-09-15', 'aea', 'Aea is abandoned.'],
  ['3049-08-17', 'trelleborg', 'Trelleborg is settled by Clan Ghost Bear.'],
  [
    '3059-09-15',
    'albiero',
    'Albiero is disputed between Clan Smoke Jaguar and the Draconis Combine.',
  ], // prettier-ignore
  ['3081-11-30', 'aconcagua', 'Aconcagua becomes independent.'],
  ['3049-08-17', 'Erin', 'Clan Jade Falcon takes independent Erin.'],
])('words the news of %s at %s', (date, home, line) => {
  expect(news(date, company(home))[0]).toBe(line);
});

/** A world `x` light-years from home, held by `codes`. */
function world(id: string, x: number, codes: readonly string[]): IStarSystem {
  return {
    id,
    name: id,
    position: { x, y: 0 },
    factionCodes: codes,
    faction: codes.join(' / '),
  } as IStarSystem;
}

/** A map of nothing but `changes`, with home at the centre. */
function mapOf(
  changes: readonly [string, number, string[], string[]][],
): IStarMap {
  return {
    ownerChangesOn: () =>
      changes.map(([id, x, before, after]) => ({
        before: world(id, x, before),
        after: world(id, x, after),
      })),
    resolveId: (id: string) => id,
    findSystem: () => world('home', 0, ['FS']),
  } as unknown as IStarMap;
}

it('counts a world 120 light-years away as near', () => {
  const map = mapOf([
    ['Edge', 120, ['DC'], ['FS']],
    ['Past', 120.1, ['DC'], ['FS']],
  ]);
  expect(warNews(map, on('3040-01-01'), company('home'))).toEqual([
    'Edge: FS takes it from the DC.',
    'FS takes 1 world from the DC.',
  ]);
});

it('gives each other kind of far change its own line', () => {
  const map = mapOf([
    ['a', 500, ['DC'], ['DC', 'FS']],
    ['b', 500, ['ABN'], ['FS']],
    ['c', 500, ['DC'], ['ABN']],
    ['d', 500, ['DC'], ['ABN']],
    ['e', 500, ['DC'], ['IND']],
    ['f', 500, ['IND'], ['FS']],
  ]);
  expect(warNews(map, on('3040-01-01'), company('home'))).toEqual([
    '2 worlds are abandoned.',
    '1 world becomes independent.',
    '1 world is disputed.',
    '1 world is settled.',
    'FS takes 1 independent world.',
  ]);
});

it('gives a realm whose name starts with "The" no second article', () => {
  expect(news('3130-12-02', company('terra'))).toContain(
    'Oriente Protectorate takes 1 world from The Protectorate.',
  );
});
