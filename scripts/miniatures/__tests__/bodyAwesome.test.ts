/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import list from '../bodies/awesome/parts.json';
import { SCULPTED } from '../bodies/sculptedBodies';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';
import {
  obstructingParts,
  partExtent,
  partHits,
} from './bodySurface.test-support';

describe('Awesome AWS-8Q', () => {
  it('exposes the pinned casting and keeps the credit for the six retained pieces', () => {
    expect(list.adaptation.author).toBe('BroncoEndoSteed');
    expect(list.adaptation.listing).toBe(
      'https://makerworld.com/en/models/1917958',
    );
    expect(list.adaptation.note).toContain('Thunderhead_Studio');
    expect(list.adaptation.note).toContain(
      'CC BY-NC with no version specified',
    );
    expect(list.inputs.casting).toBe(
      '92d1d2b8258d527047cb697976638db2bb7fafa58b26ef241176d3ec93ccf081',
    );
    expect(SCULPTED.awesome?.sha256).toBe(list.sha256);
  });
});

describeSoundBody('awesome', list);

describeBody('awesome', ({ parts, body }) => {
  const names = parts.map((p) => p.name);
  const extent = partExtent(parts);

  it('leaves a clear view through both windshield halves and the left sight', () => {
    const hit = partHits(parts);
    const face = (x: number, z: number) => hit([x, 50, z], [0, -1, 0])[0].name;
    expect(face(-1.9, 81.45)).toBe('hd-glass');
    expect(face(1.9, 81.45)).toBe('hd-glass');
    expect(face(0.03, 81.45)).toBe('hd-frame-bridge');
    expect(face(-5.72, 89.31)).toBe('hd-sight-glass');
  });

  it.each([
    ['lt', -13.35, 70.62, 13.48, 14.76],
    ['rt', 13.35, 70.62, 13.48, 14.76],
    ['ra', 30.74, 56.53, 13.62, 14.86],
  ] as const)(
    'keeps the %s PPC seat recessed within a complete rim',
    (section, x, z, seat, start) => {
      const hit = partHits(
        parts.filter((p) => p.name.startsWith(section + '-')),
      );
      const face = (dx: number, dz: number) =>
        hit([x + dx, 50, z + dz], [0, -1, 0])[0];
      const center = face(0.08, 0.12);
      expect(center.name).toBe(section + '-frame-mount');
      expect(50 - center.far).toBeCloseTo(seat, 2);
      for (const [dx, dz] of [
        [4.42, 0],
        [-4.42, 0],
        [0, 4.42],
        [0, -4.42],
      ]) {
        const lip = face(dx, dz);
        expect(lip.name).toBe(section + '-mount-rim');
        expect(center.far - lip.far).toBeGreaterThan(0.9);
      }
      expect(
        obstructingParts(parts, [x, start, z], [7.55, 7.29, 19.01]),
      ).toEqual([]);
    },
  );

  it('keeps the forward path open above the head laser saddle', () => {
    const pad = extent('hd-laser-foot');
    expect(pad.hi[2]).toBeCloseTo(94.61, 2);
    expect(
      obstructingParts(parts, [2.83, -1.71, 97.39], [6.22, 5.14, 10.51]),
    ).toEqual([]);
  });

  it('uses the casting only for the waist, hatch, calves and soles', () => {
    expect(names).toHaveLength(428);
    expect(names.filter((n) => n.includes('-source-')).sort()).toEqual([
      'ct-source-radiator',
      'ct-source-turntable',
      'll-source-calf',
      'll-source-sole',
      'rl-source-calf',
      'rl-source-sole',
    ]);
    expect(names.filter((n) => /^[lr]a-/.test(n))).toHaveLength(131);
    expect(
      names.filter((n) => /barrel|muzzle|missile|gun|cannon|ppc/.test(n)),
    ).toEqual([]);
  });

  it('puts the sight on the left, the saddle on the right and a fist only on the left', () => {
    expect(extent('hd-sight-glass').hi[0]).toBeLessThan(0);
    expect(extent('hd-laser-foot').lo[0]).toBeGreaterThan(0);
    expect(names.filter((n) => /^la-finger-/.test(n))).toHaveLength(4);
    expect(
      names.filter((n) => /^ra-(finger|thumb|frame-palm)/.test(n)),
    ).toEqual([]);
    expect(
      names.filter((n) => body.finish(n).material === M.Eye).sort(),
    ).toEqual(['hd-glass', 'hd-sight-glass']);
    for (const section of ['lt', 'rt', 'ra']) {
      expect(body.finish(section + '-frame-mount').material).toBe(M.Frame);
      expect(body.finish(section + '-mount-rim').material).toBe(M.Weapon);
      expect(
        extent(section + '-mount-rim').hi[1] -
          extent(section + '-frame-mount').hi[1],
      ).toBeGreaterThan(0.5);
    }
  });

  it('keeps all hip plates, the apron and the legs below the rotating ring', () => {
    for (const name of names) {
      const lower =
        /^[lr]l-/.test(name) ||
        (['pelvis', 'groin', 'hip'].includes(name.split('-')[1]) &&
          name.startsWith('ct-'));
      expect([name, body.finish(name).group]).toEqual([
        name,
        lower ? G.Lower : G.Upper,
      ]);
    }
  });

  it('stands on two split soles with a separate raised toe on each side', () => {
    for (const leg of ['ll', 'rl']) {
      expect(extent(leg + '-source-sole').lo[2]).toBeCloseTo(0, 3);
      expect(
        extent(leg + '-collar-out').hi[2] - extent(leg + '-collar-in').hi[2],
      ).toBeGreaterThan(0.9);
      for (const side of ['in', 'out'])
        expect(extent(leg + '-rear-pad-' + side).size[2]).toBeGreaterThan(11);
      for (const side of ['inside', 'outside']) {
        const toe = extent(leg + '-toe-' + side);
        expect(toe.lo[2]).toBeLessThan(1);
        expect(toe.hi[2]).toBeCloseTo(5.82, 2);
        expect(extent(leg + '-toe-lock').hi[2] - toe.hi[2]).toBeGreaterThan(
          1.5,
        );
      }
    }
  });
});
