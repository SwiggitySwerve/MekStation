/** @spec docs/miniature-weapon-mounts.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import list from '../bodies/dragon/parts.json';
import { describeBody, describeSoundBody } from './bodyFiles.test-support';
import { partExtent } from './bodySurface.test-support';

describeSoundBody('dragon', list);
describeBody('dragon', ({ body, parts, raw }) => {
  const names = parts.map((p) => p.name);
  const extent = partExtent(parts);

  it('keeps the belt and both hip pins on the planted legs as the torso turns', () => {
    expect(parts).toHaveLength(301);
    expect(raw.indices.length / 3).toBe(33456);
    for (const name of names) {
      const lower = /^[lr]l-|^ct-(groin|pelvis|hip|belt)/.test(name);
      expect([name, body.finish(name).group]).toEqual([
        name,
        lower ? G.Lower : G.Upper,
      ]);
    }
    for (const foot of ['ll-foot', 'rl-foot'])
      expect(extent(foot).lo[2]).toBeCloseTo(0, 4);
    expect(extent('rl-foot').lo[1]).toBeGreaterThan(extent('ll-foot').hi[1]);
  });

  it('paints the vents and grip dark and leaves the empty arm sockets armored', () => {
    for (const side of ['l', 'r']) {
      expect(body.finish(side + 'a-drum-bearing').material).toBe(M.Weapon);
      expect(body.finish(side + 'a-socket').material).toBe(M.Armor);
      expect(body.finish(side + 't-frame-duct').material).toBe(M.Frame);
      expect(
        names.filter((n) => n.startsWith(side + 't-rear-return-')),
      ).toHaveLength(4);
    }
    expect(body.finish('lt-socket-rim').material).toBe(M.Weapon);
    expect(body.finish('la-frame-grip').material).toBe(M.Frame);
    expect(names.filter((n) => n.startsWith('la-finger-'))).toHaveLength(4);
    expect(
      names.filter((n) =>
        /barrel|muzzle|missile|cannon|ra-(finger|palm|thumb)/.test(n),
      ),
    ).toEqual([]);
  });
});
