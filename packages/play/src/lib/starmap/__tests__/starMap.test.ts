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
    expect(starMap().planetOn('tharkad', in3025)).toEqual({
      gravity: expect.any(Number),
      ratings: { tech: 'B', industry: 'B', output: 'B' },
    });
    expect(starMap().planetOn('alpha-coronis', in3025)).toEqual({});
  });

  it('knows the air of a planet, and names none that is standard', () => {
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
