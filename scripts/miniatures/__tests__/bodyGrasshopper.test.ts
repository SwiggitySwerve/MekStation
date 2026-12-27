/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import list from '../bodies/grasshopper/parts.json';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';
import { doubledFaces, partExtent } from './bodySurface.test-support';

describeSoundBody('grasshopper', list, { ignoreGround: false });
describeBody('grasshopper', ({ body, raw, parts }) => {
  const extent = partExtent(parts);

  it('keeps the hip ring and four jets with the planted legs', () => {
    expect(parts).toHaveLength(300);
    expect(raw.indices.length / 3).toBe(35010);
    for (const { name } of parts) {
      const lower = /^[lr]l-|^ct-(pelvis|hip|groin)/.test(name);
      expect([name, body.finish(name).group]).toEqual([
        name,
        lower ? G.Lower : G.Upper,
      ]);
    }
    for (const leg of ['ll-', 'rl-']) {
      for (const nozzle of ['upper', 'lower'])
        expect(body.finish(leg + 'rim-nozzle-' + nozzle).material).toBe(
          M.Weapon,
        );
      for (const pad of ['spur-inner', 'spur-outer'])
        expect(extent(leg + pad).lo[2]).toBeCloseTo(0, 4);
    }
    expect(extent('rl-toe').lo[1]).toBeGreaterThan(extent('ll-toe').hi[1]);
  });

  it('leaves the launcher bay and forearm slings empty', () => {
    expect(body.finish('hd-glass-eye').material).toBe(M.Eye);
    for (const name of ['la-sling', 'ra-sling', 'hd-cradle'])
      expect(body.finish(name).material).toBe(M.Armor);
    expect(doubledFaces(parts)).toEqual([]);
    expect(
      parts.filter(({ name }) => /barrel|muzzle|missile/.test(name)),
    ).toEqual([]);
  });
});
