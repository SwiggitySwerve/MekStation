/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts } from '../bodies/build';
import { SIDE_CUT_SHARE } from '../bodies/galleryCuts';
import { ARM_CUT_SHARE } from '../bodies/griffin/layout';
import { bounds } from '../bodies/measure';
import { encodeStl } from '../bodies/stlFile';
import { separateWeapons, written } from './bodyShapes.test-support';

describe('Griffin GRF-1N', () => {
  const build = () => BODIES.griffin.make(new Map());
  it('stands on both feet and stays in one piece after the guns lift out', () => {
    const parts = build();
    expect(brokenParts(parts)).toEqual([]);
    const bare = written(
      parts.filter((p) => !p.name.startsWith('WEAPON-')).flatMap((p) => p.mesh),
    );
    expect(attachedGroups(bare)).toHaveLength(1);
    expect(bounds(bare).hi[2]).toBe(100);
    for (const side of ['left', 'right']) {
      for (const pad of ['toe', 'heel']) {
        expect(
          bounds(parts.find((p) => p.name === pad + '-' + side)!.mesh).lo[2],
        ).toBe(0);
      }
    }
    expect(separateWeapons(parts)).toEqual(['WEAPON-lrm10', 'WEAPON-ppc']);
  });

  it('keeps the drum and launcher between the torso cuts', () => {
    const parts = build();
    const width = bounds(parts.flatMap((p) => p.mesh)).hi[0] * 2;
    const launcher = parts.filter(
      (p) => p.name.startsWith('drum-') || p.name === 'WEAPON-lrm10',
    );
    const { lo, hi } = bounds(launcher.flatMap((p) => p.mesh));
    expect(lo[0]).toBeGreaterThan(width * SIDE_CUT_SHARE);
    expect(hi[0]).toBeLessThan(width * ARM_CUT_SHARE);
  });

  it('reproduces the approved print', () => {
    expect(encodeStl(build().flatMap((p) => p.mesh)).sha256).toBe(
      '449deff4ad799d2256b4309c3b008a4b6253e3b191c5015da4c4e492abfeff22',
    );
  });
});
