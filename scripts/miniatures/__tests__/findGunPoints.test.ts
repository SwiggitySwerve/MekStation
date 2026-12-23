/**
 * The search which proposes connection points: its command line, how it ranks
 * spots, what it refuses in the armor, and one small print from end to end.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BoxGeometry, Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { customMountSeats } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatSample, ISeatView } from '../gallery/seatProjection';
import type { IGunShape } from '../gunPoints/gunShape';
import type { ISeatPoint } from '../mounts/points';

import {
  findPoints,
  main,
  openPrints,
  parseArguments,
  readRefused,
  reviewInputs,
} from '../findGunPoints';
import { readGalleryJobs } from '../gallery/inputs';
import {
  faceOf,
  footprint,
  noLessSupported,
  Refusal,
  type IBearing,
} from '../gunPoints/face';
import { gunShape } from '../gunPoints/gunShape';
import { createJudge, loadoutGroups } from '../gunPoints/judge';
import {
  addsNothing,
  prepareMech,
  printReferences,
  recordFaults,
  unmeasurableReason,
  without,
} from '../gunPoints/mech';
import { shifted } from '../gunPoints/moves';
import {
  LOOKS_LIMIT,
  spotCosts,
  spotFaults,
  spotScore,
  type ISpot,
} from '../gunPoints/rank';
import { unsolvedGap } from '../gunPoints/report';
import { searchPoints } from '../gunPoints/search';
import { sheetRows } from '../gunPoints/sheet';
import { isBuried } from '../gunPoints/solid';
import { aimsFor, createSpots, mirrored, turned } from '../gunPoints/spots';
import { createState, seatPoint } from '../gunPoints/state';
import { hangingReport } from '../hangingGuns';
import { meshTree } from '../mounts/checks';
import { MISSING_LIST, StockGapKind } from '../weaponSizeCheck';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

describe('the command line', () => {
  it('takes the print ids once each and a time per print', () => {
    expect(
      parseArguments(['--out', 'here', '--seconds', '30', 'a', 'b', 'a']),
    ).toEqual({ list: false, out: 'here', seconds: 30, prints: ['a', 'b'] });
    expect(parseArguments(['--out', 'here', 'a']).seconds).toBeGreaterThan(60);
  });

  it.each([
    ['no --out', ['a']],
    ['no print', ['--out', 'here']],
    ['no time', ['--out', 'here', '--seconds', '0', 'a']],
    ['an unknown option', ['--out', 'here', '--fast', 'a']],
  ])('refuses %s', (_, argv) => {
    expect(() => parseArguments(argv)).toThrow();
  });

  it('exits 2 for bad input, an unknown print included', async () => {
    const said = jest.spyOn(process.stderr, 'write').mockReturnValue(true);
    expect(await main(['--out', 'here'])).toBe(2);
    expect(await main(['--out', 'here', 'no-such-print'])).toBe(2);
    expect(said.mock.calls.join()).toContain('no-such-print');
    said.mockRestore();
  });

  it('lists every print of the committed list of open entries', async () => {
    const committed = Object.keys(
      JSON.parse(readFileSync(MISSING_LIST, 'utf8')) as object,
    );
    expect(openPrints()).toEqual(committed);
    const printed: string[] = [];
    const out = jest.spyOn(process.stdout, 'write').mockImplementation((s) => {
      printed.push(String(s));
      return true;
    });
    expect(await main(['--list'])).toBe(0);
    out.mockRestore();
    expect(printed.join('')).toBe(committed.join('\n') + '\n');
  });
});

describe('the proof', () => {
  const gap = {
    body: 'print',
    variant: 'one',
    gun: 'Medium Laser',
    location: 'Right Torso',
    kind: StockGapKind.Missing,
  };

  it('counts repeated entries', () => {
    expect(without([1, 1, 2], [1], String)).toEqual([1, 2]);
  });

  it('rejects a run with an entry or a fault more than before', () => {
    const before = { gaps: [gap], wrong: [], faults: ['old'] };
    const after = { gaps: [], wrong: [], faults: ['old'] };
    expect(addsNothing(before, after)).toBe(true);
    expect(addsNothing(before, { ...after, gaps: [gap, gap] })).toBe(false);
    expect(addsNothing(before, { ...after, wrong: ['fault'] })).toBe(false);
    expect(addsNothing(before, { ...after, faults: ['old', 'new'] })).toBe(
      false,
    );
  });

  it('reads the findings and failed checks of a gallery record', () => {
    const record = {
      variants: [{ stockId: 'one' }],
      checks: {
        removals: true,
        sections: true,
        custom: true,
        registration: false,
      },
    } as unknown as Parameters<typeof recordFaults>[0];
    expect(
      recordFaults(record, {
        issues: ['studio:seat-collar:Left Torso:front@1', 'one:studio:x'],
      }),
    ).toEqual(['studio:seat-collar:Left Torso:front@1', 'check:registration']);
  });

  it('counts a move as supported only if no share of it shrinks', () => {
    const whole: IBearing = {
      onLocation: true,
      held: 1,
      own: 1,
      covered: 1,
      clear: 1,
    };
    const barrel = { ...whole, held: 0.1, own: 0.3 };
    expect(noLessSupported(whole, { ...whole, own: 0.7 })).toBe(true);
    expect(noLessSupported(barrel, barrel)).toBe(true);
    expect(noLessSupported(whole, { ...whole, held: 0.99 })).toBe(false);
    expect(noLessSupported(barrel, { ...barrel, held: 0.05 })).toBe(false);
    expect(noLessSupported(barrel, { ...barrel, own: 0.2 })).toBe(false);
    expect(noLessSupported(whole, { ...whole, covered: 0.5 })).toBe(false);
    expect(noLessSupported(whole, { ...whole, clear: 0.4 })).toBe(false);
    expect(noLessSupported(barrel, { ...barrel, onLocation: false })).toBe(
      false,
    );
  });

  it('can prepare, or says why not, every print which is listed', () => {
    const references = printReferences();
    const measurable = openPrints().filter((id) => !unmeasurableReason(id));
    expect(() =>
      readGalleryJobs([
        ...new Set(measurable.map((id) => references.get(id)!)),
      ]),
    ).not.toThrow();
    expect(unmeasurableReason('catapult-cplt-k3')).toContain('approved mount');
  });
});

describe('the picture', () => {
  const row = (stockId: string, ...seats: string[]) => ({
    stockId,
    seats,
    loadout: seats.map((seat) => ({
      instanceId: seat,
      name: 'Medium Laser',
      equipmentId: 'medium-laser',
      location: MechLocation.RIGHT_TORSO,
    })),
  });
  const rows = [
    row('a', 'one', 'x', 'y', 'z'),
    row('b', 'two', 'x', 'y'),
    row('c', 'three', 'x'),
    row('d', 'four'),
    row('e', 'five'),
  ];
  const drawn = (...marked: string[]) =>
    sheetRows(
      { rows } as unknown as Parameters<typeof sheetRows>[0],
      new Set(),
      new Set(marked),
      (r) => (r as unknown as (typeof rows)[number]).seats,
    ).map((r) => r.stockId);

  it('has rows until every marked point is in one', () => {
    expect(drawn('one', 'two', 'three', 'four', 'five', 'unused')).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
    expect(drawn('five')).toEqual(['a', 'b', 'e']);
    expect(drawn()).toEqual(['a', 'b', 'c']);
  });
});

describe('the ranking', () => {
  const plate = { x: 0, z: 0, width: 10, height: 10 };
  const first = {
    x: 0,
    z: 1.5,
    width: 2,
    height: 2,
    samePlate: true,
    behind: 0,
  };
  const spot: ISpot = {
    x: 0,
    z: -1.5,
    width: 2,
    height: 2,
    angle: 0,
    plate,
    neighbors: [first],
    uneven: 0,
    onPlate: 1,
    covered: 1,
    mirrored: false,
    pairs: false,
    twinNeeds: false,
    onArm: false,
    offArm: false,
    setBack: 0,
    far: 1,
    hides: 0,
    around: 1,
    aside: 0,
  };
  const score = (change: Partial<ISpot>) => spotScore({ ...spot, ...change })!;

  it('refuses a gun well off the centre line where there is one side', () => {
    expect(score({ aside: 0.1 })).toBe(score({}));
    expect(score({ aside: 0.7 })).toBeLessThan(LOOKS_LIMIT);
    expect(score({ aside: 1.7, neighbors: [] })).toBeGreaterThan(LOOKS_LIMIT);
  });

  it('counts a spot alone, away from the first gun, as out of line', () => {
    const off = (change: Partial<ISpot>) =>
      score({ plate: undefined, ...change });
    expect(off({})).toBeLessThan(off({ neighbors: [] }));
    // With no gun in the location there is nothing to line up with.
    expect(off({ neighbors: [], far: 0 })).toBeLessThan(off({}));
  });

  it('counts set back twice on an arm', () => {
    const setBack = (onArm: boolean) =>
      score({ onArm, setBack: 6 }) - score({ onArm });
    expect(setBack(true)).toBeCloseTo(2 * setBack(false));
  });

  it('does not let mirroring make a stuck on spot good', () => {
    const stuck = { offArm: true, setBack: 8, neighbors: [] };
    const faults = (mirrored: boolean) =>
      spotFaults({ ...spot, ...stuck, mirrored })!;
    expect(faults(true)).toBe(faults(false));
    // It still ranks the better of two spots.
    expect(score({ ...stuck, mirrored: true })).toBeLessThan(faults(true));
  });

  it('refuses a spot inside a gun which is there', () => {
    expect(spotScore({ ...spot, z: 0 })).toBeUndefined();
  });

  it('likes a gun stacked on the first better than one askew', () => {
    expect(score({})).toBeLessThan(score({ x: 1.2 }));
  });

  it('likes it straight, mirrored and on the outer arm', () => {
    expect(score({})).toBeLessThan(score({ angle: 8 }));
    expect(score({ mirrored: true })).toBeLessThan(score({}));
    expect(score({ pairs: true })).toBeLessThan(score({}));
    expect(score({})).toBeLessThan(score({ offArm: true }));
    // Where the other side needs a gun too, a spot it cannot copy is worse.
    expect(score({})).toBeLessThan(score({ twinNeeds: true }));
    expect(score({ twinNeeds: true, pairs: true })).toBe(
      score({ pairs: true }),
    );
  });

  it('likes it near the first gun, on armor, with nothing hidden', () => {
    expect(score({})).toBeLessThan(score({ far: 4 }));
    // Farther still counts against an arm gun.
    expect(score({ far: 4 })).toBeLessThan(score({ far: 4, onArm: true }));
    expect(score({})).toBeLessThan(score({ hides: 0.3 }));
    expect(score({})).toBeLessThan(score({ around: 0.2 }));
    expect(score({ setBack: 10 })).toBeLessThan(score({ setBack: 20 }));
  });

  it('puts a good spot under the limit and a stuck on one above it', () => {
    expect(score({})).toBeLessThan(LOOKS_LIMIT);
    // A shoulder spot: off the forearm, far from the arm gun and behind it.
    const shoulder = {
      onArm: true,
      offArm: true,
      far: 4,
      setBack: 8,
      neighbors: [],
    };
    expect(score(shoulder)).toBeGreaterThan(LOOKS_LIMIT);
    const why = spotCosts({ ...spot, ...shoulder })!;
    expect(why.map(([name]) => name)).toEqual(
      expect.arrayContaining([
        'not on the part of the arm which carries its gun',
        'set back behind the first gun',
      ]),
    );
    expect(why.reduce((sum, [, cost]) => sum + cost, 0)).toBeCloseTo(
      score(shoulder),
    );
  });

  it('dislikes a gun set back more than one which stands out', () => {
    const behind = score({ neighbors: [{ ...first, behind: 2 }] });
    const ahead = score({ neighbors: [{ ...first, behind: -2 }] });
    expect(ahead).toBeLessThan(behind);
    expect(score({})).toBeLessThan(score({ setBack: 5 }));
  });

  it('turns a gun only as a committed first gun is turned', () => {
    const straight = turned(HardpointFacing.FRONT, 0, 0);
    expect(straight.forward).toEqual([0, 1, 0]);
    expect(turned(HardpointFacing.REAR, 0, 0).forward).toEqual([0, -1, 0]);
    const seats = (degrees: number, extra = false) =>
      [
        {
          extraPoint: extra ? {} : undefined,
          anchor: {
            rest: turned(HardpointFacing.FRONT, degrees, 0),
          },
        },
      ] as unknown as Parameters<typeof aimsFor>[1];
    const angles = (guns: Parameters<typeof aimsFor>[1]) =>
      aimsFor(HardpointFacing.FRONT, guns).map((a) => [a.forward[0], a.angle]);
    expect(angles([])).toEqual([[0, 0]]);
    // Parallel to the first gun counts as straight, straight ahead then not.
    const [lent, ahead] = angles(seats(8));
    expect(lent[0]).toBeCloseTo(Math.sin((8 * Math.PI) / 180));
    expect(lent[1]).toBe(0);
    expect(ahead[0]).toBe(0);
    expect(ahead[1]).toBeCloseTo(8);
    // Too crooked to copy, and a new point never lends its direction.
    expect(angles(seats(22))).toEqual([[0, 0]]);
    expect(angles(seats(8, true))).toEqual([[0, 0]]);
  });

  it('pairs a location with its other side', () => {
    expect(mirrored(MechLocation.LEFT_TORSO)).toBe(MechLocation.RIGHT_TORSO);
    expect(mirrored(MechLocation.CENTER_TORSO)).toBeUndefined();
  });
});

describe('an entry without a spot', () => {
  const proved = {
    rows: [
      {
        stockId: 'one',
        loadout: [
          {
            instanceId: 'a',
            name: 'Medium Laser',
            location: MechLocation.LEFT_ARM,
          },
        ],
      },
    ],
  } as unknown as Parameters<typeof unsolvedGap>[0];
  const gap = {
    body: 'print',
    variant: 'one',
    gun: 'Medium Laser',
    location: MechLocation.LEFT_ARM,
    kind: StockGapKind.Missing,
  };
  const note = {
    location: MechLocation.LEFT_ARM,
    facing: HardpointFacing.FRONT,
    aims: 1,
    looked: 9,
    tried: 0,
    outOfTime: false,
    byPerson: 0,
    refused: new Map<string, number>(),
    failed: new Map<string, number>(),
    poor: {
      score: 12.25,
      origin: [1.234, 2, 3] as const,
      section: 'left-shoulder',
      costs: [
        ['set back behind the first gun', 5],
        ['not on the part of the arm which carries its gun', 6],
      ] as const,
    },
  };
  const said = (tried: number, failed = 2) =>
    unsolvedGap(proved, gap, {
      notes: new Map([
        [
          'Left Arm|front',
          { ...note, tried, failed: new Map(failed ? [['x', failed]] : []) },
        ],
      ]),
      stuck: new Map(),
    });

  it('says that a reviewed pair holds a shared gun', () => {
    const { reason } = unsolvedGap(
      proved,
      { ...gap, kind: StockGapKind.Shared },
      { notes: new Map(), stuck: new Map() },
    );
    expect(reason).toContain('reviewed pair');
  });

  it('names the best spot which was refused for its looks', () => {
    const { reason } = said(0);
    expect(reason).toContain('no good-looking spot');
    expect(reason).toContain('1.23, 2.00, 3.00 on left-shoulder');
    expect(reason).toContain('12.3');
    expect(reason).toContain('not on the part of the arm');
  });

  it('names it too when the spots tried before went to other guns', () => {
    expect(said(3, 0).reason).toContain('no good-looking spot');
  });

  it('keeps the live check as the reason when spots were tried', () => {
    const { reason, searched } = said(3);
    expect(reason).toContain('not found: most often x');
    expect(searched).toContain('1.23, 2.00, 3.00 on left-shoulder');
  });
});

describe('what a person has decided', () => {
  const temp = () => mkdtempSync(join(tmpdir(), 'gun-points-review-'));
  const origin = [1, 2, 3];
  const refusal = { origin, location: 'Left Torso', why: 'on a joint' };

  it('is read from the options, or from the review folder if present', () => {
    const argv = ['--out', 'o', '--keep', 'k', '--refuse', 'r.json', 'a'];
    expect(parseArguments(argv)).toMatchObject({
      keep: 'k',
      refuse: 'r.json',
    });
    const dir = temp();
    try {
      expect(reviewInputs({}, dir)).toEqual({});
      mkdirSync(join(dir, 'keep'));
      writeFileSync(join(dir, 'refuse.json'), '{}');
      expect(reviewInputs({}, dir)).toEqual({
        keep: join(dir, 'keep'),
        refuse: join(dir, 'refuse.json'),
      });
      expect(reviewInputs({ keep: 'mine' }, dir).keep).toBe('mine');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a refuse file it cannot follow', () => {
    const dir = temp();
    const file = join(dir, 'refuse.json');
    const read = (content: unknown) => {
      writeFileSync(file, JSON.stringify(content));
      return readRefused(file);
    };
    try {
      expect(read({ a: [refusal] })).toEqual({ a: [refusal] });
      for (const bad of [
        { origin: [1, 2], location: 'Left Torso', why: 'w' },
        { origin, location: 'Left Elbow', why: 'w' },
        { origin, location: 'Left Torso' },
      ])
        expect(() => read({ a: [bad] })).toThrow(/a, entry 1/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exits 2 for a keep folder or refuse file which is not there', async () => {
    const said = jest.spyOn(process.stderr, 'write').mockReturnValue(true);
    const missing = join(tmpdir(), 'no-such-gun-points-input');
    for (const option of ['--keep', '--refuse'])
      expect(await main(['--out', 'o', option, missing, 'dart-drt-6t'])).toBe(
        2,
      );
    said.mockRestore();
  });
});

describe('spots a person refused', () => {
  itWithModels(
    'are counted beside the tries, never among them (dart-drt-6t)',
    async () => {
      const mech = await prepareMech('dart-drt-6t');
      const [first] = customMountSeats(mech.tables.studio).filter(
        (s) => s.location === MechLocation.CENTER_TORSO,
      );
      // A grid which leaves no place of the center torso unrefused.
      const steps = Array.from({ length: 15 }, (_, i) => 1.5 * (i - 7));
      const refused = steps.flatMap((x) =>
        steps.flatMap((y) =>
          steps.map((z) => ({
            origin: first.anchor.rest.origin.map((v, i) => v + [x, y, z][i]),
            location: first.location,
            why: 'test',
          })),
        ),
      );
      const search = searchPoints(mech, 600, refused);
      const said = mech.live.gaps.map((gap) => unsolvedGap(mech, gap, search));
      expect(said.length).toBeGreaterThan(0);
      for (const { reason, searched } of said) {
        for (const [, failed, tried] of `${reason} ${searched}`.matchAll(
          /(\d+) of (\d+) spots tried/g,
        ))
          expect(Number(failed)).toBeLessThanOrEqual(Number(tried));
        expect(reason).toContain('a person refused');
        expect(searched).toMatch(/Refused by a person: [1-9]/);
      }
    },
    600_000,
  );
});

describe('the time of a print', () => {
  it('leaves a slow print time enough to finish its search', () => {
    // At 170 s a slower machine cut a search which a faster one ended.
    expect(
      parseArguments(['--out', 'here', 'a']).seconds,
    ).toBeGreaterThanOrEqual(600);
  });

  itWithModels(
    'is said to have ended a search which it cut short',
    async () => {
      const mech = await prepareMech('dart-drt-6t');
      expect(searchPoints(mech, 600).outOfTime).toBe(false);
      expect(searchPoints(mech, 0.000001).outOfTime).toBe(true);
    },
    240_000,
  );
});

describe('what the armor refuses', () => {
  /** A flat wall of right torso, 8 wide and high, facing forward at 5. */
  function wall(missing: (x: number, z: number) => boolean): ISeatView {
    const width = 16,
      density = 2;
    const depth = new Float32Array(width * width).fill(-Infinity);
    const samples: (ISeatSample | undefined)[] = Array(width * width);
    for (let p = 0; p < width * width; p++) {
      const x = -4 + ((p % width) + 0.5) / density;
      const z = 4 - (Math.floor(p / width) + 0.5) / density;
      if (missing(x, z)) continue;
      depth[p] = 5;
      samples[p] = {
        pixel: p,
        at: [x, 5, z],
        location: MechLocation.RIGHT_TORSO,
        section: 'right-torso',
      } as unknown as ISeatSample;
    }
    const found = samples.filter((s): s is ISeatSample => s !== undefined);
    return {
      forward: [0, 1, 0],
      up: [0, 0, 1],
      width,
      density,
      depth,
      samples,
      visible: new Map([[MechLocation.RIGHT_TORSO, found]]),
    };
  }
  const square = { x0: -1, x1: 1, z0: -1, z1: 1 };
  const shape: IGunShape = {
    claim: { width: 2, height: 2, length: 4 },
    section: square,
    breech: square,
    outline: [-0.5, 0.5].flatMap((x) =>
      [-0.5, 0.5].map((z) => ({ x, z, rear: 0, allow: 1 })),
    ),
    breechPoints: [],
    allow: 1,
  };
  const at = (view: ISeatView, x: number, z: number, location?: MechLocation) =>
    footprint(faceOf(view), shape, x, z, location ?? MechLocation.RIGHT_TORSO);

  it('takes a gun on flat armor, just inside it', () => {
    const foot = at(
      wall(() => false),
      0,
      0,
    );
    expect(typeof foot).toBe('object');
    if (typeof foot === 'string') return;
    expect(foot.depth).toBeLessThan(5);
    expect(foot.depth).toBeGreaterThan(4);
  });

  it('refuses another location and a hole under the rear end', () => {
    const whole = wall(() => false);
    expect(at(whole, 0, 0, MechLocation.LEFT_TORSO)).toBe(Refusal.Elsewhere);
    expect(
      at(
        wall((x) => x > 0.5),
        0,
        0,
      ),
    ).toBe(Refusal.Hole);
  });

  it('holds a point inside a box and not one in front of it', () => {
    const box = new BoxGeometry(2, 2, 2).toNonIndexed();
    const positions = box.getAttribute('position').array as Float32Array;
    const indices = Uint32Array.from(
      { length: positions.length / 3 },
      (_, i) => i,
    );
    const tree = meshTree([{ positions, indices }]);
    const along = new Vector3(0, 1, 0);
    expect(isBuried(tree, new Vector3(0.2, 0, 0.1), along)).toBe(true);
    expect(isBuried(tree, new Vector3(0.2, 1.5, 0.1), along)).toBe(false);
  });
});

describe('one small print', () => {
  itWithModels(
    'gets a second center torso point which the gallery accepts',
    async () => {
      const out = mkdtempSync(join(tmpdir(), 'gun-points-test-'));
      try {
        const report = await findPoints('dart-drt-6t', out, 120);
        expect(report.entriesBefore).toBe(3);
        expect(report.entriesAfter).toBe(0);
        expect(report.solved.map((s) => s.seatId)).toEqual(
          Array(3).fill('ct-front-extra-1'),
        );
        // The file has the format the gallery reads.
        const file = JSON.parse(
          readFileSync(join(out, 'dart-drt-6t.points.json'), 'utf8'),
        );
        expect(file.body).toBe('dart-drt-6t');
        expect(file.seats.map((s: { id: string }) => s.id)).toContain(
          'ct-front-extra-1',
        );
        expect(existsSync(join(out, 'dart-drt-6t.png'))).toBe(true);
        // Every gun which takes the new point, those of variants it was not
        // searched for too, has its back in the armor.
        writeFileSync(join(out, 'dart-drt-6t.json'), JSON.stringify(file));
        const plain = await prepareMech('dart-drt-6t');
        const proved = await prepareMech('dart-drt-6t', out);
        const before = hangingReport(plain.rows, []).found;
        expect(hangingReport(proved.rows, before).failures).toEqual([]);
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    },
    240_000,
  );
});

describe('a kept and a refused point', () => {
  itWithModels(
    'keeps the one exactly and finds no new one near the other',
    async () => {
      const temp = mkdtempSync(join(tmpdir(), 'gun-points-test-'));
      const [first, second, third] = ['1', '2', '3'].map((n) => join(temp, n));
      for (const dir of [first, second, third]) mkdirSync(dir);
      const seats = (dir: string) =>
        (
          JSON.parse(
            readFileSync(join(dir, 'dart-drt-6t.points.json'), 'utf8'),
          ) as { seats: ISeatPoint[] }
        ).seats;
      try {
        await findPoints('dart-drt-6t', first, 120);
        const [point] = seats(first);
        const again = await findPoints('dart-drt-6t', second, 120, {
          keep: first,
        });
        expect(seats(second)).toEqual([point]);
        expect(again.kept).toEqual([point.id]);
        expect([again.entriesBefore, again.entriesAfter]).toEqual([3, 0]);
        expect(again.solved.map((s) => s.seatId)).toEqual(
          Array(3).fill(point.id),
        );

        const refuse = join(temp, 'refuse.json');
        const { origin } = point.anchor.rest;
        writeFileSync(
          refuse,
          JSON.stringify({
            'dart-drt-6t': [{ origin, location: point.location, why: 'test' }],
          }),
        );
        const other = await findPoints('dart-drt-6t', third, 120, { refuse });
        expect(other.refused).toBe(1);
        if (existsSync(join(third, 'dart-drt-6t.points.json')))
          for (const { anchor } of seats(third))
            expect(
              Math.hypot(...anchor.rest.origin.map((v, i) => v - origin[i])),
            ).toBeGreaterThan(1.5);
      } finally {
        rmSync(temp, { recursive: true, force: true });
      }
    },
    600_000,
  );
});

describe('the quick check and the proof', () => {
  // The gallery once fitted the board seats against a studio table which
  // already held the points, so its proof refused what the search had passed.
  itWithModels.each(['bruin-standard', 'excalibur-standard'])(
    'judge the same seats on %s',
    async (id) => {
      const mech = await prepareMech(id);
      const { points, tables } = searchPoints(mech, 120);
      expect(points.length).toBeGreaterThan(0);
      const out = mkdtempSync(join(tmpdir(), 'gun-points-test-'));
      try {
        writeFileSync(
          join(out, id + '.json'),
          JSON.stringify({
            body: id,
            surfaceHash: mech.surfaceHash,
            seats: points,
          }),
        );
        const proved = await prepareMech(id, out);
        for (const level of [MountLevel.Studio, MountLevel.Board])
          expect(customMountSeats(proved.tables[level])).toEqual(
            customMountSeats(tables[level]),
          );
        expect(without(proved.live.faults, mech.live.faults, String)).toEqual(
          [],
        );
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    },
    240_000,
  );
});

describe('a seat which would be moved off its support', () => {
  itWithModels(
    'is seen by the support measure, the seat checks and the proof',
    async () => {
      const id = 'trebaruna-tr-xb';
      const mech = await prepareMech(id);
      const judge = createJudge(mech);
      const seat = customMountSeats(mech.tables.studio).find(
        (s) => s.id === 'lt-front',
      )!;
      // The move which was once counted as solved: straight up.
      const { forward, up, origin } = seat.anchor.rest;
      const lifted = [origin[0], origin[1], origin[2] + 3.8] as const;
      const point = {
        ...seatPoint(seat, { forward, up }, { studio: lifted, board: lifted }),
        existing: true,
        moved: { from: origin, why: 'test' },
      };

      const spots = createSpots(mech);
      const styles = loadoutGroups(mech).flatMap((group) =>
        judge
          .arrange(mech.tables, group)
          .placed.filter((p) => p.seatId === seat.id)
          .map((p) => p.gun.style),
      );
      const shape = gunShape([...new Set(styles)], {
        tonnage: mech.tonnage,
        chassisId: id,
      });
      const face = spots.face(MountLevel.Studio, { forward, up, angle: 0 })!;
      const rests = (at: readonly number[]) => {
        const [x, depth, z] = face.local(at);
        return spots.bearing(MountLevel.Studio, face, seat, shape, x, depth, z);
      };
      expect(noLessSupported(rests(origin), rests(lifted))).toBe(false);
      const state = createState(mech, 60);
      const move = (z: number) =>
        shifted(state, { seat, x: 0, along: 0, z }, shape, true);
      expect(move(0)).toBeDefined();
      expect(move(3.8)).toBeUndefined();

      expect(judge.sound(mech.tables)).toBe(true);
      const trial = judge.tables([point]);
      expect(typeof trial).not.toBe('string');
      if (typeof trial === 'string') return;
      expect(judge.sound(trial)).toBe(false);

      const out = mkdtempSync(join(tmpdir(), 'gun-points-test-'));
      try {
        writeFileSync(
          join(out, id + '.json'),
          JSON.stringify({
            body: id,
            surfaceHash: mech.surfaceHash,
            seats: [point],
          }),
        );
        const moved = await prepareMech(id, out);
        expect(moved.live.faults).toContain('check:registration');
        expect(addsNothing(mech.live, moved.live)).toBe(false);
      } finally {
        rmSync(out, { recursive: true, force: true });
      }

      // A search which runs out of time does not claim to have tried all.
      const reasons = [...searchPoints(mech, 0.001).stuck.values()];
      expect(reasons.length).toBeGreaterThan(0);
      for (const reason of reasons) expect(reason).toContain('time limit');
    },
    240_000,
  );

  itWithModels(
    'is not moved off its collar, however well the armor holds it',
    async () => {
      const mech = await prepareMech('jaguar-2');
      const { tables } = searchPoints(mech, 120);
      expect(createJudge(mech).sound(tables)).toBe(true);
    },
    240_000,
  );
});
