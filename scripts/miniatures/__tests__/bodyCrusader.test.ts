/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { crusader } from '../bodies/crusader';
import list from '../bodies/crusader/parts.json';
import {
  areaOf,
  areaVector,
  bounds,
  type IBounds,
  windingAt,
} from '../bodies/measure';
import { add, mul, sub, toIndexed, unit, type Vec3 } from '../bodies/mesh';
import { rayHits } from '../gallery/rayHits';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';

const names = crusader.parts.map(([name]) => name);
const painted = (material: M) =>
  names.filter((name) => crusader.finish(name).material === material);

describe('Crusader parts', () => {
  it('has a visor and two fists, but no weapon', () => {
    expect(names).toHaveLength(260);
    expect(painted(M.Eye)).toEqual(['hd-glass-visor']);
    for (const side of ['la', 'ra'])
      for (const part of ['finger', 'knuckle', 'mid', 'tip'])
        expect(
          names.filter((name) => name.startsWith(`${side}-hand-${part}-`)),
        ).toHaveLength(4);
    expect(
      names.filter((name) =>
        /weapon|gun|barrel|muzzle|cannon|laser|missile|rocket|tube/i.test(name),
      ),
    ).toEqual([]);
  });

  it('paints joints, vents and open launchers dark, and leaves the plates armor', () => {
    expect(painted(M.Frame)).toHaveLength(88);
    expect(painted(M.Frame)).toEqual(
      expect.arrayContaining([
        'ct-frame-neck',
        'ct-frame-waist',
        'lt-frame-stack',
        'rt-frame-vent-high',
        'la-frame-hand-core',
        'la-frame-housing',
        'ra-frame-housing',
        'la-frame-palm',
        'ra-frame-elbow',
        'll-frame-hip-box',
        'rl-frame-hip-box',
        'll-frame-knee',
        'rl-frame-ankle',
      ]),
    );
    expect(painted(M.Weapon).sort()).toEqual([
      'la-elbow-bearing-in',
      'la-elbow-bearing-out',
      'll-knee-bearing-in',
      'll-knee-bearing-out',
      'ra-elbow-bearing-in',
      'ra-elbow-bearing-out',
      'rl-knee-bearing-in',
      'rl-knee-bearing-out',
    ]);
    expect(painted(M.Armor)).toEqual(
      expect.arrayContaining([
        'hd-crest',
        'hd-visor-surround',
        'ct-bridge',
        'lt-stack',
        'la-hand-back',
        'ra-hand-thumb',
        'la-housing',
        'll-hip-box',
        'll-hip-plate',
        'rl-calf-rib-0',
        'rl-toe-in',
      ]),
    );
  });

  it('has the same parts on both sides', () => {
    const on = (side: string) =>
      names
        .filter((name) => RegExp(`^${side}[tal]-`).test(name))
        .map((name) => name.slice(1))
        .sort();
    expect(on('l')).toHaveLength(115);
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
      'ct-belly',
      'ct-bridge',
      'ct-core',
      'ct-core-low',
      'ct-frame-collar',
      'ct-frame-neck',
      'ct-frame-patch',
      'ct-spine',
    ]);
    for (const name of names.filter((n) => !n.startsWith('ct-')))
      expect([name, crusader.finish(name).group]).toEqual([
        name,
        /^[lr]l-/.test(name) ? G.Lower : G.Upper,
      ]);
  });
});

describeSoundBody('crusader', list);

describeBody('crusader', ({ body, parts }) => {
  const matching = (pattern: RegExp) =>
    parts.filter((p) => pattern.test(p.name));
  const box = (pattern: RegExp): IBounds => {
    const found = matching(pattern);
    if (!found.length) throw Error('Missing part ' + pattern);
    return bounds(found.flatMap((p) => p.mesh));
  };
  /** The first part that a ray meets, and how far away it is. */
  const firstHit = (from: Vec3, ray: Vec3) =>
    parts
      .flatMap(({ name, mesh }) => {
        const surface = {
          group: G.Upper,
          material: M.Armor,
          normals: new Float32Array(),
          ...toIndexed(mesh),
        };
        return rayHits([surface], from, ray).map((far) => ({ name, far }));
      })
      .sort((a, b) => a.far - b.far)[0];

  it('strides on two flat feet, the left one far in front', () => {
    for (const leg of ['ll', 'rl'])
      for (const part of ['frame-sole', 'heel', 'toe-in', 'toe-out'])
        expect(box(RegExp(`^${leg}-${part}$`)).lo[2]).toBeLessThan(0.05);
    const left = box(/^ll-toe-/),
      right = box(/^rl-toe-/);
    expect(left.hi[1] - right.hi[1]).toBeCloseTo(22.6, 0);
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
    for (const part of ['elbow-bearing-out', 'housing', 'hand-back']) {
      const left = box(RegExp(`^la-${part}$`)),
        right = box(RegExp(`^ra-${part}$`));
      expect(right.hi[2] - left.hi[2]).toBeCloseTo(4.6, 0);
    }
  });

  it('carries the raised rail of the skirt on its own left', () => {
    const at = (x: number) => firstHit([x, 100, 47.3], [0, -1, 0]);
    const left = at(-2.9),
      right = at(2.9);
    expect([left.name, right.name]).toEqual(['ct-tab', 'ct-tab']);
    expect(right.far - left.far).toBeGreaterThan(0.8);
  });

  it('shows one tall pane behind the frame of the visor', () => {
    const ahead = (x: number, z: number) => firstHit([x, 100, z], [0, -1, 0]);
    const pane = [83, 85.5, 87].map((z) => ahead(-0.7, z));
    expect(pane.map((s) => s.name)).toEqual(Array(3).fill('hd-glass-visor'));
    const sides = [-4, 2.75].map((x) => ahead(x, 85.5));
    expect(sides.map((s) => s.name)).toEqual(
      Array(2).fill('hd-visor-surround'),
    );
    for (const side of sides)
      expect(pane[1].far - side.far).toBeGreaterThan(0.3);
    expect([ahead(-0.7, 82).name, ahead(-0.7, 88).name]).toEqual([
      'hd-jaw',
      'hd-plate',
    ]);
  });

  // Two paints in one plane flicker. Just outside such a face is open air, just
  // behind it is a part of another paint. A line where two parts cross also
  // counts a little, so each part may have a small area of it. The undersides
  // of the feet stand on the ground and are left out.
  it('has no face in the same plane as a face of another paint', () => {
    const HAIR = 0.002;
    const paint = (name: string) => body.finish(name).material;
    const solid = windingAt(parts.flatMap((p) => p.mesh));
    const others = new Map(
      [...new Set(parts.map((p) => paint(p.name)))].map((own) => [
        own,
        windingAt(
          parts.filter((p) => paint(p.name) !== own).flatMap((p) => p.mesh),
        ),
      ]),
    );
    const shared = parts.map(({ name, mesh }) => {
      let area = 0;
      for (const t of mesh) {
        const size = areaOf([t]);
        if (size < 0.01 || t.every((v) => v[2] < 0.01)) continue;
        const out = mul(unit(areaVector(t)), HAIR);
        const n = Math.ceil(Math.sqrt(size / 0.1));
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n - i; j++) {
            const u = (i + 0.33) / n,
              v = (j + 0.33) / n;
            const spot = add(
              add(mul(t[0], 1 - u - v), mul(t[1], u)),
              mul(t[2], v),
            );
            if (
              solid(add(spot, out)) === 0 &&
              others.get(paint(name))!(sub(spot, out)) > 0
            )
              area += (2 * size) / (n * (n + 1));
          }
      }
      return { name, area };
    });
    expect(shared.filter((s) => s.area > 1)).toEqual([]);
  });

  // Each opening: its dark floor, the part around it, the way out, a point
  // in the opening, a point beside it, and how deep it must be.
  it.each<[string, string, Vec3, Vec3, Vec3, number]>([
    [
      'la-frame-housing',
      'la-housing',
      [0, 1, 0],
      [-33.6, 23, 69.5],
      [-33.6, 23, 70.5],
      1,
    ],
    [
      'ra-frame-housing',
      'ra-housing',
      [0, 1, 0],
      [37.05, 23, 74],
      [37.05, 23, 75],
      1,
    ],
    [
      'la-frame-palm',
      'la-housing',
      [0, 1, 0],
      [-33.6, 17, 67],
      [-33.6, 17, 68],
      6.5,
    ],
    [
      'ra-frame-palm',
      'ra-housing',
      [0, 1, 0],
      [37.05, 17, 71.5],
      [37.05, 17, 72.5],
      6.5,
    ],
    [
      'll-frame-hip-box',
      'll-hip-box',
      [0, 1, 0],
      [-18.4, 8.7, 53.2],
      [-21.4, 8.7, 53.2],
      1,
    ],
    [
      'rl-frame-hip-box',
      'rl-hip-box',
      [0, 1, 0],
      [18.4, 5.7, 53.2],
      [21.4, 5.7, 53.2],
      1,
    ],
    [
      'll-frame-hip-lamp',
      'll-hip-plate',
      [0, 1, 0],
      [-8.1, 10.3, 54.96],
      [-9.9, 10.3, 54.96],
      1,
    ],
    [
      'rl-frame-hip-lamp',
      'rl-hip-plate',
      [0, 1, 0],
      [8.1, 7.3, 54.96],
      [9.9, 7.3, 54.96],
      1,
    ],
    [
      'lt-frame-stack',
      'lt-stack',
      [-0.014, -0.804, 0.594],
      [-11.47, -7.78, 96.3],
      [-12.02, -7.77, 96.3],
      0.7,
    ],
    [
      'lt-frame-vent-high',
      'lt-pack',
      [0.003, -0.999, -0.035],
      [-8.96, -15.49, 73.38],
      [-7.81, -15.48, 73.38],
      0.6,
    ],
    [
      'll-frame-vent-out-high',
      'll-calf-out',
      [-0.849, -0.41, 0.335],
      [-22.56, 6.16, 21.71],
      [-22.23, 5.48, 21.71],
      0.8,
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
