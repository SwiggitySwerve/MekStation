/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, repeatedParts } from '../bodies/build';
import { bounds, windingAt } from '../bodies/measure';
import { encodeStl, readTriangles } from '../bodies/stlFile';

describe('Commando COM-2D body', () => {
  const parts = BODIES.commando.make(new Map());
  const mesh = parts.flatMap((p) => p.mesh);

  it('builds an original body with no fixed weapons or loose shells', () => {
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.filter((p) => p.name.startsWith('WEAPON-'))).toEqual([]);
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    const written = readTriangles(encodeStl(mesh).bytes);
    expect(attachedGroups(written)).toHaveLength(1);
    const { lo, hi } = bounds(written);
    expect([lo[0], hi[0], lo[2], hi[2]]).toEqual([-32, 32, 0, 100]);
  });

  it('reproduces the reviewed print', () => {
    expect(encodeStl(mesh).sha256).toBe(
      '7285279bbb983cdb57d18805a6ff05ff44b61d5edcc27ec1e5aff13d085588c9',
    );
  });

  it('backs the chest launcher and both tiers of arm and torso rockets with flat doors', () => {
    const inside = windingAt(mesh);
    function face(x: number, y: number, z: number, w: number, h: number) {
      for (const dx of [-w / 2, 0, w / 2]) {
        for (const dz of [-h / 2, 0, h / 2]) {
          expect(inside([x + dx, y - 0.08, z + dz])).not.toBe(0);
          expect(inside([x + dx, y + 0.08, z + dz])).toBe(0);
        }
      }
    }
    face(0, 13.2, 75.8, 9.2, 6.6);
    for (const sign of [-1, 1]) {
      for (const z of [79.8, 67.4]) face(sign * 15.24, 8.6, z, 7.3, 11.6);
      for (const z of [56.3, 47.4]) face(sign * 26.3, 14, z, 11, 7.2);
    }
  });
});
