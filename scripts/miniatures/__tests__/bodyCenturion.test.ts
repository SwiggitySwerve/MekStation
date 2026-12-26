/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { centurion } from '../bodies/centurion';
import list from '../bodies/centurion/parts.json';
import { bounds } from '../bodies/measure';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';

const names = centurion.parts.map(([name]) => name);

describe('Centurion parts', () => {
  it('has one articulated hand opposite an empty autocannon sleeve', () => {
    expect(names).toHaveLength(403);
    expect(names.filter((name) => name.startsWith('la-finger-'))).toHaveLength(
      16,
    );
    expect(names.filter((name) => name.startsWith('la-thumb-'))).toHaveLength(
      3,
    );
    expect(
      names.filter((name) => /^ra-.*(palm|thumb|finger|hand)/.test(name)),
    ).toEqual([]);
    expect(names).toEqual(
      expect.arrayContaining([
        'la-palm',
        'la-frame-hand',
        'ra-frame-mouth',
        'ra-sleeve-lip',
        'lt-frame-launcher',
        'lt-feed',
      ]),
    );
    expect(
      names.filter((n) => /(barrel|weapon|muzzle|missile|laser)/.test(n)),
    ).toEqual([]);
  });

  it('paints the cockpit, the launcher recess and the exposed feed separately', () => {
    for (const [name, material] of [
      ['hd-glass-visor', M.Eye],
      ['lt-frame-launcher', M.Frame],
      ['ra-frame-mouth', M.Frame],
      ['lt-bearing-feed-1', M.Weapon],
      ['ra-sleeve', M.Armor],
      ['ll-hip-cap', M.Armor],
      ['rl-knee-plate', M.Armor],
    ] as const) {
      expect(names).toContain(name);
      expect(centurion.finish(name).material).toBe(material);
    }
  });
});

describeSoundBody('centurion', list);

describeBody('centurion', ({ parts }) => {
  const extent = (name: string) => {
    const part = parts.find((p) => p.name === name);
    if (!part) throw Error('Missing part ' + name);
    return bounds(part.mesh);
  };
  it('turns the chest hatch and both arms above the waist, leaving the belt and pelvis', () => {
    for (const { name, mesh } of parts) {
      const { lo, hi } = bounds(mesh);
      const lower =
        /^[lr]l-/.test(name) ||
        (name.startsWith('ct-') && (lo[2] + hi[2]) / 2 < 61);
      expect([name, centurion.finish(name).group]).toEqual([
        name,
        lower ? G.Lower : G.Upper,
      ]);
    }
  });
  it('keeps the gun socket inset and in line with its sleeve', () => {
    const seat = extent('ra-frame-mouth');
    const lip = extent('ra-sleeve-lip');
    const tube = extent('ra-sleeve');
    for (const axis of [0, 2]) {
      const mid = (b: typeof seat) => (b.hi[axis] + b.lo[axis]) / 2;
      expect(mid(seat)).toBeCloseTo(mid(lip), 1);
      expect(mid(seat)).toBeCloseTo(mid(tube), 1);
    }
    expect(lip.hi[1] - seat.hi[1]).toBeGreaterThan(0.4);
    expect(seat.hi[1]).toBeGreaterThan(tube.hi[1]);
  });
  it('supports the stride on both soles with the left foot leading', () => {
    for (const side of ['ll', 'rl'])
      for (const piece of ['toe-in', 'toe-out', 'heel-in', 'heel-out'])
        expect(extent(side + '-' + piece).lo[2]).toBeLessThan(0.1);
    expect(
      extent('ll-toe-mid').hi[1] - extent('rl-toe-mid').hi[1],
    ).toBeGreaterThan(8);
  });
});
