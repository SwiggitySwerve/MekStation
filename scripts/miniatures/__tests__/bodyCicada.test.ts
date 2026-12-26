/** @spec docs/miniature-weapon-mounts.md */
import { Box3, Triangle, Vector3 } from 'three';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { cicada } from '../bodies/cicada';
import list from '../bodies/cicada/parts.json';
import { bounds } from '../bodies/measure';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';

const names = cicada.parts.map(([name]) => name);

describe('Cicada CDA-2A', () => {
  it('retains the print credit and all five input pins', () => {
    expect(list.adaptation.author).toBe('JediMaveriC');
    expect(list.adaptation.note).toContain('olve3dtlac');
    expect(list.adaptation.listing).toBe(
      'https://makerworld.com/en/models/2116719',
    );
    expect(list.adaptation.license).toBe(
      'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    );
    expect(list.adaptation.note).toContain('CDA-2A');
    expect(new Set(Object.values(list.inputs)).size).toBe(5);
  });

  it('has two shield arms with pivots, no hands and no built-in guns', () => {
    expect(names).toHaveLength(144);
    for (const side of ['la', 'ra']) {
      expect(
        names
          .filter((n) => n.startsWith(side + '-'))
          .map((n) => n.slice(3))
          .sort(),
      ).toEqual([
        'bearing',
        'crest',
        'frame-lock',
        'frame-pivot',
        'frame-screw',
        'frame-slot',
        'panel',
        'rim-screw',
        'strap',
        'vent',
      ]);
      expect(cicada.finish(side + '-panel').material).toBe(M.Armor);
      expect(cicada.finish(side + '-bearing').material).toBe(M.Weapon);
      expect(cicada.finish(side + '-frame-pivot').material).toBe(M.Frame);
    }
    expect(
      names.filter((n) => /hand|forearm|muzzle|barrel|laser|missile/.test(n)),
    ).toEqual([]);
  });

  it('turns the hull, turntable and side shields above the hip socket', () => {
    for (const name of names) {
      const lower = /^[lr]l-|^ct-(hip-|pelvis|groin-)/.test(name);
      expect([name, cicada.finish(name).group]).toEqual([
        name,
        lower ? G.Lower : G.Upper,
      ]);
    }
  });
});

describeSoundBody('cicada', list);

describeBody('cicada', ({ parts }) => {
  const extent = (name: string) => {
    const part = parts.find((p) => p.name === name);
    if (!part) throw Error('Missing part ' + name);
    return bounds(part.mesh);
  };
  it('plants three toes on each foot in a split walking stance', () => {
    for (const side of ['ll', 'rl']) {
      for (const toe of ['inner', 'outer', 'heel']) {
        expect(extent(side + '-rim-' + toe).lo[2]).toBeCloseTo(0, 3);
      }
    }
    expect(extent('ll-foot').hi[1] - extent('rl-foot').hi[1]).toBeGreaterThan(
      25,
    );
  });

  // The forward volume of the small center laser and the two medium lasers.
  // Check triangle intersections, including a plate crossing an entire bay.
  it.each([
    ['ct', 0, 70.136, 22.642, 23.62, 6.06, 5.01, 10.24],
    ['lt', -18.086, 76.601, 15.181, 15.43, 6.6, 5.45, 12.67],
    ['rt', 18.086, 76.601, 15.181, 15.43, 6.6, 5.45, 12.67],
  ] as const)(
    'keeps the %s mounting plate level with a clear firing path',
    (section, x, z, seat, start, width, height, length) => {
      const plate = extent(section + '-frame-plate');
      expect((plate.lo[0] + plate.hi[0]) / 2).toBeCloseTo(x, 2);
      expect((plate.lo[2] + plate.hi[2]) / 2).toBeCloseTo(z, 2);
      expect(plate.hi[1]).toBeCloseTo(seat, 2);
      const envelope = new Box3(
        new Vector3(x - width / 2, start, z - height / 2),
        new Vector3(x + width / 2, start + length, z + height / 2),
      );
      const triangle = new Triangle();
      const blocked = parts.filter(({ mesh }) =>
        mesh.some(([a, b, c]) => {
          triangle.a.set(...a);
          triangle.b.set(...b);
          triangle.c.set(...c);
          return envelope.intersectsTriangle(triangle);
        }),
      );
      expect(blocked.map((p) => p.name)).toEqual([]);
    },
  );
});
