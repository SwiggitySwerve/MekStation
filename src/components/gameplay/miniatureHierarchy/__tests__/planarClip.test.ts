/**
 * Tests for pure browser-safe planar clipping geometry and 2D ear-clipping cap triangulation.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import * as trimCap from '../../../../../scripts/miniatures/mounts/trimCap';
import {
  capLoops2D,
  liveEdges,
  loopArea,
  planeFrame,
  traceLoops,
  type Uv2,
} from '../planarClip';

describe('planarClip', () => {
  it('constructs a right-handed orthonormal planeFrame and rejects invalid inputs', () => {
    const f = planeFrame([1, 2, 3], [0, 0, 5]);
    expect(f.origin).toEqual([1, 2, 3]);
    expect(f.normal[0]).toBeCloseTo(0, 12);
    expect(f.normal[1]).toBeCloseTo(0, 12);
    expect(f.normal[2]).toBeCloseTo(1, 12);
    // u × v = normal
    const cx = f.u[1] * f.v[2] - f.u[2] * f.v[1];
    const cy = f.u[2] * f.v[0] - f.u[0] * f.v[2];
    const cz = f.u[0] * f.v[1] - f.u[1] * f.v[0];
    expect(cx).toBeCloseTo(f.normal[0], 12);
    expect(cy).toBeCloseTo(f.normal[1], 12);
    expect(cz).toBeCloseTo(f.normal[2], 12);

    expect(() => planeFrame([0, 0, 0], [0, 0, 0])).toThrow(/non-zero normal/i);
    expect(() => planeFrame([NaN, 0, 0], [0, 0, 1])).toThrow(/finite/i);
  });

  it('computes signed loopArea and cancels/dedupes liveEdges', () => {
    const pts: Uv2[] = [
      [0, 0],
      [4, 0],
      [4, 3],
      [0, 3],
    ];
    const uv = (n: number) => pts[n];
    expect(loopArea([0, 1, 2, 3], uv)).toBeCloseTo(12, 12);
    expect(loopArea([0, 3, 2, 1], uv)).toBeCloseTo(-12, 12);

    const res = liveEdges([
      [0, 1],
      [0, 1], // duplicate
      [1, 2],
      [2, 1], // cancels [1, 2]
      [2, 3],
    ]);
    expect(res.duplicate).toBe(1);
    expect(res.cancelled).toBe(1);
    expect(res.edges).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });

  it('traces closed loops, throws on open boundaries in strict mode, and skips open branches when non-strict', () => {
    const pts: Uv2[] = [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
      [5, 0],
      [6, 0],
    ];
    const uv = (n: number) => pts[n];
    const closedEdges: readonly (readonly [number, number])[] = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
    ];
    const withOpenTail: readonly (readonly [number, number])[] = [
      ...closedEdges,
      [4, 5],
      [1, 4],
    ];

    expect(traceLoops(closedEdges, uv, { strict: true })).toEqual([
      [0, 1, 2, 3],
    ]);
    expect(() => traceLoops(withOpenTail, uv, { strict: true })).toThrow(
      /open/i,
    );

    const relaxed = traceLoops(withOpenTail, uv, { strict: false });
    expect(relaxed).toHaveLength(1);
    expect(loopArea(relaxed[0], uv)).toBeCloseTo(4, 12);
  });

  it('triangulates concave polygons and polygons with holes in capLoops2D without Three.js', () => {
    // Concave L-shape: area = 4*4 - 2*2 = 12
    const lPts: Uv2[] = [
      [0, 0],
      [4, 0],
      [4, 2],
      [2, 2],
      [2, 4],
      [0, 4],
    ];
    const lUv = (n: number) => lPts[n];
    const lTris = capLoops2D([[0, 1, 2, 3, 4, 5]], lUv);
    expect(lTris).toHaveLength(4);
    let lArea = 0;
    for (const [a, b, c] of lTris) {
      const [ax, ay] = lUv(a);
      const [bx, by] = lUv(b);
      const [cx, cy] = lUv(c);
      const triArea = ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2;
      expect(triArea).toBeGreaterThan(0);
      lArea += triArea;
    }
    expect(lArea).toBeCloseTo(12, 10);

    // Outer 6x6 square (area 36) with inner 2x2 clockwise hole (area -4) -> net 32
    const hPts: Uv2[] = [
      [0, 0],
      [6, 0],
      [6, 6],
      [0, 6],
      [2, 2],
      [2, 4],
      [4, 4],
      [4, 2],
    ];
    const hUv = (n: number) => hPts[n];
    const hTris = capLoops2D(
      [
        [0, 1, 2, 3],
        [4, 5, 6, 7],
      ],
      hUv,
    );
    expect(hTris.length).toBeGreaterThanOrEqual(8);
    let hArea = 0;
    for (const [a, b, c] of hTris) {
      const [ax, ay] = hUv(a);
      const [bx, by] = hUv(b);
      const [cx, cy] = hUv(c);
      const triArea = ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2;
      expect(triArea).toBeGreaterThan(0);
      hArea += triArea;
    }
    expect(hArea).toBeCloseTo(32, 10);

    // Orphan clockwise hole outside any outline is skipped cleanly
    expect(capLoops2D([[4, 5, 6, 7]], hUv)).toEqual([]);
  });

  it('is the single owner reused by scripts/miniatures/mounts/trimCap.ts', () => {
    expect(trimCap.loopArea).toBe(loopArea);
    expect(trimCap.liveEdges).toBe(liveEdges);
    expect(trimCap.planeFrame([1, 2, 3], [0, 1, 0])).toEqual(
      planeFrame([1, 2, 3], [0, 1, 0]),
    );
  });
});
