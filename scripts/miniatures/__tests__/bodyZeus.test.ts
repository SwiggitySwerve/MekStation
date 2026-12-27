/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import list from '../bodies/zeus/parts.json';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';
import { partExtent } from './bodySurface.test-support';

describeSoundBody('zeus', list, { ignoreGround: false });
describeBody('zeus', ({ body, raw, parts }) => {
  const extent = partExtent(parts);

  it('plants both toes and raises the trailing heel below the hip axle', () => {
    expect(parts).toHaveLength(231);
    expect(raw.indices.length / 3).toBe(27992);
    for (const { name } of parts) {
      const lower = /^[lr]l-|^ct-(pelvis|hip)/.test(name);
      expect([name, body.finish(name).group]).toEqual([
        name,
        lower ? G.Lower : G.Upper,
      ]);
    }
    for (const pad of ['rl-toe', 'll-toe', 'rl-heel'])
      expect(extent(pad).lo[2]).toBeCloseTo(0, 4);
    expect(extent('ll-heel').lo[2]).toBeCloseTo(7.1102, 3);
    expect(extent('rl-toe').lo[1]).toBeGreaterThan(extent('ll-toe').hi[1]);
  });

  it('keeps the armored housings empty and the windshield clear of the frame', () => {
    const windows = parts.filter(({ name }) => name.startsWith('hd-glass-'));
    expect(windows).toHaveLength(6);
    for (const { name } of windows)
      expect(body.finish(name).material).toBe(M.Eye);
    for (const band of ['lower', 'upper'])
      expect(body.finish('hd-frame-' + band).material).toBe(M.Frame);
    for (const side of ['la-', 'ra-']) {
      expect(body.finish(side + 'housing').material).toBe(M.Armor);
      expect(body.finish(side + 'frame-axle').material).toBe(M.Frame);
    }
    expect(
      parts.filter(({ name }) => /barrel|muzzle|missile/.test(name)),
    ).toEqual([]);
  });
});
