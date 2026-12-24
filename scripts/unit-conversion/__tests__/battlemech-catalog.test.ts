/**
 * The BattleMech catalog: pinned files, folders, ids and index.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { Unit } from '../catalog';

import { buildIndex } from '../catalog';
import { main } from '../convert';
import { battlemechFamily } from '../families/battlemech';
import { writeJson } from '../json';
import { validate } from '../schema';
import { listFiles } from '../source';
import { exportStrict } from '../strict-export';
import fixtures from './fixtures/battlemechs.pinned.json';
import { mtfUnit, withFiles } from './helpers';

const REPO = path.resolve(__dirname, '../../..');
const UNITS = path.join(REPO, 'public/data/units/battlemechs');
const TIME = '2026-11-02T00:00:00';

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

function build(
  mekfiles: string,
  options: { output?: string; preserveIdsFrom?: string } = {},
) {
  const warnings: string[] = [];
  const catalog = battlemechFamily.buildCatalog({
    mekfiles,
    output: 'out/battlemechs',
    generatedAt: TIME,
    warn: (text) => warnings.push(text),
    ...options,
  });
  return { ...catalog, warnings };
}

function mtf(chassis: string, model: string, ...lines: string[]): string {
  return [`chassis:${chassis}`, `model:${model}`, 'mass:20', ...lines].join(
    '\n',
  );
}

/** The converted unit of a pinned file. */
function pinned(name: string): Unit {
  const fixture = fixtures.find((item) => item.path.endsWith(`/${name}.mtf`));
  if (!fixture) throw new Error(`No fixture ${name}`);
  return mtfUnit(fixture.mtf.split('\n'));
}

function slotsOf(unit: Unit): unknown[] {
  return Object.values(unit.criticalSlots ?? {}).flat();
}

describe('Pinned BattleMechs', () => {
  it('writes the recorded bytes', () => {
    for (const { mtf: text, sha256: hash } of fixtures)
      expect(sha256(text)).toBe(hash);
    const sources = Object.fromEntries(
      fixtures.map((fixture) => [fixture.path, fixture.mtf]),
    );
    withFiles(sources, (mekfiles) => {
      const { files, errors } = build(mekfiles);
      expect(errors).toStrictEqual([]);
      expect(files.size).toBe(fixtures.length + 1);
      for (const { unitFile, unitSha256 } of fixtures)
        expect([unitFile, sha256(files.get(unitFile) ?? '')]).toStrictEqual([
          unitFile,
          unitSha256,
        ]);
    });
  });

  it.each(fixtures)('makes a valid unit of $path', (fixture) => {
    expect(validate('unit', mtfUnit(fixture.mtf.split('\n')))).toStrictEqual(
      [],
    );
  });

  it('keeps what each of them is an example of', () => {
    const risc = pinned('BattleAxe BKX-RISC');
    expect(risc.riscHeatSinkOverrideKit).toBe(true);

    const barghest = pinned('Barghest BGS-3T');
    const slots = barghest.criticalSlots as Readonly<Record<string, unknown[]>>;
    for (const leg of ['FRONT_LEFT', 'FRONT_RIGHT', 'REAR_LEFT', 'REAR_RIGHT'])
      expect(slots[`${leg}_LEG`]).toHaveLength(6);
    expect(
      slotsOf(barghest).filter((slot) => slot === 'ISHeavyGauss Ammo'),
    ).toHaveLength(4);

    const size = 'Communications Equipment:SIZE:3.0';
    const kiso = slotsOf(pinned('Kiso K-3N-KRHQ CommandMech'));
    expect(kiso.filter((slot) => slot === size)).toHaveLength(3);

    expect(pinned('Deep Lord RCL-Z1M MilitiaMech').equipment).toContainEqual(
      expect.objectContaining({ id: 'heavy-rifle' }),
    );
    expect(pinned('Boreas A')).toMatchObject({
      configuration: 'QuadVee',
      isOmni: true,
    });
    expect(pinned('Shogun C 2').armor).toMatchObject({
      type: 'FERRO_LAMELLOR',
    });
    expect(pinned('Schwerer Gustav').structure).toMatchObject({
      locationTonnage: {
        HEAD: 100,
        CENTER_TORSO: 100,
        LEFT_TORSO: 100,
        RIGHT_TORSO: 70,
        LEFT_ARM: 65,
        RIGHT_ARM: 65,
        LEFT_LEG: 100,
        RIGHT_LEG: 100,
      },
    });
    expect(pinned('Zeus X ZEU-X2').armor).toMatchObject({
      type: 'PATCHWORK',
    });
    expect(pinned('Shadow Hawk LAM SHD-X1')).toMatchObject({
      configuration: 'LAM',
      lamType: 'Bimodal',
    });
  });

  it('agrees with the committed Revenant and Javelin', () => {
    const committed: Unit = JSON.parse(
      readFileSync(
        path.join(UNITS, '5-civil-war/experimental/Revenant UBM-1A.json'),
        'utf8',
      ),
    );
    const revenant = pinned('Revenant UBM-1A');
    expect(revenant.equipment).toStrictEqual(committed.equipment);
    expect(revenant.criticalSlots).toStrictEqual(committed.criticalSlots);

    const javelin = mtfUnit([
      'chassis:Javelin',
      'model:JVN-10U',
      'era:2751',
      'rules level:1',
      'mass:30',
    ]);
    const index: { units: readonly { id: string; path: string }[] } =
      JSON.parse(readFileSync(path.join(UNITS, 'index.json'), 'utf8'));
    const rows = index.units.filter((row) => row.id === javelin.id);
    const expected = { year: 2751, rulesLevel: 'INTRODUCTORY' };
    expect(javelin).toMatchObject({ ...expected, tonnage: 30 });
    expect(rows).toMatchObject([expected]);
    expect(
      JSON.parse(readFileSync(path.join(UNITS, rows[0]?.path ?? ''), 'utf8')),
    ).toMatchObject({ id: 'javelin-jvn-10u', ...expected });
  });
});

describe('BattleMech index', () => {
  it('has the shared columns without the unit type', () => {
    const { id, chassis, model, unitType, tonnage, techBase } = mtfUnit([
      'chassis:C',
      'model:M',
    ]);
    const unit = { id, chassis, model, unitType, tonnage, techBase };
    const named = { ...unit, year: 3050, rulesLevel: 'STANDARD' };
    const index = buildIndex([['m.json', named]], TIME, false);
    expect(Object.keys(index)).toStrictEqual([
      'version',
      'generatedAt',
      'totalUnits',
      'units',
    ]);
    const { units } = JSON.parse(writeJson(index)) as {
      units: readonly Readonly<Record<string, unknown>>[];
    };
    expect(Object.keys(units[0] ?? {})).toStrictEqual(
      'id chassis model tonnage techBase year role rulesLevel path'.split(' '),
    );
    expect(units[0]?.role).toBe('');
  });

  it('lists the hatchets, claws and tools that the critical slots hold', () => {
    const unit = (file: string): { equipment: readonly { id: string }[] } =>
      JSON.parse(readFileSync(path.join(UNITS, file), 'utf8'));
    const ids = (file: string) => unit(file).equipment.map(({ id }) => id);
    expect(ids('3-succession-wars/standard/Hatchetman HCT-3F.json')).toContain(
      'hatchet',
    );
    expect(
      ids('1-age-of-war/advanced/DemolitionMech WI-DM.json'),
    ).toStrictEqual(expect.arrayContaining(['wrecking-ball', 'rock-cutter']));
  });

  it('keeps the fixed heat sinks and the Clan name of an OmniMech', () => {
    const file = path.join(
      UNITS,
      '3-succession-wars/advanced/Daishi Prime.json',
    );
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      isOmni: true,
      baseChassisHeatSinks: 12,
      clanName: 'Dire Wolf',
    });
  });

  it('is fresh for the committed units', () => {
    const text = readFileSync(path.join(UNITS, 'index.json'), 'utf8');
    const { generatedAt }: { generatedAt: string } = JSON.parse(text);
    const units = listFiles(UNITS, ['.json'])
      .filter((file) => file !== 'index.json')
      .map((file) => {
        const unit: Unit = JSON.parse(
          readFileSync(path.join(UNITS, file), 'utf8'),
        );
        return [file, unit] as const;
      });
    expect(units).toHaveLength(4263);
    const index = buildIndex(units, generatedAt, false);
    expect(`${writeJson(index, { indent: 2 })}\n`).toBe(text);
  });
});

describe('BattleMech catalog', () => {
  it('sorts files by era and level and cleans their names', () => {
    const files = {
      'meks/b/a.mtf': mtf('A/B', 'C:D "E"?', 'era:2004', 'rules level:3'),
      'meks/a.mtf': mtf('Z', '', 'era:3151', 'rules level:4'),
      // There is no folder for unofficial units.
      'meks/c.mtf': mtf('Z', 'New', 'era:3152', 'rules level:5'),
      'meks/readme.txt': 'no source',
    };
    withFiles(files, (mekfiles) => {
      const { files: written, reports, summary, errors } = build(mekfiles);
      expect([...written.keys()]).toStrictEqual([
        '6-dark-age/experimental/Z Unknown.json',
        '0-early-spaceflight/advanced/A-B C-D -E--.json',
        '7-ilclan/standard/Z New.json',
        'index.json',
      ]);
      expect(errors).toStrictEqual([]);
      expect(reports.size).toBe(0);
      expect(summary).toMatchObject({ converted: 3, errors: 0 });
    });
  });

  it('reports every source without a unit and every shared id', () => {
    const files = {
      'meks/a.mtf': mtf('Twin', 'A 1'),
      'meks/b.mtf': mtf('Twin', 'A-1'),
      'meks/c.mtf': 'model:Nameless',
      'meks/d.mtf': mtf('Bad', 'Armor', 'armor:Unobtanium'),
      'meks/e.mtf': Buffer.from([0xff]),
    };
    withFiles(files, (mekfiles) => {
      const file = (name: string) => path.join(mekfiles, 'meks', name);
      expect(build(mekfiles).errors).toStrictEqual([
        `Failed to convert ${file('b.mtf')}: Duplicate unit id or output path: twin-a-1, 3-succession-wars/introductory/Twin A-1.json`,
        `Failed to convert ${file('c.mtf')}: The file names no chassis`,
        `Failed to convert ${file('d.mtf')}: UNSUPPORTED_ARMOR: 'Unobtanium'`,
        `Failed to convert ${file('e.mtf')}: The file is not valid UTF-8`,
      ]);

      // The strict rows keep the source but not the reason.
      const warnings: string[] = [];
      const rows = exportStrict([battlemechFamily], {
        mekfiles,
        root: REPO,
        objects: false,
        warn: (text) => warnings.push(text),
      });
      expect(
        (rows.get('sources.ndjson') ?? '')
          .trimEnd()
          .split('\n')
          .map((row) => JSON.parse(row) as unknown),
      ).toMatchObject([
        { unit: { id: 'twin-a-1' } },
        { unit: { id: 'twin-a-1' } },
        ...['c', 'd', 'e'].map((name) => ({
          path: `meks/${name}.mtf`,
          unit: null,
          reason: 'Converter produced no unit',
        })),
      ]);
      expect(warnings).toContain(
        `Error parsing ${file('d.mtf')}: UNSUPPORTED_ARMOR: 'Unobtanium'`,
      );
    });
  });

  it('names the file of a warning', () => {
    const files = { 'meks/a.mtf': mtf('A', 'B', 'Left Arm:', 'Mace') };
    withFiles(files, (mekfiles) => {
      expect(build(mekfiles).warnings).toStrictEqual([
        `${path.join(mekfiles, 'meks/a.mtf')}: Incomplete source weapon allocation: mace at LEFT_ARM`,
      ]);
    });
  });

  it('gives a design the id of its shipped file, not of the index row', () => {
    const design = { chassis: 'Gùn', model: 'GN-2O' };
    const files = {
      'meks/gun.mtf': mtf('Gùn', 'GN-2O'),
      'shipped/Gun.json': JSON.stringify({ id: 'ga1n-gn-2o', ...design }),
      'shipped/index.json': JSON.stringify({
        units: [{ id: 'misread-index-id', ...design, path: 'Gun.json' }],
      }),
    };
    withFiles(files, (folder) => {
      const idOf = (preserveIdsFrom?: string) => {
        const { files: written } = build(folder, { preserveIdsFrom });
        const { units }: { units: readonly { id: string }[] } = JSON.parse(
          written.get('index.json') ?? '',
        );
        return units.map(({ id }) => id);
      };
      expect(idOf()).toStrictEqual(['gùn-gn-2o']);
      expect(idOf(path.join(folder, 'shipped'))).toStrictEqual(['ga1n-gn-2o']);
    });
  });

  it('keeps the file of a shipped design and corrects its rules level', () => {
    const file = '3-succession-wars/advanced/Gun GN-2O.json';
    const old = { chassis: 'Gun', model: 'GN-2O', rulesLevel: 'ADVANCED' };
    const files = {
      'meks/gun.mtf': mtf('Gun', 'GN-2O', 'rules level:2'),
      'meks/new.mtf': mtf('Gun', 'GN-3', 'rules level:2'),
      [`shipped/${file}`]: JSON.stringify({ id: 'gun-gn-2o', ...old }),
      'shipped/index.json': JSON.stringify({
        units: [{ id: 'gun-gn-2o', ...old, path: file }],
      }),
    };
    withFiles(files, (folder) => {
      const shipped = path.join(folder, 'shipped');
      // Named, or found because it is the folder that the run writes to.
      for (const options of [
        { preserveIdsFrom: shipped },
        { output: shipped },
      ]) {
        const { files: written } = build(folder, options);
        expect([...written.keys()].sort()).toStrictEqual([
          file,
          '3-succession-wars/standard/Gun GN-3.json',
          'index.json',
        ]);
        expect(JSON.parse(written.get(file) ?? '')).toMatchObject({
          id: 'gun-gn-2o',
          rulesLevel: 'STANDARD',
        });
        expect(
          JSON.parse(written.get('index.json') ?? '').units,
        ).toContainEqual(
          expect.objectContaining({
            id: 'gun-gn-2o',
            rulesLevel: 'STANDARD',
            path: file,
          }),
        );
      }
    });
  });

  it('never gives a new design the id of an old one', () => {
    // The nickname of the Phoenix Hawk moved from the model to the chassis.
    const retired = 'phoenix-hawk-l-fenikkusu-taka-pxh-11k';
    const files = {
      'meks/a.mtf': mtf("Phoenix Hawk L 'Fenikkusu Taka'", 'PXH-11K'),
      'shipped/index.json': JSON.stringify({
        units: [
          {
            id: retired,
            chassis: 'Phoenix Hawk L',
            model: "'Fenikkusu Taka' PXH-11K",
          },
        ],
      }),
    };
    withFiles(files, (folder) => {
      const { files: written } = build(folder, {
        preserveIdsFrom: path.join(folder, 'shipped'),
      });
      const suffix = sha256("Phoenix Hawk L 'Fenikkusu Taka'\0PXH-11K");
      expect(JSON.parse(written.get('index.json') ?? '')).toMatchObject({
        units: [{ id: `${retired}-${suffix.slice(0, 8)}` }],
      });
    });
  });

  it('keeps ids and final newlines when the command runs again', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const files = {
      'mekfiles/meks/a.mtf': mtf('Gùn', 'GN-2O'),
      'old/battlemechs/index.json': JSON.stringify({
        units: [{ id: 'ga1n-gn-2o', chassis: 'Gùn', model: 'GN-2O' }],
      }),
    };
    try {
      withFiles(files, (folder) => {
        const out = path.join(folder, 'out');
        const run = (...more: string[]) =>
          main([
            ...['--family', 'battlemechs', '--out', out],
            ...['--source', path.join(folder, 'mekfiles')],
            ...['--preserve-ids-from', path.join(folder, 'old')],
            ...['--reports', path.join(folder, 'reports')],
            ...more,
          ]);
        expect(run('--generated-at', TIME)).toBe(0);
        const unit = path.join(
          out,
          'battlemechs/3-succession-wars/introductory/Gùn GN-2O.json',
        );
        const first = readFileSync(unit, 'utf8');
        expect(first).toMatch(/^\{\n {2}"id": "ga1n-gn-2o",[^]*\}$/);

        // Only the file that has a newline at its end keeps one.
        writeFileSync(unit, `${first}\n`);
        expect(run('--check')).toBe(0);
        expect(run('--generated-at', TIME)).toBe(0);
        expect(readFileSync(unit, 'utf8')).toBe(`${first}\n`);
        cpSync(unit, path.join(out, 'battlemechs/stale.json'));
        const error = jest
          .spyOn(console, 'error')
          .mockImplementation(() => undefined);
        expect(run('--check')).toBe(1);
        error.mockRestore();
      });
    } finally {
      log.mockRestore();
    }
  });

  const convertAt = (folder: string, time: string) =>
    main([
      ...['--family', 'battlemechs', '--out', path.join(folder, 'out')],
      ...['--source', path.join(folder, 'mekfiles')],
      ...['--reports', path.join(folder, 'reports')],
      ...['--generated-at', time],
    ]);
  const source = { 'mekfiles/meks/a.mtf': mtf('Gùn', 'GN-2O') };

  it.each(['banana', '', '2026-02-30', '11/01/2026', '2026-11-01T25:00:00'])(
    'rejects --generated-at %j and writes nothing',
    (time) => {
      withFiles(source, (folder) => {
        expect(() => convertAt(folder, time)).toThrow(
          '--generated-at must be an ISO 8601 date',
        );
        expect(existsSync(path.join(folder, 'out'))).toBe(false);
      });
    },
  );

  it.each([
    '2026-11-01',
    '2026-11-01T15:37:07.069017',
    '2026-11-01T00:00:00Z',
    '2026-11-01T00:00:00+02:00',
  ])('writes --generated-at %s to the index', (time) => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      withFiles(source, (folder) => {
        expect(convertAt(folder, time)).toBe(0);
        const index = path.join(folder, 'out/battlemechs/index.json');
        expect(JSON.parse(readFileSync(index, 'utf8'))).toMatchObject({
          generatedAt: time,
        });
      });
    } finally {
      log.mockRestore();
    }
  });
});
