import type { ICampaign } from '@/types/campaign/Campaign';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { loadStarMap, starMap, type IStarMap } from '@/lib/starmap/starMap';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';

import { warNews, worldsChanged } from '../warNews';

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
  warNews(starMap(), on(date), campaign).map(({ text }) => text);

/** How many worlds the lines tell of. */
function worldsIn(lines: readonly string[]): number {
  return lines.reduce((sum, line) => {
    const counted = /^(?:Elsewhere,|And) ([\d,]+) /.exec(line);
    if (counted) return sum + Number(counted[1]?.replace(/,/g, ''));
    if (line.startsWith('Your ')) return sum + 1;
    const nearby = /^Nearby, (.*?) (?:pass|is|are|becomes?) /.exec(line)?.[1];
    return sum + (nearby ? nearby.split(/, | and /).length : 1);
  }, 0);
}

const LYRAN_TO_FC =
  'from the Lyran Commonwealth to the Federated Commonwealth Alliance';

beforeAll(loadStarMap);

it('tells the own world, then the near ones together, then the far ones', () => {
  expect(news('3040-01-19')).toEqual([
    `Your location, Galatea, passes ${LYRAN_TO_FC}.`,
    `Nearby, Syrma, Summer, Mizar, Zebebelgenubi and Skye pass ${LYRAN_TO_FC}.`,
    'Elsewhere, 1,035 worlds pass to the Federated Commonwealth Alliance: 520 from the Lyran Commonwealth, 506 from the Federated Suns and 9 from the Draconis Combine.',
    'And 2 more worlds change hands elsewhere.',
  ]);
});

it('gives a company with no change near it the far lines alone', () => {
  const lines = news('3040-01-19', company('luthien'));
  expect(lines).toHaveLength(2);
  expect(lines.every((line) => !line.startsWith('Nearby'))).toBe(true);
});

/** The days on which the most worlds change hands. */
const BUSY_DAYS = [
  '3015-03-15',
  '3034-03-13',
  '3040-01-19',
  '3050-09-30',
  '3057-09-18',
  '3057-11-01',
  '3067-04-20',
  '3072-02-01',
  '3103-03-13',
  '3135-10-01',
  '3152-06-01',
];

it.each(BUSY_DAYS)('counts every world of %s once', (date) => {
  const changes = starMap().ownerChangesOn(on(date)).length;
  expect(changes).toBeGreaterThan(20);
  for (const home of ['galatea', 'terra', 'luthien']) {
    expect(worldsIn(news(date, company(home, 'biloela', 'skye')))).toBe(
      changes,
    );
  }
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

it('names the near worlds in order of distance', () => {
  expect(news('3059-09-30', company('luthien'))).toContain(
    'Nearby, Jeronimo, Albiero and Savinsville pass from the Draconis Combine to Clan Smoke Jaguar.',
  );
});

it('has nothing to tell of a quiet day', () => {
  expect(news('3028-08-20')).toEqual([]);
});

it('puts a contract world far away before the near ones', () => {
  const lines = news('3040-01-19', company('galatea', 'biloela'));
  expect(lines[0]).toMatch(/^Your contract world, Biloela, passes /);
  expect(lines[1]).toMatch(/^Your location, Galatea, passes /);
  expect(lines[2]).toMatch(/^Nearby, /);
  expect(worldsIn(lines)).toBe(1043);
});

it('finds a contract world by the name a contract saves', () => {
  expect(news('3040-01-19', company('galatea', 'Biloela'))[0]).toMatch(
    /^Your contract world, Biloela, passes /,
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
    'Your location, Jeronimo, passes from the Draconis Combine to Clan Smoke Jaguar.',
  ],
  ['3075-09-15', 'aea', 'Your location, Aea, is abandoned.'],
  [
    '3049-08-17',
    'trelleborg',
    'Your location, Trelleborg, is settled by Clan Ghost Bear.',
  ],
  [
    '3059-09-15',
    'albiero',
    'Your location, Albiero, is disputed between Clan Smoke Jaguar and the Draconis Combine.',
  ],
  ['3081-11-30', 'aconcagua', 'Your location, Aconcagua, becomes independent.'],
  [
    '3049-08-17',
    'Erin',
    'Your location, Erin, passes from independence to Clan Jade Falcon.',
  ],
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

/** The news of hand-made changes, the company at the centre. */
const made = (...changes: Parameters<typeof mapOf>[0]) =>
  warNews(mapOf(changes), on('3040-01-01'), company('home')).map(
    ({ text }) => text,
  );

it('counts a world 120 light-years away as near', () => {
  expect(
    made(['Edge', 120, ['DC'], ['FS']], ['Past', 120.1, ['DC'], ['FS']]),
  ).toEqual([
    'Nearby, Edge passes from the DC to the FS.',
    'Elsewhere, Past passes from the DC to the FS.',
  ]);
});

it('shares a line between near worlds with the same change only', () => {
  expect(
    made(
      ['a', 1, ['DC'], ['DC', 'FS']],
      ['b', 2, ['DC'], ['ABN']],
      ['c', 3, ['DC'], ['DC', 'FS']],
      ['d', 4, ['ABN'], ['FS']],
      ['e', 5, ['DC'], ['ABN']],
    ),
  ).toEqual([
    'Nearby, a and c are disputed between the DC and the FS.',
    'Nearby, b and e are abandoned.',
    'Nearby, d is settled by the FS.',
  ]);
});

it('gives each other kind of far change one line', () => {
  expect(
    made(
      ['a', 500, ['DC'], ['DC', 'FS']],
      ['b', 500, ['DC'], ['LA', 'FS']],
      ['c', 500, ['DC'], ['ABN']],
      ['d', 500, ['FS'], ['ABN']],
      ['e', 500, ['DC'], ['IND']],
      ['f', 500, ['FS'], ['IND']],
      ['g', 500, ['ABN'], ['FS']],
      ['h', 500, ['UND'], ['DC']],
    ),
  ).toEqual([
    'Elsewhere, 2 worlds are abandoned.',
    'Elsewhere, 2 worlds are disputed.',
    'Elsewhere, 2 worlds are settled.',
    'Elsewhere, 2 worlds become independent.',
  ]);
});

it('counts a far world alone in its change with the rest', () => {
  expect(
    made(
      ['a', 500, ['DC'], ['FS']],
      ['b', 500, ['DC'], ['FS']],
      ['c', 500, ['LA'], ['FS']],
    ),
  ).toEqual([
    'Elsewhere, 2 worlds pass from the DC to the FS.',
    'And 1 more world changes hands elsewhere.',
  ]);
});

it('gives single worlds their lines where no change has more, five at most', () => {
  const lines = made(
    ...['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(
      (from, index): [string, number, string[], string[]] => [
        `w${index}`,
        500,
        [from],
        ['FS'],
      ],
    ),
  );
  expect(lines).toHaveLength(6);
  expect(lines[0]).toBe('Elsewhere, w0 passes from the A to the FS.');
  expect(lines[5]).toBe('And 2 more worlds change hands elsewhere.');
});

it('gives a realm whose name starts with "The" no second article', () => {
  expect(news('3130-12-02', company('terra')).join(' ')).toContain(
    'from The Protectorate to the Oriente Protectorate',
  );
});

it('names a far world that is alone in its kind, with the whole sentence', () => {
  expect(made(['Ko', 500, ['DC'], ['DC', 'FS']])).toEqual([
    'Elsewhere, Ko is disputed between the DC and the FS.',
  ]);
  expect(made(['Gaul', 500, ['ABN'], ['FS']])).toEqual([
    'Elsewhere, Gaul is settled by the FS.',
  ]);
});

it('says that a dispute goes on, apart from a new one', () => {
  expect(
    made(
      ['a', 1, ['DC', 'LA'], ['DC', 'FS']],
      ['b', 2, ['DC'], ['DC', 'FS']],
      ['c', 3, ['DC', 'LA'], ['DC', 'FS']],
      ['d', 500, ['DC', 'LA'], ['DC', 'FS']],
      ['e', 500, ['DC', 'LA'], ['LA', 'FS']],
      ['f', 500, ['DC'], ['LA', 'FS']],
      ['g', 500, ['LA'], ['LA', 'FS']],
    ),
  ).toEqual([
    'Nearby, a and c are still disputed between the DC and the FS.',
    'Nearby, b is disputed between the DC and the FS.',
    'Elsewhere, 2 worlds are disputed.',
    'Elsewhere, 2 worlds are still disputed.',
  ]);
});

it('says independents where they were one owner among several', () => {
  expect(made(['a', 1, ['IND', 'DC'], ['FS']])).toEqual([
    'Nearby, a passes from independents and the DC to the FS.',
  ]);
});

it.each([
  ["Morgraine's Valkyrate", "Morgraine's Valkyrate"],
  ['Nueva Castile', 'Nueva Castile'],
  ['Clan Protectorate', 'the Clan Protectorate'],
  ['All Clans', 'all Clans'],
])('puts %s in a sentence as "%s"', (realm, said) => {
  expect(made(['a', 1, ['DC'], [realm]])).toEqual([
    `Nearby, a passes from the DC to ${said}.`,
  ]);
});

it('does not put first the world of a finished or an unreadable contract', () => {
  const campaign = company('galatea', 'biloela', 'syrma');
  const [finished, inert] = Array.from(campaign.missions.values());
  campaign.missions.set('c0', { ...finished!, status: MissionStatus.SUCCESS });
  campaign.missions.set('c1', {
    ...inert!,
    lifecycleRulesVersion: 999,
  } as never);
  expect(news('3040-01-19', campaign)).toEqual(news('3040-01-19'));
});

it('takes the new owner out of those a world passes from', () => {
  expect(made(['a', 1, ['DC', 'FS'], ['FS']])).toEqual([
    'Nearby, a passes from the DC to the FS.',
  ]);
});

it('names realms in the same order however the map lists them', () => {
  expect(
    made(['a', 1, ['X'], ['LA', 'DC']], ['b', 2, ['X'], ['DC', 'LA']]),
  ).toEqual(['Nearby, a and b are disputed between the DC and the LA.']);
});

it('orders two worlds equally far away by their ids', () => {
  expect(made(['b', 10, ['DC'], ['FS']], ['a', 10, ['DC'], ['FS']])).toEqual([
    'Nearby, a and b pass from the DC to the FS.',
  ]);
});

it('says whom each line concerns', () => {
  const lines = warNews(
    starMap(),
    on('3040-01-19'),
    company('galatea', 'biloela'),
  );
  expect(lines.map(({ concerns }) => concerns)).toEqual([
    'you',
    'you',
    'near',
    'far',
    'far',
  ]);
});

it('counts all the worlds of a day, and those within 120 light-years', () => {
  const campaign = company('galatea');
  expect(worldsChanged(starMap(), on('3040-01-19'), campaign)).toEqual({
    all: 1043,
    near: 123,
  });
  expect(worldsChanged(starMap(), on('3030-01-14'), campaign)).toEqual({
    all: 1,
    near: 0,
  });
});

it('keeps the single sentence for one source, and counts large numbers', () => {
  const many = (from: string, count: number) =>
    Array.from(
      { length: count },
      (_, index): [string, number, string[], string[]] => [
        `${from}${index}`,
        500,
        [from],
        ['FS'],
      ],
    );
  expect(made(...many('DC', 1200))).toEqual([
    'Elsewhere, 1,200 worlds pass from the DC to the FS.',
  ]);
  expect(made(...many('DC', 2), ...many('LA', 3))).toEqual([
    'Elsewhere, 5 worlds pass to the FS: 3 from the LA and 2 from the DC.',
  ]);
});
