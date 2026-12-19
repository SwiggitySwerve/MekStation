/**
 * Planar trim and cap of a baked protrusion, on synthetic prints.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { ShapeUtils, Vector2 } from 'three';

import { enumerateShells } from '../mounts/source';
import { trimProtrusion } from '../mounts/trim';
import {
  TrimBoxFrame,
  TrimFailure,
  TrimMode,
  isTrimError,
  type ITrimCut,
  type ITrimMesh,
  type ITrimResult,
  type TrimVec,
} from '../mounts/trimTypes';

type P2 = readonly [number, number];

class Builder {
  readonly positions: number[] = [];
  readonly indices: number[] = [];
  point(x: number, y: number, z: number) {
    this.positions.push(x, y, z);
    return this.positions.length / 3 - 1;
  }
  tri(a: number, b: number, c: number) {
    this.indices.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }
  /** Box with outward winding; the top face has these holes (counter-
   * clockwise rings of vertex ids at the top height). */
  box(lo: TrimVec, hi: TrimVec, holes: readonly (readonly number[])[] = []) {
    const [x0, y0, z0] = lo,
      [x1, y1, z1] = hi;
    const b = [
      this.point(x0, y0, z0),
      this.point(x1, y0, z0),
      this.point(x1, y1, z0),
      this.point(x0, y1, z0),
    ];
    const t = [
      this.point(x0, y0, z1),
      this.point(x1, y0, z1),
      this.point(x1, y1, z1),
      this.point(x0, y1, z1),
    ];
    this.quad(b[0], b[3], b[2], b[1]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(b[i], b[j], t[j], t[i]);
    }
    const v2 = (i: number) =>
      new Vector2(this.positions[3 * i], this.positions[3 * i + 1]);
    const contour = t.map(v2);
    const inner = holes.map((h) => [...h].reverse().map(v2));
    const ids = [...t, ...holes.flatMap((h) => [...h].reverse())];
    for (const [i, j, k] of ShapeUtils.triangulateShape(contour, inner)) {
      const [a, b2, c] = [ids[i], ids[j], ids[k]];
      const [ax, ay] = [this.positions[3 * a], this.positions[3 * a + 1]];
      const [bx, by] = [this.positions[3 * b2], this.positions[3 * b2 + 1]];
      const [cx, cy] = [this.positions[3 * c], this.positions[3 * c + 1]];
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (area > 0) this.tri(a, b2, c);
      else this.tri(a, c, b2);
    }
  }
  ring(c: P2, r: number, z: number, n: number) {
    return Array.from({ length: n }, (_, i) => {
      const a = (2 * Math.PI * i) / n;
      return this.point(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), z);
    });
  }
  /** Outward wall from ring `lo` up to ring `hi` (both counter-clockwise). */
  wall(lo: readonly number[], hi: readonly number[], inward = false) {
    for (let i = 0; i < lo.length; i++) {
      const j = (i + 1) % lo.length;
      if (inward) this.quad(lo[j], lo[i], hi[i], hi[j]);
      else this.quad(lo[i], lo[j], hi[j], hi[i]);
    }
  }
  disc(ring: readonly number[], up: boolean) {
    for (let i = 1; i + 1 < ring.length; i++)
      if (up) this.tri(ring[0], ring[i], ring[i + 1]);
      else this.tri(ring[0], ring[i + 1], ring[i]);
  }
  annulus(outer: readonly number[], inner: readonly number[]) {
    for (let i = 0; i < outer.length; i++) {
      const j = (i + 1) % outer.length;
      this.quad(outer[i], outer[j], inner[j], inner[i]);
    }
  }
  mesh(shells?: ITrimMesh['shells']): ITrimMesh {
    const positions = Float32Array.from(this.positions);
    const indices = Uint32Array.from(this.indices);
    return {
      positions,
      indices,
      shells: shells ?? enumerateShells(positions, indices),
    };
  }
}

const N = 16;
const BOX_LO: TrimVec = [0, 0, 0];
const BOX_HI: TrimVec = [10, 6, 4];
const UP = { point: [0, 0, 4] as TrimVec, normal: [0, 0, 1] as TrimVec };
const ngonArea = (r: number) => (N / 2) * r * r * Math.sin((2 * Math.PI) / N);

/** Box with solid barrels standing on its top face, fused into one shell. */
function fusedBarrels(
  centres: readonly P2[],
  height = 3,
  r = 1,
  extra?: (b: Builder) => void,
) {
  const b = new Builder();
  const rings = centres.map((c) => b.ring(c, r, 4, N));
  b.box(BOX_LO, BOX_HI, rings);
  for (const [i, c] of centres.entries()) {
    const top = b.ring(c, r, 4 + height, N);
    b.wall(rings[i], top);
    b.disc(top, true);
  }
  extra?.(b);
  return b;
}

function hollowTube(depth = 1.5) {
  const b = new Builder();
  const c: P2 = [5, 3];
  const outer = b.ring(c, 1.5, 4, N);
  b.box(BOX_LO, BOX_HI, [outer]);
  const outerTop = b.ring(c, 1.5, 7, N);
  const innerTop = b.ring(c, 0.8, 7, N);
  const innerLow = b.ring(c, 0.8, 4 - depth, N);
  b.wall(outer, outerTop);
  b.annulus(outerTop, innerTop);
  b.wall(innerLow, innerTop, true);
  b.disc(innerLow, true);
  return b;
}

const cut = (shell: number, box: [TrimVec, TrimVec], plane = UP): ITrimCut => ({
  shell,
  plane,
  box: { lo: box[0], hi: box[1] },
});

const key = (p: Float32Array, i: number) =>
  `${p[3 * i]},${p[3 * i + 1]},${p[3 * i + 2]}`;

/** Every edge (by position) used once in each direction. */
function openEdges(positions: Float32Array, indices: ArrayLike<number>) {
  const count = new Map<string, number>();
  for (let t = 0; t < indices.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const e =
        key(positions, indices[t + k]) +
        '>' +
        key(positions, indices[t + ((k + 1) % 3)]);
      count.set(e, (count.get(e) ?? 0) + 1);
    }
  const bad: string[] = [];
  for (const [e, n] of count) {
    const [a, b] = e.split('>');
    if (n !== 1 || count.get(b + '>' + a) !== 1) bad.push(e);
  }
  return bad;
}

function volume(positions: Float32Array, indices: ArrayLike<number>) {
  let v = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[t + k]);
    const p = positions;
    v +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
      p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}

function closedSolid(r: ITrimResult, volumeExpected: number) {
  expect(openEdges(r.positions, r.indices)).toEqual([]);
  expect(volume(r.positions, r.indices)).toBeCloseTo(volumeExpected, 3);
  for (const t of r.indices) expect(t).toBeLessThan(r.positions.length / 3);
}

const BOX_VOLUME = 10 * 6 * 4;
const SELECT: [TrimVec, TrimVec] = [
  [3, 1, 3.9],
  [7, 5, 8],
];

/** Each connected part of the result is closed. Returns their volumes. */
function closedParts(r: ITrimResult) {
  return enumerateShells(r.positions, r.indices).map((s) => {
    const idx = s.triangles.flatMap((t) => [
      ...r.indices.subarray(3 * t, 3 * t + 3),
    ]);
    expect(openEdges(r.positions, idx)).toEqual([]);
    return volume(r.positions, idx);
  });
}

function failure(mesh: ITrimMesh, c: ITrimCut) {
  try {
    trimProtrusion(mesh, c);
  } catch (e) {
    if (isTrimError(e)) return e;
    throw e;
  }
  throw Error('Trim did not fail');
}

describe('trimProtrusion', () => {
  it('cuts a fused barrel flush with the face and closes the box', () => {
    const b = fusedBarrels([[5, 3]]);
    const mesh = b.mesh();
    expect(mesh.shells).toHaveLength(1);
    const r = trimProtrusion(mesh, cut(0, SELECT));
    closedSolid(r, BOX_VOLUME);
    expect(r.removed).toHaveLength(2 * N + N - 2);
    expect(r.clipped).toEqual([]);
    expect(r.caps).toHaveLength(1);
    const [cap] = r.caps;
    expect(cap.loops).toBe(1);
    expect(cap.area).toBeCloseTo(ngonArea(1), 5);
    expect(cap.centre[0]).toBeCloseTo(5, 4);
    expect(cap.centre[1]).toBeCloseTo(3, 4);
    expect(cap.centre[2]).toBeCloseTo(4, 6);
    expect(cap.size[0]).toBeCloseTo(2, 5);
    expect(r.axes.normal).toEqual([0, 0, 1]);
    expect(r.capTriangles).toBe(N - 2);
    expect(r.added).toBe(N - 2);
    expect(r.maxCapDeviation).toBe(0);
    expect(r.pieces).toHaveLength(1);
    expect(r.notes.coplanarRemoved).toBe(0);
  });

  it('clips walls exactly at a plane above the face', () => {
    const mesh = fusedBarrels([[5, 3]]).mesh();
    const r = trimProtrusion(
      mesh,
      cut(0, SELECT, { point: [0, 0, 5.25], normal: [0, 0, 1] }),
    );
    closedSolid(r, BOX_VOLUME + ngonArea(1) * 1.25);
    expect(r.clipped).toHaveLength(2 * N);
    expect(r.removed).toHaveLength(N - 2);
    expect(r.caps[0].centre[2]).toBeCloseTo(5.25, 5);
    // Each wall quad's vertical edge and diagonal both cross the plane.
    expect(r.positions.length / 3).toBe(mesh.positions.length / 3 + 2 * N);
    // A quad keeps a quad (two triangles) and a triangle; the cap is added.
    expect(r.added).toBe(3 * N + r.capTriangles);
    expect(r.notes.thinCapTriangles).toBe(0);
  });

  it('removes a separate barrel shell whose base lies in the plane', () => {
    const b = new Builder();
    b.box(BOX_LO, BOX_HI);
    const base = b.ring([5, 3], 1, 4, N),
      top = b.ring([5, 3], 1, 7, N);
    b.disc(base, false);
    b.wall(base, top);
    b.disc(top, true);
    const mesh = b.mesh();
    expect(mesh.shells).toHaveLength(2);
    const r = trimProtrusion(mesh, cut(1, SELECT));
    closedSolid(r, BOX_VOLUME);
    expect(r.caps).toEqual([]);
    expect(r.notes.coplanarRemoved).toBe(N - 2);
    expect([...r.indices]).toEqual([...mesh.indices.subarray(0, 36)]);
  });

  it('caps a hollow tube as a ring and leaves the bore open', () => {
    const mesh = hollowTube(1.5).mesh();
    const r = trimProtrusion(mesh, cut(0, SELECT));
    const bore = ngonArea(0.8) * 1.5;
    closedSolid(r, BOX_VOLUME - bore);
    expect(r.caps).toHaveLength(1);
    expect(r.caps[0].loops).toBe(2);
    expect(r.caps[0].area).toBeCloseTo(ngonArea(1.5) - ngonArea(0.8), 5);
    expect(r.clipped).toHaveLength(2 * N);
  });

  it('caps two barrels side by side separately', () => {
    const mesh = fusedBarrels([
      [4, 3],
      [6.5, 3],
    ]).mesh();
    const r = trimProtrusion(
      mesh,
      cut(0, [
        [2, 1, 3.9],
        [8, 5, 8],
      ]),
    );
    closedSolid(r, BOX_VOLUME);
    expect(r.caps).toHaveLength(2);
    // Caps follow source triangle order, not position.
    expect(
      r.caps.map((c) => Math.round(c.centre[0] * 10)).sort((a, b) => a - b),
    ).toEqual([40, 65]);
    expect(r.pieces).toHaveLength(2);
  });

  it('welds an unwelded triangle soup by exact position', () => {
    const src = fusedBarrels([[5, 3]]).mesh();
    const positions = new Float32Array(src.indices.length * 3);
    for (let i = 0; i < src.indices.length; i++)
      positions.set(
        src.positions.subarray(3 * src.indices[i], 3 * src.indices[i] + 3),
        3 * i,
      );
    const indices = Uint32Array.from(src.indices, (_, i) => i);
    const triangles = Array.from({ length: indices.length / 3 }, (_, i) => i);
    const soup: ITrimMesh = {
      positions,
      indices,
      shells: [{ id: 0, triangles }],
    };
    const r = trimProtrusion(soup, cut(0, SELECT));
    closedSolid(r, BOX_VOLUME);
    expect(r.notes.welded).toBeGreaterThan(0);
    expect(r.caps).toHaveLength(1);
  });

  it('survives zero-area and doubled triangles and reports them', () => {
    let keptNeedle = -1;
    const b = fusedBarrels([[5, 3]], 3, 1, (x) => {
      // A collinear needle on the barrel side and one on the box bottom.
      const p = x.point(5, 2, 6),
        q = x.point(5, 2, 6.5),
        s = x.point(5, 2, 7);
      x.tri(p, q, s);
      keptNeedle = x.indices.length / 3;
      const u = x.point(1, 1, 0),
        v = x.point(2, 1, 0),
        w = x.point(3, 1, 0);
      x.tri(u, v, w);
    });
    // Double the box top face triangles that touch the barrel.
    const top = b.indices.length;
    const mesh0 = b.mesh();
    const doubled: number[] = [];
    for (let t = 0; t < top; t += 3) {
      const zs = [0, 1, 2].map(
        (k) => mesh0.positions[3 * b.indices[t + k] + 2],
      );
      if (zs.every((z) => z === 4)) doubled.push(...b.indices.slice(t, t + 3));
    }
    b.indices.push(...doubled);
    const mesh = b.mesh([
      {
        id: 0,
        triangles: Array.from({ length: b.indices.length / 3 }, (_, i) => i),
      },
    ]);
    const r = trimProtrusion(mesh, cut(0, SELECT));
    expect(r.notes.zeroArea).toBe(2);
    expect(r.notes.duplicateEdges).toBe(N);
    expect(r.caps).toHaveLength(1);
    expect(r.removed).toContain(keptNeedle - 1);
    expect(r.removed).not.toContain(keptNeedle);
    expect([...r.origin]).toContain(keptNeedle);
  });

  it('leaves crossing triangles far from the box bit-identical', () => {
    // A second, taller post on the same face, outside the selection box.
    const b = fusedBarrels(
      [
        [5, 3],
        [9, 3],
      ],
      3,
      0.5,
    );
    const mesh = b.mesh();
    const plane = { point: [0, 0, 5] as TrimVec, normal: [0, 0, 1] as TrimVec };
    const r = trimProtrusion(
      mesh,
      cut(
        0,
        [
          [3, 1, 3.9],
          [7, 5, 8],
        ],
        plane,
      ),
    );
    expect(r.pieces.map((p) => p.removed)).toEqual([true, false]);
    // Every triangle of the far post appears unchanged, in order.
    const far: number[] = [];
    for (let t = 0; t < mesh.indices.length / 3; t++) {
      const xs = [0, 1, 2].map(
        (k) => mesh.positions[3 * mesh.indices[3 * t + k]],
      );
      if (
        xs.every((x) => x > 8) &&
        [0, 1, 2].some(
          (k) => mesh.positions[3 * mesh.indices[3 * t + k] + 2] > 4,
        )
      )
        far.push(t);
    }
    expect(far.length).toBe(2 * N + N - 2);
    const kept = [...r.origin];
    for (const t of far) {
      const at = kept.indexOf(t);
      expect(at).toBeGreaterThanOrEqual(0);
      expect(kept.lastIndexOf(t)).toBe(at);
      expect([...r.indices.subarray(3 * at, 3 * at + 3)]).toEqual([
        ...mesh.indices.subarray(3 * t, 3 * t + 3),
      ]);
      expect(r.clipped).not.toContain(t);
    }
    expect(r.positions.subarray(0, mesh.positions.length)).toEqual(
      mesh.positions,
    );
    expect(r.caps).toHaveLength(1);
    expect(openEdges(r.positions, r.indices)).toEqual([]);
  });

  it('splits a barrel off as its own closed part', () => {
    const mesh = fusedBarrels([[5, 3]]).mesh();
    const r = trimProtrusion(mesh, {
      ...cut(0, SELECT, { point: [0, 0, 5.25], normal: [0, 0, 1] }),
      mode: TrimMode.Split,
    });
    const shells = enumerateShells(r.positions, r.indices);
    expect(shells.map((s) => s.triangles[0] >= r.split)).toEqual([false, true]);
    const [body, part] = closedParts(r);
    expect(body).toBeCloseTo(BOX_VOLUME + ngonArea(1) * 1.25, 3);
    expect(part).toBeCloseTo(ngonArea(1) * 1.75, 3);
    expect(r.removed).toHaveLength(N - 2);
    expect(r.indices.length / 3 - r.split).toBe(N - 2 + 3 * N + r.capTriangles);
  });

  it('frees a fused neighbour by a split and then a side trim', () => {
    // A block fused on the box top: split it off at the face, then trim
    // its outboard half with a side plane.
    const b = new Builder();
    const ring = [
      b.point(3, 2, 4),
      b.point(7, 2, 4),
      b.point(7, 4, 4),
      b.point(3, 4, 4),
    ];
    b.box(BOX_LO, BOX_HI, [ring]);
    const top = [
      b.point(3, 2, 7),
      b.point(7, 2, 7),
      b.point(7, 4, 7),
      b.point(3, 4, 7),
    ];
    b.wall(ring, top);
    b.disc(top, true);
    const first = trimProtrusion(b.mesh(), {
      ...cut(0, SELECT),
      mode: TrimMode.Split,
    });
    const next: ITrimMesh = {
      positions: first.positions,
      indices: first.indices,
      shells: enumerateShells(first.positions, first.indices),
    };
    expect(next.shells).toHaveLength(2);
    const r = trimProtrusion(
      next,
      cut(
        1,
        [
          [5, 1, 3.9],
          [8, 5, 8],
        ],
        { point: [5, 0, 0], normal: [1, 0, 0] },
      ),
    );
    const volumes = closedParts(r);
    expect(volumes[0]).toBeCloseTo(BOX_VOLUME, 4);
    expect(volumes[1]).toBeCloseTo(2 * 2 * 3, 4);
    expect(r.caps).toHaveLength(1);
    expect(r.caps[0].area).toBeCloseTo(2 * 3, 5);
    expect(r.split).toBe(r.indices.length / 3);
  });

  it('leaves a piece whose bounds overlap the box but no point is inside', () => {
    const mesh = fusedBarrels([
      [5, 3],
      [7.9, 4.9],
    ]).mesh();
    const box: [TrimVec, TrimVec] = [
      [3.9, 1.9, 3.9],
      [7.2, 4.1, 8],
    ];
    const r = trimProtrusion(mesh, cut(0, box));
    expect(r.pieces.map((p) => p.removed)).toEqual([true, false]);
    // Bounds of the kept piece do overlap the box.
    const kept = r.pieces[1];
    expect(kept.lo[0]).toBeLessThan(box[1][0]);
    expect(kept.lo[1]).toBeLessThan(box[1][1]);
    expect(r.caps).toHaveLength(1);
    expect(openEdges(r.positions, r.indices)).toEqual([]);
  });

  it('selects by a box in plane coordinates on a sloped face', () => {
    // Two barrels on a face tilted 45 degrees: the second barrel's points
    // enter any world box around the first, but not its plane footprint.
    const b = fusedBarrels(
      [
        [5, 2],
        [5, 4],
      ],
      3,
      0.8,
    );
    const c = Math.SQRT1_2;
    const tilt = (x: number, y: number, z: number): TrimVec => [
      x,
      y * c - z * c,
      y * c + z * c,
    ];
    for (let i = 0; i < b.positions.length; i += 3) {
      const [x, y, z] = tilt(
        b.positions[i],
        b.positions[i + 1],
        b.positions[i + 2],
      );
      b.positions[i] = x;
      b.positions[i + 1] = y;
      b.positions[i + 2] = z;
    }
    const mesh = b.mesh();
    const plane = { point: tilt(0, 0, 4), normal: tilt(0, 0, 1) };
    const world = failure(mesh, {
      shell: 0,
      plane,
      box: { lo: [4, -4.2, 3.6], hi: [6, -0.8, 7.3] },
    });
    expect(world.failure).toBe(TrimFailure.Ambiguous);
    const r = trimProtrusion(mesh, {
      shell: 0,
      plane,
      box: {
        frame: TrimBoxFrame.Plane,
        lo: [4.1, 1.1, -0.1],
        hi: [5.9, 2.9, 3.5],
      },
    });
    expect(r.pieces.map((p) => p.removed)).toEqual([true, false]);
    expect(openEdges(r.positions, r.indices)).toEqual([]);
    expect(volume(r.positions, r.indices)).toBeCloseTo(
      BOX_VOLUME + ngonArea(0.8) * 3,
      3,
    );
    expect(r.caps[0].centre[0]).toBeCloseTo(5, 4);
  });

  it('fails when the box cuts through a piece, naming its bounds', () => {
    const mesh = fusedBarrels([[5, 3]]).mesh();
    const e = failure(
      mesh,
      cut(0, [
        [3, 1, 3.9],
        [5, 5, 8],
      ]),
    );
    expect(e.failure).toBe(TrimFailure.Ambiguous);
    expect(e.message).toContain('[4.000, 2.000, 4.000]');
    expect(e.message).toContain('[6.000, 4.000, 7.000]');
  });

  it('fails when the plane misses the shell', () => {
    const mesh = fusedBarrels([[5, 3]]).mesh();
    const e = failure(
      mesh,
      cut(0, SELECT, { point: [0, 0, 9], normal: [0, 0, 1] }),
    );
    expect(e.failure).toBe(TrimFailure.PlaneMisses);
  });

  it('fails when no piece lies in the box, listing the pieces', () => {
    const mesh = fusedBarrels([[5, 3]]).mesh();
    const e = failure(
      mesh,
      cut(0, [
        [20, 20, 20],
        [21, 21, 21],
      ]),
    );
    expect(e.failure).toBe(TrimFailure.NothingSelected);
    expect(e.message).toContain('[4.000, 2.000, 4.000]');
  });

  it('fails on an open seam at the plane, naming the open points', () => {
    const b = fusedBarrels([[5, 3]]);
    // Drop the first box top-face triangle that touches the barrel ring.
    const mesh0 = b.mesh();
    for (let t = 30; t < b.indices.length; t += 3) {
      const near = [0, 1, 2].some((k) => {
        const i = b.indices[t + k];
        return (
          Math.hypot(
            mesh0.positions[3 * i] - 5,
            mesh0.positions[3 * i + 1] - 3,
          ) < 1.01
        );
      });
      if (near) {
        b.indices.splice(t, 3);
        break;
      }
    }
    const e = failure(b.mesh(), cut(0, SELECT));
    expect(e.failure).toBe(TrimFailure.OpenBoundary);
    expect(e.message).toMatch(/open at \d+ points: \[/);
  });

  it('fails on a zero normal and on an inside-out print', () => {
    const mesh = fusedBarrels([[5, 3]]).mesh();
    expect(
      failure(mesh, cut(0, SELECT, { point: [0, 0, 4], normal: [0, 0, 0] }))
        .failure,
    ).toBe(TrimFailure.Input);
    const flipped = Uint32Array.from(mesh.indices);
    for (let t = 0; t < flipped.length; t += 3)
      [flipped[t + 1], flipped[t + 2]] = [flipped[t + 2], flipped[t + 1]];
    expect(failure({ ...mesh, indices: flipped }, cut(0, SELECT)).failure).toBe(
      TrimFailure.Inverted,
    );
  });

  it('is deterministic and leaves its input untouched', () => {
    const mesh = hollowTube().mesh();
    const before = {
      p: Float32Array.from(mesh.positions),
      i: Uint32Array.from(mesh.indices),
      s: JSON.stringify(mesh.shells),
    };
    const a = trimProtrusion(mesh, cut(0, SELECT));
    const b = trimProtrusion(mesh, cut(0, SELECT));
    expect(Buffer.from(a.positions.buffer)).toEqual(
      Buffer.from(b.positions.buffer),
    );
    expect(Buffer.from(a.indices.buffer)).toEqual(
      Buffer.from(b.indices.buffer),
    );
    expect(a.digest).toBe(b.digest);
    expect(a.capDigest).toBe(b.capDigest);
    expect(a.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(mesh.positions).toEqual(before.p);
    expect(mesh.indices).toEqual(before.i);
    expect(JSON.stringify(mesh.shells)).toBe(before.s);
  });
});
