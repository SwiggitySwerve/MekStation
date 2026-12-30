/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import list from '../bodies/stalker/parts.json';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';
import { doubledFaces, partExtent } from './bodySurface.test-support';

describeSoundBody('stalker', list, { ignoreGround: false });
describeBody('stalker', ({ body, raw, parts }) => {
  const extent = partExtent(parts);

  it('keeps exposed faces of the castings from covering each other', () => {
    expect(doubledFaces(parts)).toEqual([]);
  });

  it('turns the hull above the hip belt and leaves both soles planted', () => {
    expect(parts).toHaveLength(277);
    expect(raw.indices.length / 3).toBe(28904);
    for (const { name } of parts) {
      const lower = /^[lr]l-|^ct-(pelvis|hip)/.test(name);
      expect([name, body.finish(name).group]).toEqual([
        name,
        lower ? G.Lower : G.Upper,
      ]);
    }
    for (const side of ['l', 'r'])
      for (const pad of ['foot', 'toe', 'heel-inner', 'heel-outer'])
        expect(extent(side + 'l-' + pad).lo[2]).toBeCloseTo(0, 4);
    expect(extent('ll-toe').lo[1]).toBeGreaterThan(extent('rl-toe').hi[1]);
  });

  it('carries an empty cradle and raised launcher lid on each shoulder axle', () => {
    expect(body.finish('hd-glass').material).toBe(M.Eye);
    for (const side of ['la-', 'ra-']) {
      expect(body.finish(side + 'frame-axle').material).toBe(M.Frame);
      for (const name of ['cradle', 'lid', 'rack'])
        expect(body.finish(side + name).material).toBe(M.Armor);
      expect(extent(side + 'lid').hi[2]).toBeGreaterThan(
        extent(side + 'rack').hi[2],
      );
    }
    expect(
      parts.filter(({ name }) => /barrel|muzzle|missile/.test(name)),
    ).toEqual([]);
  });
});
