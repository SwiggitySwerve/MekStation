/**
 * What the named weapon size check must notice, and the exact list of stock
 * guns which have no connection point yet.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  IBarrelFit,
  IChassisHardpointTable,
  ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import * as assembler from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import * as hardware from '@/components/gameplay/miniatureAssets/seatHardware';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId,
  sectionTreeForConfiguration,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import * as rosters from '../gallery/rosters';
import * as checks from '../mounts/checks';
import {
  formatMissingList,
  main,
  movedLines,
  packGapErrors,
  readMissingList,
  StockGapKind,
  weaponSizeFailures,
  weaponSizeReport,
  withheldMounts,
  type IStockGap,
} from '../weaponSizeCheck';

const MANIFEST = join(__dirname, '../../../public/miniatures/manifest.json');

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('@/components/gameplay/miniatureAssets/assembleCustomMount', () => {
  const real = jest.requireActual(
    '@/components/gameplay/miniatureAssets/assembleCustomMount',
  );
  return {
    ...real,
    assembleCustomMount: jest.fn(real.assembleCustomMount),
  };
});
jest.mock('@/components/gameplay/miniatureAssets/seatHardware', () => {
  const real = jest.requireActual(
    '@/components/gameplay/miniatureAssets/seatHardware',
  );
  return { ...real, seatHardware: jest.fn(real.seatHardware) };
});
jest.mock('../gallery/rosters', () => ({ readGalleryRoster: jest.fn() }));
jest.mock('../mounts/checks', () => ({
  ...jest.requireActual('../mounts/checks'),
  stockMounts: jest.fn(),
}));

const realAssemble = jest.requireActual<typeof assembler>(
  '@/components/gameplay/miniatureAssets/assembleCustomMount',
).assembleCustomMount;
const realHardware = jest.requireActual<typeof hardware>(
  '@/components/gameplay/miniatureAssets/seatHardware',
).seatHardware;

afterEach(() => {
  jest.mocked(assembler.assembleCustomMount).mockImplementation(realAssemble);
  jest.mocked(hardware.seatHardware).mockImplementation(realHardware);
});

const rest = { ...IDENTITY_FRAME, origin: [4, 2, 30] as const, scale: 2 };
const seat: ISeatHardpoint = {
  id: 'arm',
  section: SectionId.RIGHT_FOREARM,
  location: MechLocation.RIGHT_ARM,
  facing: HardpointFacing.FRONT,
  group: G.Upper,
  anchor: { kind: HardpointAnchorKind.SEAT, seatId: 'arm', rest },
};
const bay: ISeatHardpoint = {
  ...seat,
  podFace: { width: 5, height: 4, front: 1 },
};
const table: IChassisHardpointTable = {
  version: 1,
  chassisId: 'probe',
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  sections: sectionTreeForConfiguration(MechConfiguration.BIPED).map(
    (node) => node.id,
  ),
  joints: [],
  hardpoints: [seat],
};

const gun = (
  instanceId: string,
  equipmentId = 'medium-laser',
  name = 'Medium Laser',
): IMiniatureMount => ({
  instanceId,
  equipmentId,
  name,
  location: MechLocation.RIGHT_ARM,
});
const row = (
  loadout: IMiniatureMount[],
  hardpoints: ISeatHardpoint[] = [seat],
) => ({
  variant: 'probe probe-1',
  stockId: 'probe-1',
  table: { ...table, hardpoints },
  loadout,
  tonnage: 55,
});

/** Draw every weapon at 60% across and up, about the seat origin. */
function shrinkWeapons(): void {
  jest.mocked(hardware.seatHardware).mockImplementation((...args) => {
    const built = realHardware(...args);
    return {
      ...built,
      weapons: built.weapons.map((mesh) =>
        mesh.map((s) => ({
          ...s,
          positions: s.positions.map((v, i) =>
            i % 3 === 1
              ? v
              : rest.origin[i % 3] + 0.6 * (v - rest.origin[i % 3]),
          ),
        })),
      ),
    };
  });
}

describe('launcher tubes in a printed bay', () => {
  it.each([
    ['lrm-15', 'LRM 15'],
    ['srm-6', 'SRM 6'],
    ['thunderbolt-15', 'Thunderbolt 15'],
  ])('passes the table tubes of %s', (id, name) => {
    expect(weaponSizeFailures(row([gun('a', id, name)], [bay]))).toEqual([]);
  });

  it('passes a bay whose tubes are slanted', () => {
    const slanted: ISeatHardpoint = {
      ...seat,
      emptyCover: { width: 5, height: 5, depth: 1 },
      podFace: {
        width: 5,
        height: 5,
        front: 1,
        profile: {
          outline: [
            [-2.5, -2.5],
            [2.5, -2.5],
            [2.5, 2.5],
            [-2.5, 2.5],
          ],
          boreSlope: [0.3, 0.1],
        },
      },
    };
    expect(
      weaponSizeFailures(row([gun('a', 'srm-6', 'SRM 6')], [slanted])),
    ).toEqual([]);
  });

  it('names tubes drawn at 60%', () => {
    shrinkWeapons();
    const failures = weaponSizeFailures(
      row([gun('a', 'lrm-15', 'LRM 15')], [bay]),
    );
    expect(failures).toHaveLength(2);
    expect(failures[0]).toMatch(
      /probe-1: size of missile\.lrm\.s2\.r15 on arm at .*: tube/,
    );
  });
});

describe('a gun as long as its twin', () => {
  const barrelFit = { width: 3, height: 3, front: 4 };
  const left: ISeatHardpoint = {
    ...seat,
    id: 'left-arm',
    section: SectionId.LEFT_FOREARM,
    location: MechLocation.LEFT_ARM,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'left-arm',
      rest: { ...rest, origin: [-4, 2, 30] },
    },
    barrelFit,
  };
  const guns = [gun('a'), { ...gun('b'), location: MechLocation.LEFT_ARM }];

  it.each<[string, Partial<ISeatHardpoint>]>([
    ['a plain seat', {}],
    [
      'an estimated barrel',
      { barrelFit: { ...barrelFit, front: 9, estimated: true } },
    ],
    ['the plate of a panel', { podFace: { width: 5, height: 4, front: 3 } }],
  ])('has the right size on %s', (_name, more) => {
    const seats = [{ ...seat, ...more }, left];
    expect(weaponSizeFailures(row(guns, seats))).toEqual([]);
  });

  it('is named when it is drawn at the length of the table', () => {
    jest
      .mocked(hardware.seatHardware)
      .mockImplementation((at, styles, level) =>
        realHardware(at, styles, level, { tonnage: 55 }),
      );
    const failures = weaponSizeFailures(row(guns, [seat, left]));
    expect(failures).toHaveLength(2);
    for (const failure of failures)
      expect(failure).toMatch(/on arm at .*: length .* instead of/);
  });

  it.each([undefined, 15])(
    'is named when the assembler asks for the wrong length (%s)',
    (twinReach) => {
      const { assembleCustomMount: real } = jest.requireActual<
        typeof assembler
      >('@/components/gameplay/miniatureAssets/assembleCustomMount');
      jest
        .mocked(assembler.assembleCustomMount)
        .mockImplementation((input, draw = hardware.seatHardware) =>
          real(input, (at, styles, level, size) =>
            draw(at, styles, level, { ...size, twinReach }),
          ),
        );
      const failures = weaponSizeFailures(row(guns, [seat, left]));
      expect(failures.filter((f) => f.includes(' on arm at '))).toHaveLength(2);
    },
  );

  it('is named when the assembler loses the printed barrel', () => {
    jest
      .mocked(assembler.assembleCustomMount)
      .mockImplementation(({ table: from, ...input }, draw) =>
        realAssemble(
          {
            ...input,
            table: {
              ...from,
              hardpoints: from.hardpoints.map((s) => ({
                ...s,
                barrelFit: undefined,
              })),
            },
          },
          draw,
        ),
      );
    const failures = weaponSizeFailures(row(guns, [seat, left]));
    // Both guns, at both levels.
    expect(failures).toHaveLength(4);
    for (const failure of failures)
      expect(failure).toMatch(/: (length|muzzle) .* instead of/);
  });

  it('is named when the levels take the length of different barrels', () => {
    const right = {
      ...left,
      id: 'right-leg',
      location: MechLocation.RIGHT_LEG,
    };
    const three = [...guns, { ...gun('c'), location: MechLocation.RIGHT_LEG }];
    const at = (own: IBarrelFit) => ({
      ...table,
      hardpoints: [
        seat,
        { ...left, barrelFit: own },
        { ...right, barrelFit: { ...barrelFit, front: 8 } },
      ],
    });
    const check = (board: IBarrelFit) =>
      weaponSizeFailures({
        ...row(three),
        table: at(barrelFit),
        boardTable: at(board),
      });
    // Each level measures the same barrel on its own mesh.
    expect(check({ ...barrelFit, front: 4.1 })).toEqual([]);
    expect(check({ ...barrelFit, estimated: true })).toEqual([
      expect.stringMatching(
        /length of Medium Laser on arm comes from right-leg at board and from left-arm at studio/,
      ),
      expect.stringMatching(
        /length of Medium Laser on left-arm comes from right-leg at board and from left-arm at studio/,
      ),
    ]);
  });

  it('follows the seat of a barrel, not the gun which stands on it', () => {
    // Two guns share a location, whose seats are in another order on the
    // board, so they change places.
    const second: ISeatHardpoint = {
      ...left,
      id: 'left-arm-2',
      anchor: { ...left.anchor, seatId: 'left-arm-2' },
      barrelFit: { ...barrelFit, front: 7 },
    };
    const both = [...guns, { ...gun('c'), location: MechLocation.LEFT_ARM }];
    const failures = weaponSizeFailures({
      ...row(both, [seat, left, second]),
      boardTable: { ...table, hardpoints: [seat, second, left] },
    });
    // The third gun keeps its length. Each of the two gets another barrel.
    expect(failures).toHaveLength(2);
    expect(failures.join()).toMatch(
      / on left-arm comes .* on left-arm-2 comes /,
    );
  });

  it('leaves out launchers, which take no length from a barrel', () => {
    const rack = (id: string, location: MechLocation) => ({
      ...gun(id, 'lrm-5', 'LRM 5'),
      location,
    });
    const racks = [
      rack('a', MechLocation.RIGHT_ARM),
      rack('b', MechLocation.LEFT_ARM),
      rack('c', MechLocation.RIGHT_LEG),
    ];
    const leg = { ...left, id: 'leg', location: MechLocation.RIGHT_LEG };
    const at = (estimated?: true) => ({
      ...table,
      hardpoints: [
        seat,
        { ...left, barrelFit: { ...barrelFit, estimated } },
        leg,
      ],
    });
    const failures = weaponSizeFailures({
      ...row(racks),
      table: at(),
      boardTable: at(true),
    });
    expect(failures.filter((f) => f.includes('comes from'))).toEqual([]);
  });
});

describe('a gun the assembler loses', () => {
  it('is named although it is not in leftOff', () => {
    jest
      .mocked(assembler.assembleCustomMount)
      .mockImplementation((...args) => ({
        ...realAssemble(...args),
        leftOff: [],
      }));
    expect(weaponSizeFailures(row([gun('a'), gun('b')]))).toEqual([
      'probe probe-1: left off Medium Laser (Right Arm)',
    ]);
  });
});

describe('weapons the roster withholds', () => {
  const mounts = [gun('a'), gun('b', 'srm-4', 'SRM 4'), gun('c', 'x', 'Axe')];

  it('are the unresolved rows and the weapons without a style', () => {
    expect(
      withheldMounts(
        {
          unresolved: ['b'],
          warnings: ['unknown-facing:b', 'missing-style:c', 'fitting:a'],
        },
        mounts,
      ),
    ).toEqual([mounts[1], mounts[2]]);
  });

  it('fail by variant and gun', () => {
    expect(
      weaponSizeFailures({ ...row([mounts[0]]), withheld: [mounts[1]] }),
    ).toEqual(['probe probe-1: the roster cannot draw SRM 4 (Right Arm)']);
  });
});

describe('the exact list of missing stock guns', () => {
  const missing: IStockGap = {
    body: 'probe',
    variant: 'probe-1',
    gun: 'Medium Laser',
    location: 'Right Arm',
    kind: StockGapKind.Missing,
  };
  // One seat for three guns: two are left off.
  const three = [row([gun('a'), gun('b'), gun('c')])];
  const failures = (listed: IStockGap[]) =>
    weaponSizeReport(three, listed).failures;

  it('passes when it names every gap once per gun', () => {
    expect(failures([missing, missing])).toEqual([]);
    expect(weaponSizeReport(three, []).found).toEqual([missing, missing]);
  });

  it('fails on a gun which is missing and not listed', () => {
    expect(failures([missing])).toEqual([
      'probe probe-1: left off Medium Laser (Right Arm)',
    ]);
  });

  it('fails on a listed gun which is no longer missing', () => {
    expect(failures([missing, missing, missing])).toEqual([
      'probe probe-1: listed as missing but is not: Medium Laser (Right Arm)',
    ]);
  });

  it('looks only at the bodies of the run', () => {
    expect(failures([missing, missing, { ...missing, body: 'far' }])).toEqual(
      [],
    );
  });

  it('counts a variant given twice once', () => {
    expect(
      weaponSizeReport([...three, ...three], [missing, missing]).failures,
    ).toEqual([]);
  });

  it('lists a shared point as its own kind', () => {
    const slot = (x: number) => ({
      style: 'laser.s2' as const,
      frame: { ...IDENTITY_FRAME, origin: [x, 0, 0] as const },
    });
    const shared = { ...seat, weaponLayouts: [{ slots: [slot(-4), slot(4)] }] };
    const rows = [row([gun('a'), gun('b')], [shared])];
    const pair = {
      ...missing,
      gun: 'Medium Laser + Medium Laser',
      kind: StockGapKind.Shared,
    };
    expect(weaponSizeReport(rows, []).found).toEqual([pair]);
    expect(weaponSizeReport(rows, [pair]).failures).toEqual([]);
    // The two guns of a shared point are still sized.
    shrinkWeapons();
    expect(weaponSizeReport(rows, [pair]).failures[0]).toMatch(/size of/);
  });

  it('sizes each gun of a bracket against its own slot', () => {
    const slot = (style: 'laser.s1' | 'laser.s3', x: number) => ({
      style,
      frame: { ...IDENTITY_FRAME, origin: [x, 0, 0] as const },
    });
    // The bracket names its guns in another order than the loadout.
    const mixed = {
      ...seat,
      weaponLayouts: [{ slots: [slot('laser.s3', -4), slot('laser.s1', 4)] }],
    };
    const rows = [
      row(
        [
          gun('a', 'small-laser', 'Small Laser'),
          gun('b', 'large-laser', 'Large Laser'),
        ],
        [mixed],
      ),
    ];
    expect(weaponSizeReport(rows, []).wrong).toEqual([]);
    expect(weaponSizeReport(rows, []).found).toMatchObject([
      { kind: StockGapKind.Shared, gun: 'Large Laser + Small Laser' },
    ]);
  });

  it('names a crowding limit which no stock variant of the body meets', () => {
    const limited = (width: number) => [
      seat,
      {
        ...seat,
        id: 'arm-2',
        anchor: {
          ...seat.anchor,
          seatId: 'arm-2',
          rest: { ...rest, origin: [9, 2, 30] as const },
        },
        crowded: [{ with: 'arm', width, height: 0.01 }],
      },
    ];
    const two = [gun('a'), gun('b')];
    expect(weaponSizeReport([row(two, limited(100))], []).wrong).toEqual([
      'probe: limit of arm-2 with arm is met by no stock variant',
    ]);
    expect(weaponSizeReport([row(two, limited(0.01))], []).wrong).toEqual([]);
    // One variant which meets it is enough.
    expect(
      weaponSizeReport(
        [row([gun('a')], limited(0.01)), row(two, limited(0.01))],
        [],
      ).wrong,
    ).toEqual([]);
  });

  it('never accepts a wrong size', () => {
    shrinkWeapons();
    expect(
      weaponSizeReport([row([gun('a')])], [missing]).failures.join('\n'),
    ).toMatch(/size of laser\.s2 on arm/);
  });

  it('keeps a mech with a gap out of a pack, but not one with a pair', () => {
    const pair = { ...missing, body: 'whole', kind: StockGapKind.Shared };
    const blocked = { ...missing, kind: StockGapKind.Blocked };
    expect(
      packGapErrors(['probe', 'whole', 'clean'], [missing, pair, blocked]),
    ).toEqual([
      'probe has 2 stock guns without a good place: probe-1 missing Medium Laser (Right Arm); probe-1 blocked Medium Laser (Right Arm)',
    ]);
  });

  it('is written in one order', () => {
    const other = { ...missing, variant: 'probe-0' };
    expect(formatMissingList([missing, other])).toBe(
      formatMissingList([other, missing]),
    );
    const clan = { ...missing, gun: 'ER Small Laser (Clan)' };
    const text = formatMissingList([missing, other, clan, missing]);
    expect(JSON.parse(text)).toEqual({
      probe: {
        'probe-0': ['missing: Medium Laser (Right Arm)'],
        'probe-1': [
          'missing: ER Small Laser (Clan) (Right Arm)',
          'missing: Medium Laser (Right Arm)',
          'missing: Medium Laser (Right Arm)',
        ],
      },
    });
    expect(readMissingList(JSON.parse(text))).toEqual([
      other,
      clan,
      missing,
      missing,
    ]);
  });
});

describe("what the gallery's own check found", () => {
  const other = {
    ...seat,
    id: 'chest',
    location: MechLocation.CENTER_TORSO,
    section: SectionId.CENTER_TORSO,
    anchor: { ...seat.anchor, seatId: 'chest' },
  };
  const chest = {
    ...gun('b', 'small-laser', 'Small Laser'),
    location: MechLocation.CENTER_TORSO,
  };
  const both = (issues: readonly string[]) => ({
    studio: issues,
    board: issues,
  });
  const report = (
    issues: ReturnType<typeof both>,
    boardSeats = [seat, other],
  ) =>
    weaponSizeReport(
      [
        {
          ...row([gun('a'), chest], [seat, other]),
          boardTable: { ...table, hardpoints: boardSeats },
          issues,
        },
      ],
      [],
    );
  const gaps = (result: ReturnType<typeof report>) =>
    result.found.map(({ kind, gun: name, location }) => [kind, name, location]);
  const found = (...issues: string[]) => gaps(report(both(issues)));

  it('names the guns that run into something', () => {
    expect(
      found(
        'collision:arm[0]/chest[0]',
        'blocked:chest[0]',
        'twist:arm@-2',
        // The board level finds the same again.
        'collision:arm[0]/chest[0]',
        'twist:arm@3',
      ),
    ).toEqual([
      ['collision', 'Medium Laser + Small Laser', 'Right Arm + Center Torso'],
      ['blocked', 'Small Laser', 'Center Torso'],
      ['twist', 'Medium Laser', 'Right Arm'],
    ]);
  });

  it('names a printed part without a location of its own', () => {
    expect(found('collision:arm[0]/printed-hand')).toEqual([
      ['collision', 'Medium Laser + printed-hand', 'Right Arm'],
    ]);
  });

  it('names both guns where their plates meet, in lines the list can hold', () => {
    const { found: gap } = report(
      both(['collision:arm[plate0]/chest[plate1]']),
    );
    expect(gap).toHaveLength(1);
    expect(readMissingList(JSON.parse(formatMissingList(gap)))).toEqual(gap);
    expect(gap[0].gun).toBe('Medium Laser + Small Laser');
  });

  it('reads each level against its own guns', () => {
    // The two seats of one location change places between the levels.
    const second = {
      ...seat,
      id: 'arm-2',
      anchor: { ...seat.anchor, seatId: 'arm-2' },
    };
    const large = gun('b', 'large-laser', 'Large Laser');
    const result = weaponSizeReport(
      [
        {
          ...row([gun('a'), large], [seat, second]),
          boardTable: { ...table, hardpoints: [second, seat] },
          issues: { studio: [], board: ['blocked:arm-2[0]'] },
        },
      ],
      [],
    );
    expect(gaps(result)).toEqual([['blocked', 'Medium Laser', 'Right Arm']]);
  });

  it('adds the guns without a place that the gallery did not name', () => {
    expect(found('missing:a')).toEqual([
      ['missing', 'Medium Laser', 'Right Arm'],
    ]);
    const three = { ...row([gun('a'), gun('c')]), issues: both([]) };
    expect(weaponSizeReport([three], []).found).toHaveLength(1);
    // Only a hand fit, which this check cannot replay, holds a second gun,
    // and it excuses that gun alone.
    const lost = (id: string) =>
      weaponSizeReport([{ ...three, handFitted: [id] }], []).found;
    expect(lost('c')).toEqual([]);
    expect(lost('a')).toHaveLength(1);
  });

  it('fails on a record that misses a gun the unit does not have', () => {
    expect(report(both(['missing:gone'])).failures).toEqual([
      expect.stringContaining('missing:gone at board names no stock gun'),
      expect.stringContaining('missing:gone at studio names no stock gun'),
    ]);
  });

  it.each(['floating:arm[0]', 'cross-group:arm', 'placement:a@arm'])(
    'fails on %s, which no list excuses',
    (issue) => {
      const issues = both(['blocked:arm[0]', issue]);
      const { found: listed } = report(both(['blocked:arm[0]']));
      const { failures } = weaponSizeReport(
        [{ ...row([gun('a'), chest], [seat, other]), issues }],
        listed,
      );
      expect(failures).toEqual([
        expect.stringContaining(issue + ' at board'),
        expect.stringContaining(issue + ' at studio'),
      ]);
    },
  );
});

const moved: ISeatHardpoint = {
  ...seat,
  moved: { from: [4, 2, 29], why: 'centred', was: seat },
};

describe('moved seats', () => {
  const at = { ...table, hardpoints: [moved] };
  const line = 'probe arm: moved from 4.00, 2.00, 29.00 to 4.00, 2.00, 30.00';

  it('are printed once per body', () => {
    expect(movedLines([{ table: at }, { table: at, boardTable: at }])).toEqual([
      line,
    ]);
  });

  it('are printed for the board table of a record too', () => {
    expect(movedLines([{ table, boardTable: at }])).toEqual([line]);
  });
});

describe('the run over the released bodies', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mek-weapon-sizes-'));
  const list = join(directory, 'list.json');
  const hanging = join(directory, 'hanging.json');
  let output = '';

  beforeAll(() => {
    jest.mocked(rosters.readGalleryRoster).mockResolvedValue({
      loadout: [],
      warnings: [],
      unresolved: ['u'],
    });
    jest
      .mocked(checks.stockMounts)
      .mockResolvedValue([gun('u', 'srm-4', 'SRM 4')]);
  });
  afterAll(() => rmSync(directory, { recursive: true, force: true }));

  const run = async (...args: string[]): Promise<number> => {
    output = '';
    const write = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation((text) => {
        output += String(text);
        return true;
      });
    const before = process.exitCode;
    try {
      await main(['--list', list, '--hanging', hanging, ...args]);
      return Number(process.exitCode ?? 0);
    } finally {
      process.exitCode = before;
      write.mockRestore();
    }
  };

  it('writes the list, passes on it and fails when it differs', async () => {
    const far = {
      body: 'far',
      variant: 'far-1',
      gun: 'PPC',
      location: 'Head',
      kind: StockGapKind.Missing,
    };
    writeFileSync(list, formatMissingList([far]));
    expect(await run('--write-missing')).toBe(0);
    const written = readMissingList(JSON.parse(readFileSync(list, 'utf8')));
    expect(written).toContainEqual(far);
    expect(written).toContainEqual({
      body: 'wasp-wsp-1l',
      variant: 'wasp-wsp-1',
      gun: 'SRM 4',
      location: 'Right Arm',
      kind: StockGapKind.Withheld,
    });
    expect(await run()).toBe(0);

    writeFileSync(list, formatMissingList([]));
    expect(await run()).toBe(1);
    expect(output).toContain(
      'wasp-wsp-1l wasp-wsp-1: the roster cannot draw SRM 4 (Right Arm)',
    );
  });

  it('holds the hanging guns of a gallery run to their own list', async () => {
    // The bodies which this run does not measure keep their lines.
    const others = ['3.00: far lt-front, PPC', '2.00: wasp-wsp-1l ra, SRM 4'];
    const lines = () => JSON.parse(readFileSync(hanging, 'utf8'));
    writeFileSync(hanging, JSON.stringify(others));
    expect(await run('--write-missing')).toBe(0);
    expect(lines()).toEqual(others);
    const candidates = mkdtempSync(join(directory, 'candidates-'));
    const known = JSON.parse(readFileSync(MANIFEST, 'utf8')).bodies.find(
      (b: { variantIds: string[] }) => b.variantIds.length > 2,
    );
    const record = (gap: number, hangs?: object) =>
      writeFileSync(
        join(candidates, 'probe.json'),
        JSON.stringify({
          modelId: 'probe',
          referenceId: known.referenceId,
          tonnage: 55,
          levels: { studio: { table }, board: { table } },
          variants: [
            {
              stockId: 'probe-1',
              weapons: [],
              unresolved: [],
              warnings: [],
              studio: [],
              board: [],
              hanging:
                hangs ??
                (gap
                  ? {
                      studio: [],
                      board: [{ gun: 'a', seat: 'arm', gap, open: false }],
                    }
                  : undefined),
            },
            ...known.variantIds.map((stockId: string) => ({
              stockId,
              weapons: [],
              unresolved: [],
              warnings: [],
              studio: [],
              board: [],
              hanging: { studio: [], board: [] },
            })),
          ],
        }),
      );
    jest.mocked(rosters.readGalleryRoster).mockImplementation(async (id) => ({
      loadout: id === 'probe-1' ? [gun('a')] : [],
      warnings: [],
      unresolved: [],
    }));
    record(0.8);
    writeFileSync(list, '{}');
    expect(await run('--candidates', candidates)).toBe(1);
    expect(output).toContain(
      'probe probe-1: Medium Laser on arm hangs 0.80 and is not listed',
    );
    expect(await run('--candidates', candidates, '--write-missing')).toBe(0);
    expect(lines()).toEqual([...others, '0.80: probe arm, Medium Laser']);
    expect(await run('--candidates', candidates)).toBe(0);
    record(0.9);
    expect(await run('--candidates', candidates)).toBe(1);
    expect(output).toContain('farther than the listed 0.80');
    // A better gun passes, and writing the list again lowers its line.
    record(0.6);
    expect(await run('--candidates', candidates)).toBe(0);
    expect(await run('--candidates', candidates, '--write-missing')).toBe(0);
    expect(lines()).toEqual([...others, '0.60: probe arm, Medium Laser']);
    record(0, { studio: [], board: [] });
    expect(await run('--candidates', candidates, '--write-missing')).toBe(0);
    expect(lines()).toEqual(others);
    // A run over some variants of a mech cannot tell which lines still hold.
    record(0, { studio: [], board: [] });
    const file = join(candidates, 'probe.json');
    const whole = JSON.parse(readFileSync(file, 'utf8'));
    const change = (more: object) =>
      writeFileSync(file, JSON.stringify({ ...whole, ...more }));
    const before = [list, hanging].map((path) => readFileSync(path, 'utf8'));
    const refuses = async (why: string) => {
      expect(await run('--candidates', candidates)).toBe(0);
      await expect(
        run('--candidates', candidates, '--write-missing'),
      ).rejects.toThrow(why);
      expect([list, hanging].map((path) => readFileSync(path, 'utf8'))).toEqual(
        before,
      );
    };
    change({
      variants: whole.variants.filter(
        (v: { stockId: string }) => v.stockId !== known.variantIds[0],
      ),
    });
    await refuses(`probe was prepared without ${known.variantIds[0]}`);
    // Nor can one whose mech is not known, whatever variants it has.
    change({ referenceId: 'gone' });
    await refuses('probe was prepared for gone, which the manifest lacks');
    change({ referenceId: undefined });
    await refuses('probe was prepared for no mech');
    change({});
    expect(await run('--candidates', candidates, '--write-missing')).toBe(0);
    // A record from before the backs were measured is no proof of anything.
    record(0);
    await expect(run('--candidates', candidates)).rejects.toThrow(
      'probe was prepared before backs were measured',
    );
  });
});
