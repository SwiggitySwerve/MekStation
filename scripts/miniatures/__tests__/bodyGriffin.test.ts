/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { attachedGroups } from '../bodies/attach';
import { griffin } from '../bodies/griffin';
import list from '../bodies/griffin/parts.json';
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
import { rayHits } from '../gallery/rayHits';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';
import { GRIFFIN_JET_AXIS, GRIFFIN_JETS } from './griffinJets.test-support';

const names = griffin.parts.map(([name]) => name);
const painted = (material: M) =>
  names.filter((name) => griffin.finish(name).material === material);

describe('Griffin parts', () => {
  it('has six panes, a fist, a gripping hand and no weapon', () => {
    expect(names).toHaveLength(216);
    expect(painted(M.Eye).sort()).toEqual([
      'hd-glass-lamp-l',
      'hd-glass-lamp-r',
      'hd-glass-side-l',
      'hd-glass-side-r',
      'hd-glass-slot',
      'hd-glass-window',
    ]);
    expect(names.filter((name) => name.includes('-hand-')).sort()).toEqual([
      'la-frame-hand-fingers',
      'la-frame-hand-fist',
      'la-frame-hand-thumb',
      'la-frame-hand-thumb-tip',
      'ra-frame-hand-core',
      'ra-frame-hand-fingers',
      'ra-frame-hand-palm',
      'ra-frame-hand-thumb',
      'ra-frame-hand-wrist',
    ]);
    expect(
      names.filter((name) => /weapon|launcher|gun|barrel|ppc/i.test(name)),
    ).toEqual([]);
  });

  it('paints joints, hands, vents, aerials and jets dark, and leaves the plates armor', () => {
    expect(painted(M.Frame)).toHaveLength(47);
    expect(painted(M.Frame)).toEqual(
      expect.arrayContaining([
        'hd-frame-aerial-l',
        'hd-frame-intake',
        'ct-frame-hip',
        'ct-frame-jet',
        'lt-frame-jet-low',
        'rt-frame-vent',
        'la-frame-shoulder',
        'ra-frame-elbow',
        'ra-frame-hand-palm',
        'll-frame-knee',
        'rl-frame-sole',
      ]),
    );
    expect(painted(M.Weapon)).toEqual([]);
    expect(painted(M.Armor)).toEqual(
      expect.arrayContaining([
        'hd-mask',
        'hd-crest',
        'ct-belt',
        'lt-breast',
        'rt-vent-bars',
        'rt-jet-housing',
        'la-shield-lip',
        'ra-shield-core',
        'll-toe',
      ]),
    );
  });

  it('turns the belly above the groin and the dark hip block', () => {
    expect(
      names
        .filter(
          (name) =>
            name.startsWith('ct-') && griffin.finish(name).group === G.Lower,
        )
        .sort(),
    ).toEqual([
      'ct-frame-hip',
      'ct-frame-hip-rear',
      'ct-frame-recess',
      'ct-groin',
      'ct-groin-core',
      'ct-rear-block',
      'ct-rear-flap',
      'ct-rear-lug',
    ]);
    for (const name of names.filter((n) => !n.startsWith('ct-')))
      expect([name, griffin.finish(name).group]).toEqual([
        name,
        /^[lr]l-/.test(name) ? G.Lower : G.Upper,
      ]);
  });
});

describeSoundBody('griffin', list);

describeBody('griffin', ({ parts }) => {
  const matching = (pattern: RegExp) =>
    parts.filter((p) => pattern.test(p.name));
  const box = (pattern: RegExp): IBounds => {
    const found = matching(pattern);
    if (!found.length) throw Error('Missing part ' + pattern);
    return bounds(found.flatMap((p) => p.mesh));
  };

  it('plants both heels and both toes with the left foot in front', () => {
    for (const leg of ['ll', 'rl'])
      for (const part of ['heel', 'toe'])
        expect(box(RegExp(`^${leg}-${part}$`)).lo[2]).toBeCloseTo(0, 4);
    expect(box(/^ll-heel$/).lo[1]).toBeGreaterThan(box(/^rl-toe$/).hi[1]);
  });

  it('keeps every part on its own side', () => {
    const wrong = parts.filter(({ name, mesh }) => {
      const side =
        /^r[atl]-/.test(name) || name.endsWith('-r')
          ? 1
          : /^l[atl]-/.test(name) || name.endsWith('-l')
            ? -1
            : 0;
      const { lo, hi } = bounds(mesh);
      return side !== 0 && side * (lo[0] + hi[0]) <= 0;
    });
    expect(wrong.map((p) => p.name)).toEqual([]);
  });

  it('holds the right hand out in front and lets the left hand hang', () => {
    const right = box(/^ra-frame-hand-/),
      left = box(/^la-frame-hand-/);
    expect(right.lo[2]).toBeGreaterThan(left.hi[2]);
    expect(right.hi[1]).toBeGreaterThan(box(/^ra-forearm$/).hi[1] + 8);
    expect(left.lo[2]).toBeLessThan(box(/^la-forearm$/).lo[2] - 6);
  });

  it('raises both shields beside the helmet, clear of it', () => {
    const helmet = box(/^hd-(shell|mask|hood)$/);
    for (const [arm, side] of [
      ['la', -1],
      ['ra', 1],
    ] as const) {
      const shield = box(RegExp(`^${arm}-shield-`));
      expect(
        Math.min(side * shield.lo[0], side * shield.hi[0]),
      ).toBeGreaterThan(helmet.hi[0] + 3);
      expect(shield.hi[2]).toBeGreaterThan(85);
    }
  });

  it('lets only the helmet touch the glass', () => {
    const panes = matching(/^hd-glass-/).flatMap((p) => p.mesh);
    const groups = attachedGroups(panes).length;
    // The window, its two sides and the slot are one canopy; the lamps stand apart.
    expect(groups).toBe(3);
    const touching = parts.filter(
      (p) =>
        !p.name.startsWith('hd-glass-') &&
        attachedGroups([...panes, ...p.mesh]).length <
          groups + attachedGroups(p.mesh).length,
    );
    expect(touching.map((p) => p.name).sort()).toEqual(['hd-mask', 'hd-shell']);
  });

  it('points five jets back and down, with nothing behind them', () => {
    const jets = matching(/^(ct|lt|rt)-frame-jet(-low)?$/);
    expect(jets).toHaveLength(5);
    const surface = {
      group: G.Upper,
      material: M.Armor,
      normals: new Float32Array(),
      ...toIndexed(parts.flatMap((p) => p.mesh)),
    };
    const faceOf = ([a, b, c]: Mesh[number]) => cross(sub(b, a), sub(c, a));
    for (const { name, mesh } of jets) {
      // The outlet is the largest face that looks back and down.
      const axis = unit(
        mesh
          .map(faceOf)
          .filter((n) => Math.max(n[1], n[2]) < -0.5 * Math.hypot(...n))
          .reduce((a, b) => (Math.hypot(...b) > Math.hypot(...a) ? b : a)),
      );
      const outlet = mesh.filter((t) => dot(unit(faceOf(t)), axis) > 0.999);
      const area = outlet.reduce((s, t) => s + Math.hypot(...faceOf(t)) / 2, 0);
      const blocked = outlet.filter(([a, b, c]) => {
        const middle = mul(add(add(a, b), c), 1 / 3);
        return rayHits([surface], add(middle, mul(axis, 0.01)), axis).length;
      });
      expect({ name, open: area > 4, blocked }).toEqual({
        name,
        open: true,
        blocked: [],
      });
      // The gun test looks for the outlet here.
      const jet = GRIFFIN_JETS.find(({ part }) => part === name)!;
      expect(dot(axis, unit(GRIFFIN_JET_AXIS))).toBeGreaterThan(0.99999);
      const from = outlet.flat().map((p) => sub(p, jet.middle));
      const across = cross(axis, [1, 0, 0]);
      for (const [i, way] of [[1, 0, 0] as Vec3, across].entries()) {
        const reach = from.map((p) => dot(p, way));
        expect(Math.max(...reach)).toBeCloseTo(jet.half[i], 2);
        expect(Math.min(...reach)).toBeCloseTo(-jet.half[i], 2);
      }
      expect(Math.max(...from.map((p) => dot(p, axis)))).toBeCloseTo(0, 2);
    }
  });
});
