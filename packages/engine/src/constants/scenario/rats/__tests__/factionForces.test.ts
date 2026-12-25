/** Reading the faction forces, and facts the committed file has to keep. */
import fs from 'node:fs';
import path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { airDoom } from '@/engine/adapters/CompendiumAdapter.air';
import { UnitTypeCategory } from '@/types/scenario';

import {
  createFactionForces,
  factionForceEntries,
  factionAircraftEntries,
  factionVehicleEntries,
  isFactionForcesLoaded,
  loadFactionForces,
  loadRatedForces,
  loadAircraftForces,
  loadVehicleForces,
} from '../factionForces';
import { encodeShare, type IFactionForcesFile } from '../factionForcesFile';
import troopSpace from '../seed/troop-space.json';

const BATTLEMECHS = path.resolve(
  process.cwd(),
  'public/data/units/battlemechs',
);
const COMMITTED = ['faction-forces.json', 'faction-forces-rated.json'].map(
  (name) =>
    JSON.parse(
      fs.readFileSync(path.join(__dirname, '../seed', name), 'utf8'),
    ) as Pick<IFactionForcesFile, 'designs'>,
);

const catalog = new Map(
  (
    JSON.parse(
      fs.readFileSync(path.join(BATTLEMECHS, 'index.json'), 'utf8'),
    ) as { units: { id: string; techBase: string; path: string }[] }
  ).units.map((unit) => [unit.id, unit]),
);

const table = (code: string, year: number) => {
  const entries = factionForceEntries(code, year);
  const total = entries.reduce((sum, { weight }) => sum + weight, 0);
  const share = (is: (entry: (typeof entries)[number]) => boolean): number =>
    entries.filter(is).reduce((sum, { weight }) => sum + weight, 0) / total;
  return { entries, total, share };
};

it('runs in a straight line between data years and holds the ends', () => {
  const small = createFactionForces({
    notice: [],
    source: {},
    years: [3000, 3010],
    designs: [
      ['old', 'Old', 'A', 50, 1000, 2900],
      ['new', 'New', 'B', 50, 1000, 3006],
    ],
    factions: {
      PP: [
        [0, 0, encodeShare(10) + encodeShare(50)],
        [1, 0, encodeShare(10) + encodeShare(10)],
      ],
      TWIN: 'PP',
    },
  });
  const weights = (code: string, year: number): Record<string, number> =>
    Object.fromEntries(
      small
        .entries(code, year)
        .map(({ sourceUnitId, weight }) => [
          sourceUnitId,
          Math.round(weight / 10),
        ]),
    );
  expect(weights('PP', 2990)).toEqual({ old: 1 });
  expect(weights('PP', 3005)).toEqual({ old: 3 });
  expect(weights('PP', 3006)).toEqual({ old: 4, new: 1 });
  expect(weights('PP', 3050)).toEqual({ old: 5, new: 1 });
  expect(weights('TWIN', 3050)).toEqual(weights('PP', 3050));
  expect(weights('PP.DRR', 3050)).toEqual(weights('PP', 3050));
  expect(small.entries('NOBODY', 3000)).toEqual([]);
});

it('takes a rated table where one differs, else the ordinary one', () => {
  const file = { notice: [], source: {}, years: [3000] };
  const of = (...ids: string[]) => ({
    ...file,
    designs: ids.map((id) => [id, id, '', 50, 1000, 2900] as const),
  });
  const one = (design: number) => [[design, 0, encodeShare(10)]] as const;
  const forces = createFactionForces(
    { ...of('plain', 'guard'), factions: { PP: one(0), 'PP.G': one(1) } },
    { ...of('poor', 'fine'), ratings: [{ PP: one(0) }, {}, { PP: one(1) }] },
  );
  const met = (code: string, rating?: number) =>
    forces.entries(code, 3000, rating).map((e) => e.sourceUnitId);
  expect([undefined, 0, 1, 2, 5].map((rating) => met('PP', rating))).toEqual([
    ['plain'],
    ['poor'],
    ['plain'],
    ['fine'],
    ['fine'],
  ]);
  // The command's own table counts before its faction's rated one.
  expect(met('PP.G', 0)).toEqual(['guard']);
  expect(met('PP.X', 0)).toEqual(['poor']);
});

describe('the committed file', () => {
  beforeAll(async () => {
    expect(isFactionForcesLoaded()).toBe(false);
    expect(() => factionForceEntries('DC', 3025)).toThrow('not loaded');
    await loadFactionForces();
    expect(() => factionForceEntries('DC', 3025, 0)).toThrow('not loaded');
    await loadRatedForces();
  });

  it('arms a better rated Kurita of 3052 with more advanced designs', () => {
    // Star League and Clan technology comes back to the best units first.
    const modern = (rating: number): number => {
      const entries = factionForceEntries('DC', 3052, rating);
      const weight = (from: number): number =>
        entries
          .filter(({ introductionYear }) => (introductionYear ?? 0) >= from)
          .reduce((sum, entry) => sum + entry.weight, 0);
      return weight(3040) / weight(0);
    };
    expect(modern(0)).toBeLessThan(modern(2));
    expect(modern(2)).toBeLessThan(modern(4));
    expect(factionForceEntries('DC', 3052, 2)).toEqual(
      factionForceEntries('DC', 3052),
    );
  });

  it('gives Kurita of 3025 Dragons and no Clan or later design', () => {
    const { entries } = table('DC', 3025);
    expect(entries.map(({ chassis }) => chassis)).toContain('Dragon');
    expect(
      entries.filter(
        ({ sourceUnitId, introductionYear }) =>
          (introductionYear ?? 0) > 3025 ||
          catalog.get(sourceUnitId)?.techBase !== 'INNER_SPHERE',
      ),
    ).toEqual([]);
  });

  it('gives Clan Wolf of 3052 mostly Clan designs', () => {
    const { share } = table('CW', 3052);
    expect(
      share(
        ({ sourceUnitId }) => catalog.get(sourceUnitId)?.techBase === 'CLAN',
      ),
    ).toBeGreaterThan(0.6);
  });

  it('gives Word of Blake of 3070 nothing from later, and no Celestial', () => {
    const { entries } = table('WOB', 3070);
    expect(entries.length).toBeGreaterThan(30);
    // The data zero the Celestials for WOB; only its Shadow Divisions
    // (WOB.SD), which hold no system, field them.
    expect(
      entries.filter(
        ({ chassis, introductionYear }) =>
          (introductionYear ?? 0) > 3070 ||
          /^(Archangel|Deva|Grigori|Malak|Preta|Seraph)$/.test(chassis),
      ),
    ).toEqual([]);
  });

  it.each(['FWL', 'CC', 'CS', 'MERC'])(
    'gives %s a varied table in 3050',
    (code) => {
      const { entries, total } = table(code, 3050);
      expect(entries.length).toBeGreaterThanOrEqual(30);
      // Rounding and dropped rarities leave the shares near 100.
      expect(total).toBeGreaterThan(85);
      expect(total).toBeLessThan(115);
    },
  );

  it('gives vehicles that move, fight and were built, to nearly everyone', async () => {
    expect(() => factionVehicleEntries('DC', 3025)).toThrow('not loaded');
    await loadVehicleForces();
    const chassis = factionVehicleEntries('DC', 3025).map((e) => e.chassis);
    expect(chassis).toContain('Bulldog Medium Tank');
    expect(chassis).toContain('Warrior Attack Helicopter');
    for (const [code, year] of [
      ['DC', 3025],
      ['PIR', 3025],
      ['CHH', 3052],
      ['MERC', 3140],
    ] as const) {
      const entries = factionVehicleEntries(code, year, 2);
      expect(entries.length).toBeGreaterThan(20);
      expect(
        entries.filter(
          ({ unitType, bv, introductionYear }) =>
            unitType !== UnitTypeCategory.Vehicle ||
            bv <= 0 ||
            (introductionYear ?? 0) > year,
        ),
      ).toEqual([]);
    }
  });

  it('gives aerospace fighters, and nothing else that flies', async () => {
    expect(() => factionAircraftEntries('DC', 3025)).toThrow('not loaded');
    await loadAircraftForces();
    const chassis = factionAircraftEntries('DC', 3025).map((e) => e.chassis);
    expect(chassis).toContain('Sabre');
    for (const [code, year] of [
      ['DC', 3025],
      ['PIR', 3025],
      ['CJF', 3052],
      ['MERC', 3140],
    ] as const) {
      const entries = factionAircraftEntries(code, year, 2);
      expect(entries.length).toBeGreaterThan(10);
      expect(
        entries.filter(
          ({ sourceUnitId, unitType, bv, introductionYear }) =>
            !sourceUnitId.startsWith('aerospace:') ||
            unitType !== UnitTypeCategory.Aerospace ||
            bv <= 0 ||
            (introductionYear ?? 0) > year,
        ),
      ).toEqual([]);
    }
  });

  it('gives the troops a vehicle carries, with their weight and value', async () => {
    await loadVehicleForces();
    const troops = (
      kind: 'infantry' | 'battleArmor',
      code: string,
      year: number,
    ) => factionVehicleEntries(code, year, 2, kind);
    const kurita = troops('infantry', 'DC', 3028);
    expect(kurita.map(({ designation }) => designation)).toContain(
      'Foot Platoon (DCMS) (Rifle 2620+)',
    );
    // Nobody in the Inner Sphere has battle armor yet; the Clans do.
    expect(troops('battleArmor', 'DC', 3028)).toEqual([]);
    const wolf = troops('battleArmor', 'CW', 3052);
    expect(wolf.map(({ chassis }) => chassis)).toContain(
      'Elemental Battle Armor',
    );
    const most = Math.max(...Object.values(troopSpace.vehicles).flat());
    expect(
      [...kurita, ...wolf].filter(
        ({ bv, tonnage }) => bv <= 0 || tonnage <= 0 || tonnage > most,
      ),
    ).toEqual([]);
  });

  it('names only units of the catalog', () => {
    for (const { designs } of COMMITTED)
      expect(designs.filter(([id]) => !catalog.has(id))).toEqual([]);
  });

  it('marks exactly the designs that die without air', () => {
    const dies = (id: string): boolean =>
      airDoom(
        JSON.parse(
          fs.readFileSync(
            path.join(BATTLEMECHS, catalog.get(id)!.path),
            'utf8',
          ),
        ) as IFullUnit,
      ).vacuumDoom !== undefined;
    for (const { designs } of COMMITTED) {
      const marked = designs.filter((row) => row[6]);
      expect(marked.length).toBeGreaterThan(0);
      // When this fails, a unit file has changed: run scripts/faction-forces.
      expect(marked.map(([id]) => id)).toEqual(
        designs.flatMap(([id]) => (dies(id) ? [id] : [])),
      );
    }
    const read = (file: string): unknown =>
      JSON.parse(fs.readFileSync(file, 'utf8'));
    const tanks = new Map(
      (
        read(path.resolve('public/data/units/vehicles/index.json')) as {
          units: { id: string; path: string }[];
        }
      ).units.map((unit) => [`vehicles:${unit.id}`, unit.path]),
    );
    const { designs } = read(
      path.join(__dirname, '../seed/faction-forces-vehicles.json'),
    ) as { designs: [string][] };
    expect(designs.length).toBeGreaterThan(800);
    // No trailer, no train and nothing that floats.
    const odd = designs.filter(([id]) => {
      const file = tanks.get(id);
      if (!file) return true;
      const { motionType, movement } = read(
        path.resolve('public/data/units/vehicles', file),
      ) as { motionType: string; movement: { cruiseMP: number } };
      return (
        !/^(Tracked|Wheeled|Hover|WiGE|VTOL)$/.test(motionType) ||
        movement.cruiseMP === 0
      );
    });
    expect(odd).toEqual([]);
  });
});
