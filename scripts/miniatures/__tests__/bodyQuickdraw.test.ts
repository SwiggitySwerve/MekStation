/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import list from '../bodies/quickdraw/parts.json';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';
import { partExtent } from './bodySurface.test-support';

describeSoundBody('quickdraw', list, { ignoreGround: false });
describeBody('quickdraw', ({ body, raw, parts }) => {
  const extent = partExtent(parts);

  it('turns the belt and its center seat above the planted pelvis', () => {
    expect(parts).toHaveLength(299);
    expect(raw.indices.length / 3).toBe(35058);
    for (const { name } of parts) {
      const lower = /^[lr]l-|^ct-(pelvis|hip)/.test(name);
      expect([name, body.finish(name).group]).toEqual([
        name,
        lower ? G.Lower : G.Upper,
      ]);
    }
    for (const side of ['l', 'r']) {
      expect(extent(side + 'l-heel').lo[2]).toBeCloseTo(0.012, 4);
      for (const pad of ['toe-inner', 'toe-outer'])
        expect(extent(side + 'l-' + pad).lo[2]).toBeCloseTo(0, 4);
    }
    expect(extent('ll-heel').lo[1]).toBeGreaterThan(extent('rl-heel').hi[1]);
  });

  it('leaves two rear sockets on the right and a launcher bay on the left', () => {
    for (const seat of ['rt-seat-low', 'rt-seat-high']) {
      expect(extent(seat).lo[1]).toBeCloseTo(-13.96, 4);
      expect(body.finish(seat).material).toBe(M.Armor);
    }
    expect(extent('lt-bay').hi[1]).toBeCloseTo(12.68, 4);
    for (const section of ['lt', 'ct', 'rt']) {
      expect(body.finish(section + '-frame-jet').material).toBe(M.Frame);
      expect(body.finish(section + '-nozzle-rim').material).toBe(M.Weapon);
    }
    expect(
      parts.filter(({ name }) => /barrel|muzzle|missile/.test(name)),
    ).toEqual([]);
  });
});
