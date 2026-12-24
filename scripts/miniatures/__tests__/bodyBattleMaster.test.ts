/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, repeatedParts } from '../bodies/build';
import { bounds, check } from '../bodies/measure';
import { encodeStl, readTriangles } from '../bodies/stlFile';

describe('BattleMaster command bridge', () => {
  it('builds the complete 100-high body from closed solids without a print', () => {
    const entry = BODIES.battlemaster;
    expect(entry).toBeDefined();
    expect(entry.inputs).toBeUndefined();
    const parts = entry.make(new Map());
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    // All weapons fit live. A printed rack would take precedence over the shelf.
    expect(parts.filter((p) => p.name.startsWith('WEAPON-'))).toEqual([]);
    const { bytes, sha256 } = encodeStl(parts.flatMap((p) => p.mesh));
    const mesh = readTriangles(bytes);
    const { lo, hi } = bounds(mesh);
    expect([lo[0], hi[0], lo[2], hi[2]]).toEqual([-47, 47, 0, 100]);
    expect(check(mesh).open).toBe(0);
    expect(attachedGroups(mesh)).toHaveLength(1);
    expect(sha256).toBe(
      'f02cfa8dc93bd0f320f27107b6d441bfef07bb99bc0d65c99201929e4b28b706',
    );
  });
});
