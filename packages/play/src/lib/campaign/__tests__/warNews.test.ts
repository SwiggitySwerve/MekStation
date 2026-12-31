import type { ICampaign } from '@/types/campaign/Campaign';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { loadStarMap, starMap, type IStarMap } from '@/lib/starmap/starMap';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';

import {
  arrivalWarNews,
  type IWarNewsLine,
  warNews,
  worldsChanged,
} from '../warNews';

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
  } as Pick<ICampaign, 'arrivesOn' | 'currentSystemId' | 'missions'>;
}

const news = (date: string, campaign = company('galatea')) =>
  warNews(starMap(), on(date), campaign).map(({ text }) => text);

/** How many worlds the lines tell of. */
function worldsIn(lines: readonly string[]): number {
  return lines.reduce((sum, line) => {
    const counted = /^(?:Elsewhere,|And) ([\d,]+) /.exec(line);
    if (counted) return sum + Number(counted[1]?.replace(/,/g, ''));
    if (line.startsWith('Your ')) return sum + 1;
    const more = /^([\d,]+) more nearby /.exec(line);
    if (more) return sum + Number(more[1]?.replace(/,/g, ''));
    const nearby = /^Nearby, (.*?) (?:pass|is|are|becomes?) /.exec(line)?.[1];
    return sum + (nearby ? nearby.split(/, | and /).length : 1);
  }, 0);
}

const LYRAN_TO_FC =
  'from the Lyran Commonwealth to the Federated Commonwealth Alliance';

beforeAll(loadStarMap);

it('tells the own world, then the near ones together, then the far ones', () => {
  const lines = news('3040-01-19');
  expect(lines.slice(0, 3)).toEqual([
    `Your location, Galatea, passes ${LYRAN_TO_FC}.`,
    `Nearby, Syrma, Summer, Mizar, Zebebelgenubi and Skye pass ${LYRAN_TO_FC}.`,
    '117 more nearby worlds change hands.',
  ]);
  // Nothing within 120 light-years is counted as elsewhere.
  expect(worldsIn(lines.slice(3))).toBe(920);
  expect(lines[3]).toMatch(
    /^Elsewhere, [\d,]+ worlds pass to the Federated Commonwealth Alliance: /,
  );
});

it('gives a company with no change near it the far lines alone', () => {
  const lines = news('3040-01-19', company('luthien'));
  expect(lines).toEqual([
    'Elsewhere, 1,043 worlds pass to the Federated Commonwealth Alliance: 526 from the Lyran Commonwealth, 506 from the Federated Suns, 9 from the Draconis Combine and 2 disputed.',
  ]);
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
    // Erin was renamed in 2786; the company's saved "Erin" still finds it.
    "Your location, Von Strang's World, passes from independence to Clan Jade Falcon.",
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
      ['c', 500, ['DC'], ['LA']],
    ),
  ).toEqual([
    'Elsewhere, 2 worlds pass from the DC to the FS.',
    'And 1 more world changes hands elsewhere.',
  ]);
});

it('gives single worlds their lines where no change has more, five at most', () => {
  const lines = made(
    ...['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(
      (to, index): [string, number, string[], string[]] => [
        `w${index}`,
        500,
        ['DC'],
        [to],
      ],
    ),
  );
  expect(lines).toHaveLength(6);
  expect(lines[0]).toBe('Elsewhere, w0 passes from the DC to the A.');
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
    'near',
    'far',
  ]);
});

it('counts the worlds of a day as own, nearby and distant', () => {
  const at = (date: string, home: string) =>
    worldsChanged(starMap(), on(date), company(home));
  expect(at('3040-01-19', 'galatea')).toEqual({
    own: 'location',
    near: 122,
    distant: 920,
  });
  expect(at('3030-01-14', 'galatea')).toEqual({ near: 0, distant: 1 });
});

/** A company on its way, to arrive after the day of the news. */
const travelling = (system: string, arrivesOn: string) => ({
  ...company(system),
  arrivesOn: `${arrivesOn}T00:00:00.000Z`,
});

it('calls the world a journey goes to the destination', () => {
  const onTheWay = travelling('galatea', '3040-02-01');
  expect(news('3040-01-19', onTheWay)[0]).toMatch(
    /^Your destination, Galatea, passes /,
  );
  expect(worldsChanged(starMap(), on('3040-01-19'), onTheWay).own).toBe(
    'destination',
  );
  // The day it lands it is there.
  expect(news('3040-01-19', travelling('galatea', '3040-01-19'))[0]).toMatch(
    /^Your location, /,
  );
});

it('calls a contract world that is also the own world the own world, once', () => {
  const lines = news('3040-01-19', company('galatea', 'galatea'));
  expect(lines.filter((line) => line.startsWith('Your '))).toEqual([
    `Your location, Galatea, passes ${LYRAN_TO_FC}.`,
  ]);
});

/** Lines of one day, read back into the numbers its closed row gives. */
function read(lines: readonly IWarNewsLine[]) {
  const sum = (concerns: IWarNewsLine['concerns']): number =>
    worldsIn(
      lines
        .filter((line) => line.concerns === concerns)
        .map(({ text }) => text),
    );
  return { own: sum('you'), near: sum('near'), distant: sum('far') };
}

it('gives every day the numbers its lines add up to', () => {
  let days = 0;
  const wrong: string[] = [];
  for (
    let at = Date.UTC(2750, 0, 1);
    at <= Date.UTC(3152, 11, 31);
    at += 86_400_000
  ) {
    const date = new Date(at);
    const all = starMap().ownerChangesOn(date).length;
    if (!all) continue;
    days += 1;
    for (const home of ['galatea', 'terra', 'luthien']) {
      const campaign = company(home);
      const row = worldsChanged(starMap(), date, campaign);
      const opened = read(warNews(starMap(), date, campaign));
      const own = row.own ? 1 : 0;
      if (
        opened.own !== own ||
        opened.near !== row.near ||
        opened.distant !== row.distant ||
        own + row.near + row.distant !== all
      )
        wrong.push(`${date.toISOString().slice(0, 10)} ${home}`);
    }
  }
  expect(days).toBeGreaterThan(4000);
  expect(wrong).toEqual([]);
}, 120_000);

/** `count` distant worlds that pass from `from` to `to`. */
const many = (from: string[], count: number, to = 'FS') =>
  Array.from(
    { length: count },
    (_, index): [string, number, string[], string[]] => [
      `${from.join('')}${to}${index}`,
      500,
      from,
      [to],
    ],
  );

it('keeps the single sentence for one source, and counts large numbers', () => {
  expect(made(...many(['DC'], 1200))).toEqual([
    'Elsewhere, 1,200 worlds pass from the DC to the FS.',
  ]);
});

it('counts every world that passes to a realm in its number', () => {
  // A source of one world too, and the disputed pairs together.
  expect(
    made(
      ...many(['DC'], 2),
      ...many(['LA'], 3),
      ...many(['CC'], 1),
      ...many(['DC', 'LA'], 1),
      ...many(['DC', 'CC'], 1),
    ),
  ).toEqual([
    'Elsewhere, 8 worlds pass to the FS: 3 from the LA, 2 from the DC, 1 from the CC and 2 disputed.',
  ]);
});

it('words worlds that all were disputed without a source', () => {
  expect(made(...many(['DC', 'LA'], 2), ...many(['DC', 'CC'], 1))).toEqual([
    'Elsewhere, 3 disputed worlds pass to the FS.',
  ]);
});

it('counts the near worlds beyond the five named', () => {
  const near = (count: number) =>
    made(
      ...Array.from(
        { length: count },
        (_, index): [string, number, string[], string[]] => [
          `w${index}`,
          index + 1,
          ['DC'],
          ['FS'],
        ],
      ),
    ).slice(1);
  expect(near(5)).toEqual([]);
  expect(near(6)).toEqual(['1 more nearby world changes hands.']);
  expect(near(7)).toEqual(['2 more nearby worlds change hands.']);
});

const arrival = (system: string, departed: string, arrived: string) =>
  arrivalWarNews(starMap(), system, on(departed), on(arrived));

it.each([
  [
    'galatea',
    '3040-01-18',
    '3040-02-23',
    `While you travelled, Galatea passed ${LYRAN_TO_FC}.`,
  ],
  // Capellan at departure, Federated Suns on the way, Lyran on arrival.
  [
    'achernar',
    '3030-11-01',
    '3031-01-15',
    'While you travelled, Achernar passed from the Capellan Confederation to the Lyran Commonwealth.',
  ],
  // Lost to the Free Worlds rebels on 15 October and won back on 3 November.
  ['abadan', '3014-10-01', '3014-11-10', undefined],
  // Left the day the world changed, so it was already known.
  ['galatea', '3040-01-19', '3040-02-23', undefined],
  ['luthien', '3040-01-18', '3040-02-23', undefined],
])(
  'tells of %s, left %s and reached %s, only what differs',
  (system, departed, arrived, line) => {
    expect(arrival(system, departed, arrived)).toBe(line);
  },
);

it('has the company in Abadan changing hands between those dates', () => {
  expect(arrival('abadan', '3014-10-01', '3014-10-20')).toMatch(
    /^While you travelled, Abadan passed from /,
  );
});
