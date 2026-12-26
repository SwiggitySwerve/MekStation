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
  fromIndexed,
  lerp,
  mul,
  sub,
  toIndexed,
  unit,
  type Mesh,
  type Vec3,
} from '../bodies/mesh';
import { phoenixHawk } from '../bodies/phoenixhawk';
import list from '../bodies/phoenixhawk/parts.json';
import { prepareSculpture, TRIANGLE_TARGETS } from '../convert';
import { rayHits } from '../gallery/rayHits';
import { modelTreatment, type IRecipe } from '../recipes';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';

const names = phoenixHawk.parts.map(([name]) => name);

describeBody('phoenixhawk', ({ raw, body }) => {
  it('keeps the aerial tips attached at the 45-ton display scale', async () => {
    const model = {
      id: 'phoenix-hawk-original',
      name: 'Phoenix Hawk',
      original: body.original,
      sha256: body.sha256,
    };
    const row: IRecipe = {
      referenceId: 'phoenix-hawk-pxh-1',
      sourceId: 'phoenix-hawk',
      source: { title: '', author: '', listing: '', license: '' },
      treatment: {
        forward: '+y',
        waist: 62,
        useSourceOrigin: true,
        cockpit: [0, 8, 86, 4, -3],
      },
      models: [model],
    };
    const profile = modelTreatment(row, 45, model);
    const display = await prepareSculpture(
      raw,
      profile,
      TRIANGLE_TARGETS.board,
    );
    expect(
      attachedGroups(display.flatMap(fromIndexed)).map((g) => g.length),
    ).toHaveLength(1);
  });
});
const painted = (material: M) =>
  names.filter((name) => phoenixHawk.finish(name).material === material);

describe('Phoenix Hawk parts', () => {
  it('has one canopy, two full hands and no weapon', () => {
    expect(names).toHaveLength(392);
    expect(painted(M.Eye)).toEqual(['hd-glass-canopy']);
    for (const arm of ['la', 'ra'])
      expect(
        names.filter((name) => name.startsWith(arm + '-frame-hand-')).sort(),
      ).toEqual(
        [
          'back',
          'finger0',
          'finger1',
          'finger2',
          'finger3',
          'palm',
          'thumb0',
          'thumb1',
          'wrist',
        ].map((part) => `${arm}-frame-hand-${part}`),
      );
    expect(names.filter((name) => /weapon/i.test(name))).toEqual([]);
  });

  it('paints joints, hands, hoses, intakes and jets dark, and leaves the plates armor', () => {
    expect(painted(M.Frame)).toHaveLength(78);
    expect(painted(M.Frame)).toEqual(
      expect.arrayContaining([
        'hd-frame-neck',
        'hd-frame-tip-0-l',
        'ct-frame-core',
        'ct-frame-hose-0-l',
        'ct-frame-waist',
        'lt-frame-intake',
        'rt-frame-exhaust',
        'la-frame-elbow',
        'ra-frame-hand-palm',
        'll-frame-knee',
        'rl-frame-ankle',
      ]),
    );
    expect(painted(M.Weapon)).toEqual([]);
    expect(painted(M.Armor)).toEqual(
      expect.arrayContaining([
        'hd-mask',
        'hd-ear-lip-l',
        'lt-breast',
        'rt-intake-lip',
        'rt-intake-bar-0',
        'ra-receiver',
        'la-shoulder',
        'll-toe-cap',
      ]),
    );
  });

  it('turns the chest above the bands of the waist', () => {
    const upper = names.filter(
      (name) =>
        name.startsWith('ct-') && phoenixHawk.finish(name).group === G.Upper,
    );
    expect(
      upper.filter((name) => !name.startsWith('ct-frame-hose-')).sort(),
    ).toEqual([
      'ct-backpanel',
      'ct-backplate',
      'ct-breast',
      'ct-clasp',
      'ct-clasp-block-l',
      'ct-clasp-block-r',
      'ct-clasp-fold',
      'ct-deck',
      'ct-frame-core',
      'ct-keel',
      'ct-prow-core',
      'ct-valve',
      'ct-waist-flare',
    ]);
    for (const name of names.filter((n) => !n.startsWith('ct-')))
      expect([name, phoenixHawk.finish(name).group]).toEqual([
        name,
        /^[lr]l-/.test(name) ? G.Lower : G.Upper,
      ]);
  });
});

describeSoundBody('phoenixhawk', list);

describeBody('phoenixhawk', ({ parts }) => {
  const matching = (pattern: RegExp) =>
    parts.filter((p) => pattern.test(p.name));
  const mesh = (name: string): Mesh => {
    const part = parts.find((p) => p.name === name);
    if (!part) throw Error('Missing part ' + name);
    return part.mesh;
  };
  const box = (name: string): IBounds => bounds(mesh(name));
  const middle = (name: string): Vec3 => lerp(box(name).lo, box(name).hi, 0.5);

  it('plants both soles, heels and toes with the left foot in front', () => {
    for (const leg of ['ll', 'rl'])
      for (const part of ['sole', 'heel', 'toe'])
        expect(box(`${leg}-${part}`).lo[2]).toBeCloseTo(0, 4);
    expect(box('ll-heel').lo[1]).toBeGreaterThan(box('rl-toe-cap').hi[1]);
    expect(box('ll-sole').hi[0]).toBeLessThan(0);
  });

  it('raises the right forearm with its receiver and lets the left hand hang', () => {
    expect(
      bounds(matching(/^ra-frame-hand/).flatMap((p) => p.mesh)).lo[2],
    ).toBeGreaterThan(55);
    expect(
      bounds(matching(/^la-frame-hand/).flatMap((p) => p.mesh)).hi[2],
    ).toBeLessThan(55);
    expect(middle('ra-receiver')[0]).toBeGreaterThan(20);
  });

  it('carries the light on the right brow and the clip on the left', () => {
    expect(box('hd-forelight').lo[0]).toBeGreaterThan(2);
    expect(box('hd-clip').hi[0]).toBeLessThan(-2);
  });

  it('keeps both pairs of aerials and their hinges clear of the canopy', () => {
    const fittings = matching(/^hd-(aerial|mount|frame-(hinge|tip))-/);
    expect(fittings).toHaveLength(12);
    expect(
      fittings
        .filter(
          (p) =>
            attachedGroups([...mesh('hd-glass-canopy'), ...p.mesh]).length ===
            1,
        )
        .map((p) => p.name),
    ).toEqual([]);
  });

  it.each(['lt', 'rt'])(
    'points the %s jets back and down from the housing, with nothing in front of them',
    (side) => {
      const bank = mesh(side + '-frame-exhaust');
      // The way out: the largest face that looks back and down.
      const axis = unit(
        bank
          .map(([a, b, c]) => cross(sub(b, a), sub(c, a)))
          .filter((n) => n[1] < 0 && n[2] < 0)
          .reduce((a, b) => (Math.hypot(...b) > Math.hypot(...a) ? b : a)),
      );
      expect(axis[1]).toBeLessThan(-0.5);
      expect(axis[2]).toBeLessThan(-0.5);
      const end = (m: Mesh) => Math.max(...m.flat().map((p) => dot(p, axis)));
      const lip = end(bank);
      expect(lip - end(mesh(side + '-frame-throat'))).toBeGreaterThan(5);
      expect(lip - end(mesh(side + '-box'))).toBeGreaterThan(5);
      const surface = {
        group: G.Upper,
        material: M.Armor,
        normals: new Float32Array(),
        ...toIndexed(parts.flatMap((p) => p.mesh)),
      };
      const ends = bank.flat().filter((p) => lip - dot(p, axis) < 1e-3);
      expect(ends.length).toBeGreaterThan(100);
      const blocked = ends.filter(
        (p) => rayHits([surface], add(p, mul(axis, 0.01)), axis).length > 0,
      );
      expect(blocked).toEqual([]);
    },
  );
});
