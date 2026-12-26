/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { attachedGroups } from '../bodies/attach';
import { enforcer } from '../bodies/enforcer';
import list from '../bodies/enforcer/parts.json';
import {
  areaOf,
  areaVector,
  bounds,
  type IBounds,
  windingAt,
} from '../bodies/measure';
import {
  add,
  cross,
  dot,
  mul,
  sub,
  toIndexed,
  unit,
  type Mesh,
  type Vec3,
} from '../bodies/mesh';
import { partFinishes } from '../bodies/sculpted';
import { prepareSculpture } from '../convert';
import { rayHits } from '../gallery/rayHits';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';
import { ENFORCER_EXHAUSTS } from './enforcerExhausts.test-support';

const names = enforcer.parts.map(([name]) => name);
const painted = (material: M) =>
  names.filter((name) => enforcer.finish(name).material === material);

describe('Enforcer parts', () => {
  it('has a visor and a lamp, but no hand and no weapon', () => {
    expect(names).toHaveLength(265);
    expect(painted(M.Eye).sort()).toEqual(['hd-glass-lamp', 'hd-glass-visor']);
    expect(
      names.filter((name) =>
        /finger|hand|thumb|weapon|gun|barrel|muzzle|cannon|laser/i.test(name),
      ),
    ).toEqual([]);
  });

  it('paints joints, vents and the aerial dark, and leaves the plates armor', () => {
    expect(painted(M.Frame)).toHaveLength(97);
    expect(painted(M.Frame)).toEqual(
      expect.arrayContaining([
        'hd-frame-aerial',
        'hd-frame-neck',
        'ct-frame-waist',
        'ct-frame-vent-floor-l',
        'ct-frame-vent-floor-r',
        'lt-frame-housing',
        'rt-frame-cooler',
        'la-frame-slat-floor',
        'ra-frame-elbow',
        'll-frame-vent-floor',
        'rl-frame-vent-floor',
        'll-frame-hub-out',
        'rl-frame-knee',
      ]),
    );
    expect(painted(M.Weapon).sort()).toEqual([
      'hd-lamp-rim',
      'la-bearing',
      'ra-bearing',
    ]);
    expect(painted(M.Armor)).toEqual(
      expect.arrayContaining([
        'hd-brim',
        'hd-visor-surround',
        'ct-pack-vent-edge-l',
        'lt-housing-ring',
        'la-housing-core',
        'ra-housing-core',
        'ra-sleeve',
        'll-strap-edge-in',
        'rl-foot-edge',
      ]),
    );
  });

  it('turns the belly and the chest above the belt', () => {
    expect(
      names
        .filter(
          (name) =>
            name.startsWith('ct-') && enforcer.finish(name).group === G.Upper,
        )
        .sort(),
    ).toEqual([
      'ct-back',
      'ct-back-low',
      'ct-belly',
      'ct-belly-lip',
      'ct-belly-plate',
      'ct-block',
      'ct-block-high-l',
      'ct-block-high-r',
      'ct-block-low-l',
      'ct-block-low-r',
      'ct-block-mid',
      'ct-boss',
      'ct-chest',
      'ct-collar',
      'ct-frame-pack',
      'ct-frame-vent-1-l',
      'ct-frame-vent-1-r',
      'ct-frame-vent-2-l',
      'ct-frame-vent-2-r',
      'ct-frame-vent-3-l',
      'ct-frame-vent-3-r',
      'ct-frame-vent-floor-l',
      'ct-frame-vent-floor-r',
      'ct-frame-waist',
      'ct-pack-cap',
      'ct-pack-l',
      'ct-pack-r',
      'ct-pack-vent-edge-l',
      'ct-pack-vent-edge-r',
    ]);
    for (const name of names.filter((n) => !n.startsWith('ct-')))
      expect([name, enforcer.finish(name).group]).toEqual([
        name,
        /^[lr]l-/.test(name) ? G.Lower : G.Upper,
      ]);
  });
});

describeSoundBody('enforcer', list);

describeBody('enforcer', ({ body, parts, raw }) => {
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

  it('stands wide on both flat feet with the left one in front', () => {
    const left = box(/^ll-(foot-edge|spur-sole)/),
      right = box(/^rl-(foot-edge|spur-sole)/);
    for (const leg of ['ll', 'rl'])
      for (const part of ['foot-edge', 'heel-in', 'heel-out', 'spur-sole-back'])
        expect(box(RegExp(`^${leg}-${part}$`)).lo[2]).toBeLessThan(0.05);
    expect(left.hi[1]).toBeGreaterThan(right.hi[1] + 4);
    expect(right.lo[0] - left.hi[0]).toBeGreaterThan(15);
  });

  it('keeps every part on its own side', () => {
    const wrong = parts.filter(({ name, mesh }) => {
      const side = /^r[atl]-/.test(name) ? 1 : /^l[atl]-/.test(name) ? -1 : 0;
      const { lo, hi } = bounds(mesh);
      return side !== 0 && side * (lo[0] + hi[0]) <= 0;
    });
    expect(wrong.map((p) => p.name)).toEqual([]);
  });

  it('ends both level forearms in a closed sleeve, with a tray below the right one', () => {
    const left = firstHit([-24.4, 100, 64.4], [0, -1, 0]),
      right = firstHit([24.4, 100, 65.6], [0, -1, 0]);
    expect([left.name, right.name]).toEqual(['la-sleeve', 'ra-sleeve']);
    expect(100 - left.far).toBeCloseTo(19.4, 1);
    expect(100 - right.far).toBeCloseTo(23.1, 1);
    const tray = box(/^ra-tray/);
    expect(tray.hi[1]).toBeGreaterThan(38);
    expect(tray.hi[2]).toBeLessThan(63);
    expect(matching(/^la-tray/)).toEqual([]);
  });

  it('shows the three panes of the visor and the lamp behind their frames', () => {
    const ahead = (x: number, z: number) => firstHit([x, 100, z], [0, -1, 0]);
    const seen = [-4, -2, 0, 2, 4].map((x) => ahead(x, 84));
    expect(seen.map((s) => s.name)).toEqual([
      'hd-glass-visor',
      'hd-visor-surround',
      'hd-glass-visor',
      'hd-visor-surround',
      'hd-glass-visor',
    ]);
    expect(seen[2].far).toBeGreaterThan(seen[1].far);
    const lamp = ahead(-7.37, 90.4),
      rim = ahead(-7.37, 91.35);
    expect([lamp.name, rim.name]).toEqual(['hd-glass-lamp', 'hd-lamp-rim']);
    expect(lamp.far).toBeGreaterThan(rim.far + 0.2);
  });

  it('holds the lamp in its box alone', () => {
    const glass = matching(/^hd-glass-lamp$/)[0].mesh;
    expect(
      parts
        .filter(
          ({ name, mesh }) =>
            name !== 'hd-glass-lamp' &&
            attachedGroups([...glass, ...mesh]).length <
              attachedGroups(glass).length + attachedGroups(mesh).length,
        )
        .map((p) => p.name),
    ).toEqual(['hd-lamp-box']);
  });

  // Two paints in one plane flicker. Just outside such a face is open air, just
  // behind it is a part of another paint. A line where two parts cross also
  // counts a little, so each part may have a small area of it.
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
        if (size < 0.01) continue;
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

  // The converter averages the normals of all faces at a corner that are less
  // than 43 degrees apart. A shallow panel or a soft edge then smears its
  // shading over the whole flat face, unless a narrow border keeps it off. The
  // map model has too few triangles for the borders and is not held to this.
  it('shades the flat rear faces of both calves evenly on the full model', async () => {
    const surfaces = await prepareSculpture(
      raw,
      {
        forward: '+y',
        waist: 60.5,
        paint: [],
        vertexFinishes: (source, remap) => partFinishes(body, source, remap),
        useSourceOrigin: true,
        pivot: [0, 0],
        height: 100,
      },
      42000,
    );
    const leans = { left: [] as number[], right: [] as number[] };
    for (const { material, positions, normals, indices } of surfaces) {
      if (material !== M.Armor) continue;
      const at = (from: Float32Array, i: number): Vec3 => [
        from[3 * i],
        from[3 * i + 1],
        from[3 * i + 2],
      ];
      for (let i = 0; i < indices.length; i += 3) {
        const ids = [...indices.subarray(i, i + 3)];
        const [a, b, c] = ids.map((id) => at(positions, id));
        const face = cross(sub(b, a), sub(c, a));
        const middle = mul(add(add(a, b), c), 1 / 3);
        // Faces of more than 5, between the ankle and the upper calf.
        if (Math.hypot(...face) < 10 || middle[2] < 8 || middle[2] > 19)
          continue;
        const normal = unit(face);
        if (normal[1] > -0.8) continue;
        leans[middle[0] < 0 ? 'left' : 'right'].push(
          ...ids.map(
            (id) =>
              (Math.acos(Math.min(1, dot(normal, unit(at(normals, id))))) *
                180) /
              Math.PI,
          ),
        );
      }
    }
    for (const side of [leans.left, leans.right]) {
      expect(side.length).toBeGreaterThanOrEqual(6);
      expect(Math.max(...side)).toBeLessThan(3);
    }
  });

  // Each opening: its dark floor, the part around it, the way out, a point
  // between its bars, a point beside it, and how deep it must be.
  it.each<[string, string, Vec3, Vec3, Vec3, number]>([
    [
      'lt-frame-housing',
      'lt-housing-ring',
      [0, 1, 0],
      [-5.4, 18.8, 64.66],
      [-5.4, 18.8, 63.06],
      0.5,
    ],
    [
      'ct-frame-vent-floor-l',
      'ct-pack-vent-edge-l',
      [0, -0.888, -0.459],
      [-2.84, -13.51, 67.97],
      [-5.24, -13.15, 67.26],
      1.2,
    ],
    [
      'ct-frame-vent-floor-r',
      'ct-pack-vent-edge-r',
      [0, -0.888, -0.459],
      [2.84, -13.51, 67.97],
      [5.24, -13.15, 67.26],
      1.2,
    ],
    [
      'la-frame-slat-floor',
      'la-housing',
      [-1, 0, 0],
      [-29.12, 3.2, 62.2],
      [-29.12, 2.21, 66.15],
      0.3,
    ],
    [
      'll-frame-vent-floor',
      'll-frame-vent-edge',
      [0.146, -0.851, -0.505],
      [-10.01, -3.42, 44.14],
      [-8.79, -3.41, 44.48],
      1.2,
    ],
    [
      'rl-frame-vent-floor',
      'rl-frame-vent-edge',
      [-0.166, -0.957, -0.238],
      [10.27, -5.29, 46.64],
      [9.1, -4.99, 46.25],
      1.2,
    ],
    [
      'rt-frame-cooler',
      'rt-cooler',
      [0.469, 0.883, 0],
      [8.78, 12.86, 64.16],
      [9.84, 12.3, 63.36],
      1,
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

  it.each(ENFORCER_EXHAUSTS.outlets)(
    'has its exhaust $part where the gun test looks for it',
    ({ part, middle }) => {
      const axis = unit(ENFORCER_EXHAUSTS.axis);
      const { mesh } = parts.find(({ name }) => name === part)!;
      const faces = ([a, b, c]: Mesh[number]) =>
        dot(unit(cross(sub(b, a), sub(c, a))), axis) > 0.999;
      const outlet = mesh.filter(faces).flat();
      expect(outlet.length).toBeGreaterThan(0);
      const from = outlet.map((p) => sub(p, middle));
      const ways: Vec3[] = [[1, 0, 0], cross(axis, [1, 0, 0])];
      for (const [i, way] of ways.entries()) {
        const reach = from.map((p) => dot(p, way));
        expect(Math.max(...reach)).toBeCloseTo(ENFORCER_EXHAUSTS.half[i], 2);
        expect(Math.min(...reach)).toBeCloseTo(-ENFORCER_EXHAUSTS.half[i], 2);
      }
      expect(Math.max(...from.map((p) => dot(p, axis)))).toBeCloseTo(0, 2);
    },
  );
});
