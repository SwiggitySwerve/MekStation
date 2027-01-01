import { climateFactsOf } from '../climateFacts';
import file from '../seed/star-map.json';
import { isStarMapLoaded, loadStarMap, starMap } from '../starMap';

const RANGE = 30;
const on = (date: string): Date => new Date(`${date}T00:00:00.000Z`);
const in3025 = on('3025-01-01');

/** Ids and names of the first map; campaigns and contracts are saved with them. */
const FIRST_MAP: Readonly<Record<string, string>> = {
  terra: 'Terra',
  tharkad: 'Tharkad',
  'new-avalon': 'New Avalon',
  sian: 'Sian',
  luthien: 'Luthien',
  atreus: 'Atreus',
  taurus: 'Taurus',
  canopus: 'Canopus',
  'alpha-coronis': 'Alpha Coronis',
  hindmarsh: 'Hindmarsh',
  'hesperus-ii': 'Hesperus II',
  'solaris-vii': 'Solaris VII',
  outreach: 'Outreach',
  galax: 'Galax',
  tikonov: 'Tikonov',
  robinson: 'Robinson',
  coventry: 'Coventry',
  galatea: 'Galatea',
  northwind: 'Northwind',
  skye: 'Skye',
  tukayyid: 'Tukayyid',
  'strana-mechty': 'Strana Mechty',
  huntress: 'Huntress',
  'arc-royal': 'Arc-Royal',
  tamar: 'Tamar',
  'black-brian': 'Black Brian',
  dieron: 'Dieron',
  'kentares-iv': 'Kentares IV',
  benjamin: 'Benjamin',
  pesht: 'Pesht',
  tamarind: 'Tamarind',
  andurien: 'Andurien',
  capella: 'Capella',
  'st-ives': 'St. Ives',
  donegal: 'Donegal',
  quentin: 'Quentin',
  kathil: 'Kathil',
  'marik-system': 'Marik',
  rasalhague: 'Rasalhague',
  gibson: 'Gibson',
};

it('answers only once it is loaded', async () => {
  expect(isStarMapLoaded()).toBe(false);
  expect(() => starMap()).toThrow('not loaded');
  expect(await loadStarMap()).toBe(starMap());
});

describe('the star map', () => {
  beforeAll(loadStarMap);

  it.each(Object.entries(FIRST_MAP))(
    'keeps %s of the first map, with a way out of it',
    (id, name) => {
      expect(starMap().findSystem(id, in3025)?.name).toBe(name);
      expect(starMap().resolveId(name)).toBe(id);
      expect(starMap().resolveId(id)).toBe(id);
      // The company may stand there: it can leave within one travel order.
      if (id !== 'terra') {
        expect(
          starMap().jumpsBetween(id, 'terra', RANGE, in3025),
        ).toBeLessThanOrEqual(100);
      }
    },
  );

  it('does not offer the two systems no source has', () => {
    const ids = new Set(
      starMap()
        .systemsOn(in3025)
        .map(({ id }) => id),
    );
    expect(ids.has('terra')).toBe(true);
    for (const id of ['alpha-coronis', 'black-brian']) {
      expect(ids.has(id)).toBe(false);
      expect(
        starMap().jumpsBetween('terra', id, RANGE, in3025),
      ).toBeUndefined();
    }
  });

  it('keeps the same systems while the calendar moves within an unchanged map', () => {
    const map = starMap();
    const before = map.systemsOn(on('3025-07-04'));
    expect(map.systemsOn(on('3025-07-05'))).toBe(before);
    expect(map.systemsOn(on('3025-07-31'))).toBe(before);
    expect(map.systemsOn(on('3025-07-04'))).toBe(before);
  });

  it.each([
    ['owner', 'itrom', '3025-07-31', '3025-08-01'],
    ['population', 'oscar', '3030-06-02', '3030-06-03'],
  ])(
    'refreshes the %s in both directions when only that fact changes',
    (_, id, start, end) => {
      const map = starMap();
      const original = map.findSystem(id, on(start));
      const changed = map.findSystem(id, on(end));
      expect(original).toBeDefined();
      expect(changed).toBeDefined();
      expect(original).not.toEqual(changed);
      const shown = (date: string) =>
        map.systemsOn(on(date)).find((system) => system.id === id);
      expect(shown(start)).toEqual(original);
      expect(shown(end)).toEqual(changed);
      expect(shown(start)).toEqual(original);
    },
  );

  it.each([
    ['tharkad', '3057-12-31', '3058-01-01'],
    ['orestes', '3051-12-31', '3052-01-01'],
  ])('refreshes the name or capital in a new year at %s', (id, start, end) => {
    const map = starMap();
    const previous = map.findSystem(id, on(start));
    const next = map.findSystem(id, on(end));
    expect(next).not.toEqual(previous);
    const shown = (date: string) =>
      map.systemsOn(on(date)).find((system) => system.id === id);
    expect(shown(start)).toEqual(previous);
    expect(shown(end)).toEqual(next);
    expect(shown(start)).toEqual(previous);
  });

  it('does not reuse valid systems for an invalid date or vice versa', () => {
    const map = starMap();
    const known = map.systemsOn(in3025);
    expect(map.systemsOn(new Date(Number.NaN))).toEqual([]);
    expect(map.systemsOn(in3025)).toEqual(known);
  });

  it('shows thousands of systems, each once', () => {
    const systems = starMap().systemsOn(in3025);
    expect(systems.length).toBeGreaterThan(3000);
    expect(new Set(systems.map(({ id }) => id)).size).toBe(systems.length);
    expect(new Set(systems.map(({ name }) => name)).size).toBe(systems.length);
  });

  it.each([
    ['3025-01-01', 'Lyran Commonwealth', false],
    ['3060-01-01', 'Clan Wolf', true],
  ])('has the owner of Tamar on %s', (date, faction, isClan) => {
    expect(starMap().findSystem('tamar', on(date))).toMatchObject({
      faction,
      isClan,
    });
  });

  it('knows the capitals of the realms', () => {
    const capitals = starMap()
      .systemsOn(in3025)
      .filter(({ isCapital }) => isCapital)
      .map(({ id }) => id);
    expect(capitals).toEqual(
      expect.arrayContaining([
        'new-avalon',
        'tharkad',
        'luthien',
        'atreus',
        'sian',
        'terra',
        'taurus',
        'canopus',
      ]),
    );
    expect(capitals).not.toContain('new-samarkand');
  });

  it('draws the Periphery below and the Federated Suns to the right', () => {
    const { position } = starMap().findSystem('taurus', in3025)!;
    expect(position.x).toBeCloseTo(191.381);
    expect(position.y).toBeCloseTo(391.003);
  });

  it('knows the gravity and the ratings of a planet', () => {
    const facts = starMap().planetOn('tharkad', in3025);
    expect(facts.gravity).toEqual(expect.any(Number));
    expect(facts.ratings).toEqual({ tech: 'B', industry: 'B', output: 'B' });
    // B-B-C-B-C in the source: materials third, farming last.
    expect([facts.materials, facts.farming]).toEqual(['C', 'C']);
  });

  it('takes no air as recorded where the source has no planet', () => {
    const without = file.worlds
      .filter((row) => row.length < 12)
      .map(([id]) => id as string);
    expect(without).toHaveLength(3);
    expect(without).toEqual(
      expect.arrayContaining(['alpha-coronis', 'black-brian']),
    );
    for (const id of without) {
      expect(starMap().planetOn(id, in3025)).toMatchObject({
        airUnrecorded: true,
      });
      expect(climateFactsOf(id, in3025).airUnrecorded).toBe(true);
    }
  });

  it('has temperature, water and life of nearly every world', () => {
    const worlds = file.worlds
      .map((row) => starMap().planetOn(row[0] as string, in3025))
      // The retired worlds and the one without a main planet have no kind.
      .filter(({ kind }) => kind !== undefined);
    const count = (has: (facts: (typeof worlds)[number]) => boolean) =>
      worlds.filter(has).length;
    expect(worlds).toHaveLength(3185);
    expect(count((f) => f.celsius !== undefined && f.water !== undefined)).toBe(
      3175,
    );
    expect(count((f) => f.celsius === undefined)).toBe(7);
    expect(count((f) => f.life === undefined)).toBe(12);
  });

  it('says which facts a book publishes', () => {
    const galatea = starMap().planetOn('galatea', in3025);
    expect(galatea).toMatchObject({
      celsius: 55,
      water: 35,
      life: 'mammals',
      kind: 'terrestrial',
    });
    expect(galatea.unpublished).toBeUndefined();
    expect(starMap().planetOn('aalzorg', in3025)).toMatchObject({
      celsius: 31,
      water: 37,
      pressure: 'thin',
      unpublished: ['gravity', 'pressure', 'taint', 'celsius', 'water', 'life'],
    });
  });

  it('says so of ordinary air no book publishes, which has no value', () => {
    const facts = file.worlds.map((row) =>
      starMap().planetOn(row[0] as string, in3025),
    );
    const marked = (fact: 'pressure' | 'taint') =>
      facts.filter(
        (f) => f[fact] === undefined && f.unpublished?.includes(fact),
      ).length;
    // 1,354 and 2,556 record standard pressure and untainted air (one has no
    // taint on file). The 3 with no air on file carry no mark.
    expect([marked('pressure'), marked('taint')]).toEqual([1354, 2557]);
  });

  it('tells the raw materials from the farming rating', () => {
    expect(starMap().planetOn('galatea', in3025)).toMatchObject({
      materials: 'C',
      farming: 'D',
    });
  });

  it('records no temperature as nothing, and as -100 for battles', () => {
    const trelleborg = starMap().planetOn('trelleborg', in3025);
    expect(trelleborg).toMatchObject({ temperature: -100 });
    expect(trelleborg).not.toHaveProperty('celsius');
    // A fact without a value is not called unpublished, pressure and taint aside.
    expect(trelleborg.unpublished).toEqual(['gravity', 'pressure', 'taint']);
    expect(trelleborg).not.toHaveProperty('water');
    expect(trelleborg).not.toHaveProperty('life');
  });

  it('gives the climate step the facts of a world on a day', () => {
    // Thin, toxic and hot; industry and output differ.
    expect(climateFactsOf('ankaa', in3025)).toEqual({
      id: 'ankaa',
      gravity: 0.7,
      pressure: 'thin',
      taint: 'toxic_poison',
      celsius: 65,
      water: 5,
      life: 'microbes',
      kind: 'terrestrial',
      population: 3_800_000_000,
      industry: 'B',
      farming: 'C',
    });
    // 0 °C and no water are facts, not gaps.
    expect(climateFactsOf('dark-nebula', in3025)).toEqual({
      id: 'dark-nebula',
      gravity: 0.01,
      pressure: 'vacuum',
      celsius: 0,
      water: 0,
      life: 'none',
      kind: 'belt',
      population: 0,
      industry: 'F',
      farming: 'F',
      unpublished: ['taint'],
    });
    expect(climateFactsOf('aalzorg', in3025).unpublished).toContain('celsius');
    expect(climateFactsOf('trelleborg', in3025)).not.toHaveProperty('celsius');
    expect(climateFactsOf('no-such-system', in3025)).toEqual({
      id: 'no-such-system',
    });
    // Air nobody recorded is not the standard air an absent pressure means.
    expect(climateFactsOf('salonika', in3025).airUnrecorded).toBe(true);
    expect(climateFactsOf('terra', in3025)).not.toHaveProperty('airUnrecorded');
  });

  it('knows the air of a planet, and names none that is standard', () => {
    // Terra has a body and ordinary air, which the file writes as 0.
    expect(starMap().planetOn('terra', in3025).celsius).toEqual(
      expect.any(Number),
    );
    const airOn = (id: string) => {
      const { pressure, taint, temperature } = starMap().planetOn(id, in3025);
      return [pressure, taint, temperature];
    };
    expect(airOn('dark-nebula')).toEqual(['vacuum', undefined, undefined]);
    expect(airOn('aalzorg')).toEqual(['thin', undefined, undefined]);
    expect(airOn('bremen-hl')).toEqual([undefined, 'toxic_poison', undefined]);
    expect(airOn('altair')).toEqual([undefined, 'tainted_poison', 57]);
    expect(airOn('hesperus-ii')).toEqual([undefined, undefined, 85]);
    expect(airOn('terra')).toEqual([undefined, undefined, undefined]);
  });
});

describe('a route', () => {
  beforeAll(loadStarMap);

  it('goes by real systems, none further than one jump apart', () => {
    const route = starMap().routeBetween('terra', 'luthien', RANGE, in3025)!;
    const names = route.map(({ name }) => name);
    expect(names[0]).toBe('Terra');
    expect(names.at(-1)).toBe('Luthien');
    for (const name of names) expect(starMap().resolveId(name)).toBeDefined();
    route.slice(1).forEach(({ position }, index) => {
      const from = route[index].position;
      expect(
        Math.hypot(position.x - from.x, position.y - from.y),
      ).toBeLessThanOrEqual(RANGE);
    });
    expect(starMap().jumpsBetween('terra', 'luthien', RANGE, in3025)).toBe(
      route.length - 1,
    );
  });

  it('is one jump between neighbours and none to where you are', () => {
    expect(starMap().jumpsBetween('terra', 'dieron', RANGE, in3025)).toBe(1);
    expect(starMap().jumpsBetween('terra', 'terra', RANGE, in3025)).toBe(0);
    expect(
      starMap().jumpsBetween('terra', 'no-such-system', RANGE, in3025),
    ).toBeUndefined();
  });
});

describe('how long a system has stood empty', () => {
  beforeAll(loadStarMap);

  const since = (id: string, date: string): number | undefined =>
    starMap().abandonedSince(id, on(date));

  it.each([
    // Aalzorg's people left on 19 April 2794.
    ['aalzorg', '3025-01-01', 2794],
    ['aalzorg', '2794-04-18', undefined],
    ['aalzorg', '2794-04-19', 2794],
    // Salonika was abandoned twice; only the run in force counts.
    ['salonika', '3055-01-01', undefined],
    ['salonika', '3062-07-01', 3062],
    ['salonika', '3070-01-01', undefined],
    ['salonika', '3080-01-01', 3075],
    // Nobody has discovered Trelleborg; Galatea has an owner.
    ['trelleborg', '3025-01-01', undefined],
    ['galatea', '3025-01-01', undefined],
    ['no-such-system', '3025-01-01', undefined],
  ])('%s on %s: %s', (id, date, year) => {
    expect(since(id, date)).toBe(year);
  });
});

describe('the changes of owner on a day', () => {
  beforeAll(loadStarMap);

  it('gives the owners before and after', () => {
    const [change] = starMap()
      .ownerChangesOn(on('3081-11-30'))
      .filter(({ after }) => after.id === 'aconcagua');
    expect(change?.before.factionCodes).not.toEqual(['IND']);
    expect(change?.after.factionCodes).toEqual(['IND']);
  });

  it('counts the worlds of 19 January 3040', () => {
    expect(starMap().ownerChangesOn(on('3040-01-19'))).toHaveLength(1043);
  });

  it('leaves out the yearly list and entries that restate an owner', () => {
    expect(starMap().ownerChangesOn(on('3059-12-31'))).toEqual([]);
    expect(
      starMap()
        .ownerChangesOn(on('3059-03-31'))
        .map(({ after }) => after.id),
    ).not.toContain('australia');
  });

  const changed = (date: string) =>
    starMap()
      .ownerChangesOn(on(date))
      .map(({ after }) => after.id);

  it.each([
    ['3028-12-24', 'gaul'],
    ['2891-07-03', 'falsterbo-hl'],
    ['3095-08-14', 'aurigae'],
  ])('has no news on %s of %s, whose owners stay', (date, id) => {
    expect(changed(date)).not.toContain(id);
  });

  it.each([
    ['3083-01-06', 'dneiper'],
    ['3083-03-19', 'lushann'],
    ['3083-03-19', 'trimaldix'],
    ['3083-04-01', 'crestoblus'],
    ['3083-05-27', 'crestoblus'],
  ])(
    'has no news on %s of %s, whose owner only takes a new code',
    (date, id) => {
      expect(changed(date)).not.toContain(id);
    },
  );

  it.each([
    ['3030-01-18', 'skokie'],
    ['3130-03-14', 'marduk'],
    ['3012-03-15', 'elidere-iv'],
  ])(
    'tells on %s of %s, long after the yearly entry it repeats',
    (date, id) => {
      expect(changed(date)).toContain(id);
    },
  );

  it('names the owner before as of the day before', () => {
    const [change] = starMap()
      .ownerChangesOn(on('3080-01-01'))
      .filter(({ after }) => after.id === 'waystation-531');
    expect(change?.before.faction).toBe('Clan Goliath Scorpion');
  });
});
