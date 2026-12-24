/** The assembly and the loose spares stand in for the downloaded kit.
 * @spec docs/miniature-weapon-mounts.md
 */
import { attachedGroups } from '../bodies/attach';
import { brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { goliath, GOLIATH_PRINT } from '../bodies/goliath';
import { bounds } from '../bodies/measure';
import { type Mesh } from '../bodies/mesh';
import { box, mirrorX } from '../bodies/shapes';
import { place } from '../bodies/solids';
import { encodeStl, readTriangles } from '../bodies/stlFile';

const hull = box(-28, 28, -39, 39, 48, 80);
const turret = box(-16, 16, -40, 30, 74, 100);
const fore = box(18, 34, -40, -13, 0, 67);
const aft = box(18, 34, 11, 46, 0, 64);
const kit = (rear: Mesh = aft, roof: Mesh = turret) => [
  ...hull,
  ...roof,
  ...fore,
  ...mirrorX(fore),
  ...rear,
  ...mirrorX(rear),
  ...place(turret, { at: [75, 0, 0] }),
];

describe('Goliath working file', () => {
  it('requires the pinned input', () => {
    expect(() => buildBody('goliath', 'unused.stl')).toThrow(
      GOLIATH_PRINT.original,
    );
  });
  it('rejects a missing leg pair or mounted turret even with a spare', () => {
    expect(() => goliath(kit([]))).toThrow(/rear/);
    expect(() => goliath(kit(aft, []))).toThrow(/turret/);
  });
  const parts = goliath(kit());
  const mesh = (name: string) => parts.find((p) => p.name === name)!.mesh;
  it('writes one connected body of outward solids without the spare parts', () => {
    const written = readTriangles(
      encodeStl(parts.flatMap((p) => p.mesh)).bytes,
    );
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    expect(attachedGroups(written)).toHaveLength(1);
    const { lo, hi } = bounds(written);
    expect([lo[2], hi[2]]).toEqual([0, 100]);
    expect(hi[0]).toBeLessThan(60);
    expect(lo[0]).toBeCloseTo(-hi[0], 4);
  });
  it('removes the printed barrel and nose and leaves the new front plates flat', () => {
    for (const [name, y] of [
      ['turret', 10.5],
      ['hull', 14.5],
      ['mantlet', 32],
      ['battery-right', 29],
      ['battery-left', 29],
      ['chin', 47],
    ] as const) {
      const face = mesh(name);
      expect(bounds(face).hi[1]).toBeCloseTo(y, 4);
      expect(
        face.filter((t) => t.every((p) => Math.abs(p[1] - y) < 1e-4)).length,
      ).toBeGreaterThanOrEqual(2);
    }
  });
  it('tracks a wider rear stance and keeps both shoes on the ground', () => {
    const moved = goliath(kit(place(aft, { at: [2, 0, 0] })));
    for (const side of ['right', 'left']) {
      const name = 'rear-sole-' + side;
      const { lo } = bounds(moved.find((p) => p.name === name)!.mesh);
      expect(lo[0] - bounds(mesh(name)).lo[0]).toBeCloseTo(
        side === 'right' ? 2 : -2,
        4,
      );
      expect(lo[2]).toBe(0);
    }
  });
});
