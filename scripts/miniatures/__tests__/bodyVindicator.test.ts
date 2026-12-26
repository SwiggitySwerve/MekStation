/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { attachedGroups } from '../bodies/attach';
import { bounds, type IBounds } from '../bodies/measure';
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
import { vindicator } from '../bodies/vindicator';
import list from '../bodies/vindicator/parts.json';
import { rayHits } from '../gallery/rayHits';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';
import { VINDICATOR_JET } from './vindicatorJets.test-support';

const names = vindicator.parts.map(([name]) => name);
const painted = (material: M) =>
  names.filter((name) => vindicator.finish(name).material === material);

describe('Vindicator parts', () => {
  it('has a visor, a lens, one fist and no weapon', () => {
    expect(names).toHaveLength(379);
    expect(painted(M.Eye).sort()).toEqual(['hd-glass-pod', 'hd-glass-visor']);
    expect(
      names.filter((name) => /-(finger|hand|thumb)(-|$)/.test(name)).sort(),
    ).toEqual([
      'la-finger-0',
      'la-finger-1',
      'la-finger-2',
      'la-finger-3',
      'la-hand',
      'la-hand-plate',
      'la-hand-side-0',
      'la-hand-side-1',
      'la-hand-side-2',
      'la-thumb',
      'la-thumb-tip',
    ]);
    expect(
      names.filter((name) => /weapon|launcher|gun|barrel|ppc/i.test(name)),
    ).toEqual([]);
  });

  it('paints joints, hoses, pistons, aerials and the exhaust dark, and leaves the plates armor', () => {
    expect(painted(M.Frame)).toHaveLength(40);
    expect(painted(M.Frame)).toEqual(
      expect.arrayContaining([
        'hd-frame-aerial-l',
        'hd-frame-inner',
        'ct-frame-hose',
        'ct-frame-jet',
        'ct-frame-strut',
        'ct-frame-waist',
        'rt-frame-socket',
        'la-frame-wrist',
        'ra-frame-housing',
        'll-frame-thigh-piston-in',
        'll-frame-calf-up',
        'rl-frame-knee',
      ]),
    );
    expect(painted(M.Weapon)).toEqual([]);
    expect(painted(M.Armor)).toEqual(
      expect.arrayContaining([
        'hd-back-lip',
        'hd-jaw-plate',
        'hd-shell',
        'ct-jet',
        'ct-pack',
        'lt-door',
        'lt-hatch',
        'la-hand',
        'ra-housing-ring',
        'll-foot',
        'rl-hip-window',
      ]),
    );
  });

  it('turns the chest and the round waist above the pelvis', () => {
    expect(
      names
        .filter(
          (name) =>
            name.startsWith('ct-') && vindicator.finish(name).group === G.Lower,
        )
        .sort(),
    ).toEqual([
      'ct-frame-axle',
      'ct-frame-hose',
      'ct-frame-strut',
      'ct-groin',
      'ct-groin-bar-l',
      'ct-groin-bar-r',
      'ct-groin-clip',
      'ct-groin-notch',
      'ct-groin-plate',
      'ct-hose-collar',
      'ct-rear-block',
      'ct-rear-ground',
      'ct-rear-lug-l',
      'ct-rear-lug-r',
      'ct-rear-plate',
      'ct-tail',
    ]);
    for (const name of names.filter((n) => !n.startsWith('ct-')))
      expect([name, vindicator.finish(name).group]).toEqual([
        name,
        /^[lr]l-/.test(name) ? G.Lower : G.Upper,
      ]);
  });
});

describeSoundBody('vindicator', list);

describeBody('vindicator', ({ parts }) => {
  const matching = (pattern: RegExp) =>
    parts.filter((p) => pattern.test(p.name));
  const box = (pattern: RegExp): IBounds => {
    const found = matching(pattern);
    if (!found.length) throw Error('Missing part ' + pattern);
    return bounds(found.flatMap((p) => p.mesh));
  };
  const middle = ({ lo, hi }: IBounds): Vec3 => [
    (lo[0] + hi[0]) / 2,
    (lo[1] + hi[1]) / 2,
    (lo[2] + hi[2]) / 2,
  ];
  /** The parts that a ray meets, nearest first, and how far away. */
  const hits = (from: Vec3, ray: Vec3) =>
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
      .sort((a, b) => a.far - b.far);

  it('stands on both flat feet with the right one in front', () => {
    for (const leg of ['ll', 'rl'])
      for (const part of ['foot', 'heel'])
        expect(box(RegExp(`^${leg}-${part}$`)).lo[2]).toBeLessThan(0.05);
    expect(box(/^rl-heel$/).lo[1]).toBeGreaterThan(box(/^ll-toe-/).hi[1]);
  });

  it('keeps every part on its own side', () => {
    const wrong = parts.filter(({ name, mesh }) => {
      const side =
        /^r[atl]-/.test(name) || /^(ct|hd)-.*-r$/.test(name)
          ? 1
          : /^l[atl]-/.test(name) || /^(ct|hd)-.*-l$/.test(name)
            ? -1
            : 0;
      return side !== 0 && side * middle(bounds(mesh))[0] <= 0;
    });
    // The left foot is turned outward, so its inner heel passes the middle.
    expect(wrong.map((p) => p.name)).toEqual(['ll-heel-side-in']);
  });

  it('raises the right thigh and trails the left leg', () => {
    expect(box(/^rl-knee-shield$/).lo[2]).toBeGreaterThan(
      box(/^ll-knee-shield$/).lo[2] + 5,
    );
    expect(box(/^ll-heel$/).hi[1]).toBeLessThan(box(/^ct-groin$/).lo[1]);
  });

  it('hangs the left fist lower than the level right housing', () => {
    const fist = box(/^la-(finger|hand|thumb)/),
      housing = box(/^ra-housing/);
    expect(middle(fist)[2]).toBeLessThan(housing.lo[2]);
    expect(housing.hi[1]).toBeGreaterThan(box(/^ra-elbow$/).hi[1] + 5);
  });

  it('lets only their frames touch the visor and the lens', () => {
    const touching = (pane: string) => {
      const glass = matching(RegExp(`^${pane}$`))[0].mesh;
      const alone = attachedGroups(glass).length;
      return parts
        .filter(
          ({ name, mesh }) =>
            name !== pane &&
            attachedGroups([...glass, ...mesh]).length <
              alone + attachedGroups(mesh).length,
        )
        .map((p) => p.name)
        .sort();
    };
    expect(touching('hd-glass-visor')).toEqual([
      'hd-eye',
      'hd-frame-inner',
      'hd-jaw',
    ]);
    expect(touching('hd-glass-pod')).toEqual(['hd-pod', 'hd-pod-drum']);
  });

  it('leaves the lens and the arm housing open to the front', () => {
    // Looking back along the axis of each opening, its floor comes first.
    for (const [opening, floor] of [
      ['hd-pod', 'hd-glass-pod'],
      ['ra-housing-ring', 'ra-frame-housing'],
    ]) {
      const [x, , z] = middle(box(RegExp(`^${opening}$`)));
      expect([opening, hits([x, 100, z], [0, -1, 0])[0].name]).toEqual([
        opening,
        floor,
      ]);
    }
  });

  it('leaves the launcher bay 1 deep and open along its face', () => {
    const outward = unit([-0.401, 0.91, 0.108]),
      hatch = matching(/^lt-hatch$/)[0].mesh;
    // The raised frame is the outermost part of the hatch.
    const rim = Math.max(...hatch.flat().map((p) => dot(p, outward)));
    const start = add(middle(bounds(hatch)), mul(outward, 30));
    const [first] = hits(start, mul(outward, -1));
    expect(first.name).toBe('lt-hatch');
    expect(first.far - (dot(start, outward) - rim)).toBeGreaterThan(1);
  });

  it('opens the exhaust down and to the rear, with nothing behind it', () => {
    const mouth: Vec3 = [0, -22.34, 66.41],
      outward = unit([0, -0.695, -0.719]);
    // From 30 away the first thing is the dark floor of the slot, .5 inside.
    const [first] = hits(add(mouth, mul(outward, 30)), mul(outward, -1));
    expect(first.name).toBe('ct-frame-jet');
    expect(first.far).toBeGreaterThan(30.5);
  });

  it('has its exhaust where the gun test looks for it', () => {
    const { part, middle: at, half } = VINDICATOR_JET,
      axis = unit(VINDICATOR_JET.axis);
    const { mesh } = parts.find(({ name }) => name === part)!;
    const faces = ([a, b, c]: Mesh[number]) =>
      dot(unit(cross(sub(b, a), sub(c, a))), axis) > 0.999;
    const mouth = mesh.filter(faces).flat();
    expect(mouth.length).toBeGreaterThan(0);
    const from = mouth.map((p) => sub(p, at));
    const ways: Vec3[] = [[1, 0, 0], cross(axis, [1, 0, 0])];
    for (const [i, way] of ways.entries()) {
      const reach = from.map((p) => dot(p, way));
      expect(Math.max(...reach)).toBeCloseTo(half[i], 2);
      expect(Math.min(...reach)).toBeCloseTo(-half[i], 2);
    }
    expect(Math.max(...from.map((p) => dot(p, axis)))).toBeCloseTo(0, 2);
  });
});
