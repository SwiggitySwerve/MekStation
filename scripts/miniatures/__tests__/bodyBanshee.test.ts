/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import list from '../bodies/banshee/parts.json';
import { SCULPTED } from '../bodies/sculptedBodies';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';
import {
  obstructingParts,
  partExtent,
  partHits,
} from './bodySurface.test-support';

it('pins the BNC-3E casting and credits the original print', () => {
  expect(SCULPTED.banshee?.sha256).toBe(list.sha256);
  expect(list.adaptation.author).toBe('BroncoEndoSteed');
  expect(list.adaptation.listing).toBe(
    'https://makerworld.com/en/models/2449074',
  );
  expect(list.adaptation.note).toContain(
    'CC BY-NC-SA with no version specified',
  );
  expect(list.inputs).toEqual({
    casting: 'edf7ef24a5578c438d3a5e0cdfd4471033063add7e58885ef5c711f82c44b19f',
  });
});

describeSoundBody('banshee', list);
describeBody('banshee', ({ body, parts }) => {
  const names = parts.map((p) => p.name);
  const extent = partExtent(parts);
  it('leaves the pelvis and legs below the turntable', () => {
    for (const name of names) {
      const lower = name === 'ct-pelvis' || /^[lr]l-/.test(name);
      expect([name, body.finish(name).group]).toEqual([
        name,
        lower ? G.Lower : G.Upper,
      ]);
    }
  });
  it('has two fitted fists with a socket behind each wrist', () => {
    expect(names).toHaveLength(131);
    for (const arm of ['la', 'ra']) {
      expect(names.filter((n) => n.startsWith(arm + '-hand-'))).toHaveLength(8);
      expect(body.finish(arm + '-frame-hand-palm').material).toBe(M.Frame);
      expect(body.finish(arm + '-socket-rim').material).toBe(M.Weapon);
      expect(extent(arm + '-frame-hand-wrist').hi[1]).toBeGreaterThan(
        extent(arm + '-socket-rim').hi[1],
      );
    }
    expect(extent('la-frame-hand-palm').lo[2]).toBeGreaterThan(
      extent('ra-frame-hand-palm').hi[2],
    );
    expect(names.filter((n) => /barrel|muzzle|missile|cannon/.test(n))).toEqual(
      [],
    );
  });
  it('exposes the swept visor and both corners of the cheek intake', () => {
    const hit = partHits(parts);
    const first = (x: number, z: number) =>
      hit([x, 50, z], [0, -1, 0])[0]?.name;
    expect(names.filter((n) => body.finish(n).material === M.Eye)).toEqual([
      'hd-glass',
    ]);
    expect(first(0.08, 93.35)).toBe('hd-glass');
    for (const s of [-1, 1]) {
      expect(first(3.1 * s, 93.52)).toBe('hd-glass');
      expect(first(2.2 * s, 89.0)).toBe(
        'hd-frame-cheek-' + (s < 0 ? 'l' : 'r'),
      );
    }
  });
  it.each([
    ['lt-cap', -10.2, 11.3, 70.275, 6.65, 5.84, 19.46],
    ['rt-cap', 10.22, 11.3, 69.12, 7.03, 6.79, 17.7],
    ['hd-sensor-rim', -2.575, 7.19, 97.61, 5.79, 4.78, 9.79],
  ] as const)(
    'keeps the firing path in front of %s clear',
    (name, x, y, z, width, height, length) => {
      const pad = extent(name);
      expect((pad.lo[0] + pad.hi[0]) / 2).toBeCloseTo(x, 2);
      // The casting bevels are asymmetric. Measure the center of the front land.
      const front = parts
        .find((p) => p.name === name)!
        .mesh.flat()
        .filter((v) => Math.abs(v[1] - pad.hi[1]) < 0.0001)
        .map((v) => v[2]);
      expect((Math.min(...front) + Math.max(...front)) / 2).toBeCloseTo(z, 2);
      expect(pad.hi[1]).toBeCloseTo(y, 2);
      expect(
        obstructingParts(parts, [x, y + 0.001, z], [width, height, length]),
      ).toEqual([]);
    },
  );
});
