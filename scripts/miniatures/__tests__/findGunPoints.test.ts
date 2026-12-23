/**
 * The search which proposes connection points: its command line, how it ranks
 * spots, what it refuses in the armor, and one small print from end to end.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BoxGeometry, Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatSample, ISeatView } from '../gallery/seatProjection';
import type { IGunShape } from '../gunPoints/gunShape';

import { findPoints, main, openPrints, parseArguments } from '../findGunPoints';
import { faceOf, footprint, Refusal } from '../gunPoints/face';
import { addsNothing, without } from '../gunPoints/mech';
import { spotScore, type ISpot } from '../gunPoints/rank';
import { isBuried } from '../gunPoints/solid';
import { aimsFor, mirrored, turned } from '../gunPoints/spots';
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
    const before = { gaps: [gap], wrong: [] };
    expect(addsNothing(before, { gaps: [], wrong: [] })).toBe(true);
    expect(addsNothing(before, { gaps: [gap, gap], wrong: [] })).toBe(false);
    expect(addsNothing(before, { gaps: [], wrong: ['fault'] })).toBe(false);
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
    offForearm: false,
    setBack: 0,
  };
  const score = (change: Partial<ISpot>) => spotScore({ ...spot, ...change })!;

  it('refuses a spot inside a gun which is there', () => {
    expect(spotScore({ ...spot, z: 0 })).toBeUndefined();
  });

  it('likes a gun stacked on the first better than one askew', () => {
    expect(score({})).toBeLessThan(score({ x: 1.2 }));
  });

  it('likes it straight, mirrored and on the forearm', () => {
    expect(score({})).toBeLessThan(score({ angle: 8 }));
    expect(score({ mirrored: true })).toBeLessThan(score({}));
    expect(score({ pairs: true })).toBeLessThan(score({}));
    expect(score({})).toBeLessThan(score({ offForearm: true }));
  });

  it('dislikes a gun set back more than one which stands out', () => {
    const behind = score({ neighbors: [{ ...first, behind: 2 }] });
    const ahead = score({ neighbors: [{ ...first, behind: -2 }] });
    expect(ahead).toBeLessThan(behind);
    expect(score({})).toBeLessThan(score({ setBack: 5 }));
  });

  it('turns no gun far from straight, and follows the first gun', () => {
    const straight = turned(HardpointFacing.FRONT, 0, 0);
    expect(straight.forward).toEqual([0, 1, 0]);
    expect(turned(HardpointFacing.REAR, 0, 0).forward).toEqual([0, -1, 0]);
    const toed = turned(HardpointFacing.FRONT, 10, 0);
    const aims = aimsFor(HardpointFacing.FRONT, [
      { anchor: { rest: { forward: toed.forward, up: toed.up } } },
    ] as unknown as Parameters<typeof aimsFor>[1]);
    expect(aims[0]).toEqual({ forward: toed.forward, up: toed.up, angle: 0 });
    expect(Math.max(...aims.map((a) => a.angle))).toBeLessThanOrEqual(8);
  });

  it('pairs a location with its other side', () => {
    expect(mirrored(MechLocation.LEFT_TORSO)).toBe(MechLocation.RIGHT_TORSO);
    expect(mirrored(MechLocation.CENTER_TORSO)).toBeUndefined();
  });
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
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    },
    240_000,
  );
});
