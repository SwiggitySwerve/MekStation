/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { hatchetman } from '../bodies/hatchetman';
import list from '../bodies/hatchetman/parts.json';
import { bounds } from '../bodies/measure';
import { areaVector, dot, sub, unit, type Vec3 } from '../bodies/mesh';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';

const names = hatchetman.parts.map(([name]) => name);

describe('Hatchetman parts', () => {
  it('carries the whole hatchet on the right and leaves the gun seats empty', () => {
    expect(names).toHaveLength(290);
    const axe = names.filter((n) => n.includes('hatchet'));
    expect(axe).toHaveLength(11);
    expect(axe.every((n) => n.startsWith('ra-hatchet-'))).toBe(true);
    expect(names).toEqual(
      expect.arrayContaining([
        'la-frame-laser-seat',
        'ra-frame-laser-seat',
        'rt-frame-housing-bore',
      ]),
    );
    expect(
      names.filter((n) => /barrel|muzzle|weapon|projectile/.test(n)),
    ).toEqual([]);
  });

  it('separates the optics, joint metal and grip from the armor', () => {
    for (const name of [
      'hd-glass',
      'hd-glass-camera',
      'hd-glass-eye',
      'hd-glass-sensor',
      'll-glass-lamp',
      'rl-glass-lamp',
      'ct-glass-lamp',
    ])
      expect(hatchetman.finish(name).material).toBe(M.Eye);
    for (const name of [
      'la-elbow-bearing',
      'ra-elbow-bearing',
      'rl-lamp-rim',
      'll-lamp-rim',
    ])
      expect(hatchetman.finish(name).material).toBe(M.Weapon);
    expect(hatchetman.finish('ra-hatchet-frame-handle').material).toBe(M.Frame);
    expect(hatchetman.finish('ra-hatchet-blade').material).toBe(M.Armor);
  });

  it('turns both hands and the hatchet above the belt', () => {
    for (const name of names) {
      const below =
        /^[lr]l-|^ct-(belt|buckle|frame-(waist|buckle)|skirt|crotch|lamp|glass-lamp)/.test(
          name,
        );
      expect([name, hatchetman.finish(name).group]).toEqual([
        name,
        below ? G.Lower : G.Upper,
      ]);
    }
  });
});

describeSoundBody('hatchetman', list);

describeBody('hatchetman', ({ parts }) => {
  const mesh = (name: string) => {
    const part = parts.find((p) => p.name === name);
    if (!part) throw Error('Missing part ' + name);
    return part.mesh;
  };
  const centre = (name: string): Vec3 => {
    const { lo, hi } = bounds(mesh(name));
    return [(hi[0] + lo[0]) / 2, (hi[1] + lo[1]) / 2, (hi[2] + lo[2]) / 2];
  };
  it('strikes along the right forearm with a transverse handle', () => {
    // Choose the largest end face of each solid independently of the other solid.
    const end = (name: string, axis: Vec3) => {
      const faces = mesh(name)
        .map(areaVector)
        .filter((v) => dot(unit(v), axis) > 0.95);
      expect(faces.length).toBeGreaterThan(0);
      return unit(faces.sort((a, b) => dot(b, b) - dot(a, a))[0]);
    };
    const forward = unit([0, 0.64, -0.77]);
    const arm = end('ra-frame-forearm', forward);
    const strike = end('ra-hatchet-frame-edge', forward);
    const cheek = end('ra-hatchet-frame-cheek', [1, 0, 0]);
    expect(dot(arm, strike)).toBeCloseTo(1, 6);
    expect(dot(arm, cheek)).toBeCloseTo(0, 4);
    const handle = end('ra-hatchet-frame-handle', unit([0, 0.77, 0.64]));
    expect(dot(arm, handle)).toBeCloseTo(0, 4);
    const shaft = sub(
      centre('ra-hatchet-collar-top'),
      centre('ra-hatchet-frame-pommel'),
    );
    expect(Math.abs(dot(unit(shaft), arm))).toBeLessThan(0.02);
    expect(Math.hypot(...shaft)).toBeGreaterThan(19);
  });

  it('stands on both heels and toes and holds the free hand above its laser', () => {
    for (const side of ['ll', 'rl'])
      for (const part of ['heel', 'toes'])
        expect(bounds(mesh(side + '-' + part)).lo[2]).toBeLessThan(0.08);
    expect(centre('rl-toes')[1] - centre('ll-toes')[1]).toBeGreaterThan(8);
    expect(
      centre('la-frame-palm')[2] - centre('la-frame-laser-seat')[2],
    ).toBeGreaterThan(5);
  });
});
