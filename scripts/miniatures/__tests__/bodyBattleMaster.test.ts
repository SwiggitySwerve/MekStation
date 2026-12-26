/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import list from '../bodies/battlemaster/parts.json';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';
import {
  obstructingParts,
  partExtent,
  partHits,
} from './bodySurface.test-support';

describeSoundBody('battlemaster', list);
describeBody('battlemaster', ({ body, parts }) => {
  const names = parts.map((p) => p.name);
  const extent = partExtent(parts);
  const hit = partHits(parts);

  it('exposes the glass on both sides of the canopy and between its two bands', () => {
    expect(names.filter((n) => body.finish(n).material === M.Eye)).toEqual([
      'hd-glass',
    ]);
    const face = (x: number, z: number) => hit([x, 60, z], [0, -1, 0])[0]?.name;
    for (const x of [-3.1, 3.1])
      for (const z of [74, 81, 85.6]) expect(face(x, z)).toBe('hd-glass');
    expect(face(0.08, 77.1)).toBe('hd-band-2-rim');
    expect(face(0.08, 85.45)).toBe('hd-band-1-rim');
    expect(face(0.08, 89.5)).toBe('hd-frame-scope');
  });

  it('keeps the skirts and boots below the waist with the leading foot forward', () => {
    expect(names).toHaveLength(216);
    for (const n of names) {
      const lower =
        /^[lr]l-/.test(n) ||
        n === 'ct-pelvis' ||
        /^ct-(groin|skirt|hip)/.test(n);
      expect([n, body.finish(n).group]).toEqual([n, lower ? G.Lower : G.Upper]);
    }
    for (const side of ['l', 'r']) {
      expect(extent(side + 'l-foot').lo[2]).toBeCloseTo(0, 3);
      expect(names.filter((n) => n.startsWith(side + 'l-toe-'))).toHaveLength(
        4,
      );
      expect(
        names.filter((n) => n.startsWith(side + 'a-finger-')),
      ).toHaveLength(4);
    }
    expect(extent('ll-foot').hi[1] - extent('rl-foot').hi[1]).toBeGreaterThan(
      19,
    );
    expect(extent('la-palm').hi[2]).toBeLessThan(extent('ra-palm').lo[2]);
  });

  it('leaves the launcher on the left, an empty receiver in the right fist and two gun positions on the left arm', () => {
    expect(extent('lt-launcher').hi[0]).toBeLessThan(0);
    expect(
      names.filter((n) => /barrel|muzzle|missile|cannon|rt-launcher/.test(n)),
    ).toEqual([]);
    expect(body.finish('ra-holder-rim').material).toBe(M.Weapon);
    expect(
      extent('ra-holder-rim').hi[1] - extent('ra-frame-socket').hi[1],
    ).toBeGreaterThan(2.5);
    expect(extent('la-frame-bay').lo[0]).toBeLessThan(-36);
  });

  it.each([
    ['ra-frame-socket', 28.373, 66.992, 41.1, 7.4, 7],
    ['ra-frame-socket', 28.373, 66.992, 41.1, 11.53, 11],
    ['lt-frame-launcher', -12.32, 87.72, 3.8, 6.5, 9.1],
    ['lt-frame-launcher', -12.32, 87.72, 6.95, 11.95, 13.91],
    ['la-outer', -37.13, 60.1, 4.2, 4, 3.4],
    ['la-outer', -37.13, 55.9, 4.2, 4, 3.4],
    ['la-vambrace', -31.44, 57.57, 4.42, 11.53, 9.74],
  ] as const)(
    'leaves the forward path at %s (%s, %s) open from %s',
    (seat, x, z, y, w, h) => {
      expect(hit([x, 60, z], [0, -1, 0])[0]?.name).toBe(seat);
      expect(obstructingParts(parts, [x, y, z], [w, h, 60 - y])).toEqual([]);
    },
  );

  it.each([
    ['lt', -1],
    ['rt', 1],
  ] as const)('keeps the front and rear %s sockets clear', (side, sign) => {
    for (const [port, dx, z, w, h, y] of [
      [0, 9.68, 75.96, 6.6, 5.4, 6.34],
      [1, 16.49, 77.43, 6.6, 5.4, 6.34],
      [0, 9.98, 76.87, 7.4, 7, 7.5],
      [1, 17.44, 76.87, 7.4, 7, 7.5],
    ]) {
      const x = sign * dx;
      expect(hit([x, 60, z], [0, -1, 0])[0]?.name).toBe(
        side + '-frame-port-' + port,
      );
      expect(obstructingParts(parts, [x, y, z], [w, h, 60 - y])).toEqual([]);
    }
    const rear = 8.05 * sign;
    expect(hit([rear, -60, 69.66], [0, 1, 0])[0]?.name).toBe(
      side + '-frame-rear',
    );
    expect(
      obstructingParts(parts, [rear, -60, 69.66], [6.6, 5.4, 44.4]),
    ).toEqual([]);
  });
});
