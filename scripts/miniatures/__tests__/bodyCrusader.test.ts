/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { crusader } from '../bodies/crusader';
import list from '../bodies/crusader/parts.json';
import { bounds, type IBounds } from '../bodies/measure';
import { add, mul, unit, type Vec3 } from '../bodies/mesh';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';
import { partHits } from './bodySurface.test-support';

const names = crusader.parts.map(([name]) => name);
const painted = (material: M) =>
  names.filter((name) => crusader.finish(name).material === material);

describe('Crusader parts', () => {
  it('has a visor and two fists, but no weapon', () => {
    expect(names).toHaveLength(195);
    expect(painted(M.Eye)).toEqual(['hd-glass']);
    for (const side of ['la', 'ra']) {
      expect(
        names.filter((name) => name.startsWith(`${side}-finger-`)),
      ).toHaveLength(4);
      expect(names).toEqual(
        expect.arrayContaining([
          `${side}-thumb`,
          `${side}-thumb-tip`,
          `${side}-frame-palm`,
        ]),
      );
    }
    expect(
      names.filter((name) =>
        /weapon|gun|barrel|muzzle|cannon|laser|missile|rocket|tube/i.test(name),
      ),
    ).toEqual([]);
  });

  it('separates dark recesses, exposed metal and armor', () => {
    expect(painted(M.Frame)).toHaveLength(45);
    expect(painted(M.Frame)).toEqual(
      expect.arrayContaining([
        'ct-frame-waist',
        'ct-frame-recess',
        'hd-frame-face',
        'lt-frame-exhaust-72-0',
        'rt-frame-exhaust-67-2',
        'la-frame-socket',
        'ra-frame-socket',
        'ra-frame-palm',
        'll-frame-bay',
        'rl-frame-bay',
        'll-frame-vent-out-0',
        'rl-frame-arch',
      ]),
    );
    expect(painted(M.Weapon)).toHaveLength(14);
    expect(painted(M.Weapon)).toEqual(
      expect.arrayContaining([
        'la-bearing-inner',
        'ra-bearing-outer',
        'la-bearing-strut-b',
        'ra-upper-rim',
        'll-bearing-out',
        'rl-bearing-in',
      ]),
    );
    expect(painted(M.Armor)).toEqual(
      expect.arrayContaining([
        'hd-crest',
        'hd-cheek-l',
        'ct-bridge-plate',
        'lt-fin',
        'la-housing',
        'ra-rail-outer',
        'la-finger-2',
        'ra-thumb',
        'll-pod',
        'rl-hip-plate',
        'll-greave',
        'rl-toe-right',
      ]),
    );
  });

  it('has the same parts on both sides', () => {
    const on = (side: string) =>
      names
        .filter((name) => RegExp(`^${side}[tal]-`).test(name))
        .map((name) => name.slice(1))
        .sort();
    expect(on('l')).toHaveLength(80);
    expect(on('l')).toEqual(on('r'));
  });

  it('turns the belly and the chest above the belt', () => {
    expect(
      names
        .filter(
          (name) =>
            name.startsWith('ct-') && crusader.finish(name).group === G.Upper,
        )
        .sort(),
    ).toEqual([
      'ct-abdomen',
      'ct-belly',
      'ct-bridge',
      'ct-bridge-plate',
      'ct-frame-recess',
      'ct-lower-back',
      'ct-spine',
    ]);
    expect(
      names.filter((name) => name.startsWith('ct-pelvis-joint-')),
    ).toHaveLength(12);
    for (const name of names.filter((n) => !n.startsWith('ct-')))
      expect([name, crusader.finish(name).group]).toEqual([
        name,
        /^[lr]l-/.test(name) ? G.Lower : G.Upper,
      ]);
  });
});

describeSoundBody('crusader', list);

describeBody('crusader', ({ parts }) => {
  const matching = (pattern: RegExp) =>
    parts.filter((p) => pattern.test(p.name));
  const box = (pattern: RegExp): IBounds => {
    const found = matching(pattern);
    if (!found.length) throw Error('Missing part ' + pattern);
    return bounds(found.flatMap((p) => p.mesh));
  };
  const hits = partHits(parts);
  /** The first part that a ray meets, and how far away it is. */
  const firstHit = (from: Vec3, ray: Vec3) => hits(from, ray)[0];

  it('strides on two flat feet, the left one far in front', () => {
    for (const leg of ['ll', 'rl'])
      for (const part of ['foot', 'heel'])
        expect(box(RegExp(`^${leg}-${part}$`)).lo[2]).toBeLessThan(0.05);
    const left = box(/^ll-toe-/),
      right = box(/^rl-toe-/);
    expect(left.hi[1] - right.hi[1]).toBeCloseTo(22.4, 1);
    expect(right.lo[0] - left.hi[0]).toBeGreaterThan(25);
  });

  it('keeps every part on its own side', () => {
    const wrong = parts.filter(({ name, mesh }) => {
      const side = /^r[atl]-/.test(name) ? 1 : /^l[atl]-/.test(name) ? -1 : 0;
      const { lo, hi } = bounds(mesh);
      return side !== 0 && side * (lo[0] + hi[0]) <= 0;
    });
    expect(wrong.map((p) => p.name)).toEqual([]);
  });

  it('holds the right forearm higher than the left one', () => {
    for (const part of ['elbow', 'housing', 'frame-palm', 'finger-3']) {
      const left = box(RegExp(`^la-${part}$`)),
        right = box(RegExp(`^ra-${part}$`));
      expect(right.hi[2] - left.hi[2]).toBeCloseTo(4.45, 1);
    }
  });

  it('exposes the knee bearing and raises the rail on the left of the skirt', () => {
    expect(firstHit([-100, 6, 37.5], [1, 0, 0]).name).toBe('ll-bearing-out');
    const at = (x: number) => firstHit([x, 100, 47.5], [0, -1, 0]);
    const left = at(-1),
      right = at(1);
    expect([left.name, right.name]).toEqual([
      'ct-pelvis-rail',
      'ct-pelvis-tab',
    ]);
    expect(right.far - left.far).toBeGreaterThan(0.7);
  });

  it('shows one tall pane between the raised cheek plates', () => {
    const ahead = (x: number, z: number) => firstHit([x, 100, z], [0, -1, 0]);
    const pane = [84, 86, 88].map((z) => ahead(-0.7, z));
    expect(pane.map((s) => s.name)).toEqual(Array(3).fill('hd-glass'));
    const sides = [-4.2, 2.9].map((x) => ahead(x, 86));
    expect(sides.map((s) => s.name)).toEqual(['hd-cheek-l', 'hd-cheek-r']);
    for (const side of sides)
      expect(pane[1].far - side.far).toBeGreaterThan(0.5);
    expect([ahead(-0.7, 82.8).name, ahead(-0.7, 90).name]).toEqual([
      'hd-jaw',
      'hd-brow',
    ]);
  });

  // Each opening: its dark floor, the part around it, the way out, a point
  // in the opening, a point beside it, and how deep it must be.
  it.each<[string, string, Vec3, Vec3, Vec3, number]>([
    [
      'la-frame-socket',
      'la-housing',
      [0, 1, 0],
      [-33.5, 20, 65],
      [-38.7, 20, 65],
      3,
    ],
    [
      'ra-frame-socket',
      'ra-housing',
      [0, 1, 0],
      [36.5, 20, 69.5],
      [41.8, 20, 69.5],
      3,
    ],
    [
      'll-frame-bay',
      'll-pod',
      [0, 1, 0],
      [-15.5, 15, 55.5],
      [-17.5, 15, 55.5],
      0.7,
    ],
    [
      'rl-frame-bay',
      'rl-pod',
      [0, 1, 0],
      [17.5, 15, 60.35],
      [16, 15, 60.35],
      0.6,
    ],
    [
      'll-frame-lamp',
      'll-hip-plate',
      [0, 1, 0],
      [-7.4, 15, 55.5],
      [-9.5, 15, 55.5],
      0.7,
    ],
    [
      'rl-frame-lamp',
      'rl-hip-plate',
      [0, 1, 0],
      [9.8, 15, 55.5],
      [7.7, 15, 55.5],
      0.6,
    ],
    [
      'lt-frame-exhaust-72-0',
      'lt-pack',
      [0, -1, 0],
      [-10, -20, 73],
      [-7.4, -20, 73],
      0.5,
    ],
    [
      'll-frame-vent-out-0',
      'll-shin',
      [-1, 0, 0],
      [-26, 6.3, 23.5],
      [-26, 7.4, 23.5],
      0.7,
    ],
  ])(
    'opens to %s, deep below %s',
    (floor, edge, way, between, beside, depth) => {
      const outward = unit(way);
      const look = (at: Vec3) =>
        firstHit(add(at, mul(outward, 30)), mul(outward, -1));
      const inside = look(between),
        rim = look(beside);
      expect([inside.name, rim.name]).toEqual([floor, edge]);
      expect(inside.far - rim.far).toBeGreaterThan(depth);
    },
  );
});
