/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { applyClipAndCapCut as clipAndCap } from '../bodySegmentationClip';
import { type ISectionCut, SectionCutMode } from '../hardpoints';
import { SectionId } from '../sectionHierarchy';

/** Cut as the game does. A boxed cut does the same with and without repair. */
const applyClipAndCapCut = (
  mesh: readonly IMiniatureSurface[],
  whole: ISectionCut,
) => clipAndCap(mesh, whole, true);

const cut: ISectionCut = {
  section: SectionId.LEFT_THIGH,
  mode: SectionCutMode.CLIP_AND_CAP,
  group: G.Lower,
  plane: { point: [0, 0, 0.4], normal: [0, 0, -1] },
  bounds: { lo: [-2, -2, -2], hi: [-0.25, 2, 2] },
  clipBounds: true,
};

// Closed 2 x 2 x 2 cube with an artist-authored Frame underside. Material
// boundaries deliberately duplicate vertices, like the converted prints.
function panel(material: M, indices: number[]): IMiniatureSurface {
  const positions = new Float32Array([
    -1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1,
    -1, 1, 1,
  ]);
  return {
    group: G.Lower,
    material,
    positions,
    normals: positions.map((v) => v / Math.sqrt(3)),
    indices: new Uint32Array(indices),
  };
}
const base = panel(M.Frame, [0, 2, 1, 0, 3, 2]);
const walls = panel(
  M.Armor,
  [0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
);
const top = panel(M.Armor, [4, 5, 6, 4, 6, 7]);
const cube = [base, walls, top];

// Check every edge (including off-plane walls and seams through original
// materials) against a separately welded, oppositely wound matching edge.
function volume(mesh: readonly IMiniatureSurface[]) {
  const edges = new Map<string, number>();
  let total = 0;
  for (const { positions: p, indices: idx } of mesh) {
    const vertex = (i: number) =>
      Array.from(p.subarray(3 * idx[i], 3 * idx[i] + 3));
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [vertex(i), vertex(i + 1), vertex(i + 2)];
      const cross = [
        b[1] * c[2] - b[2] * c[1],
        b[2] * c[0] - b[0] * c[2],
        b[0] * c[1] - b[1] * c[0],
      ];
      total += a.reduce((v, x, j) => v + x * cross[j], 0) / 6;
      for (const [from, to] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const key = from + '>' + to;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
  }
  const bad = [...edges].filter(
    ([key, n]) =>
      n !== 1 || edges.get(key.split('>').reverse().join('>')) !== 1,
  );
  expect(bad).toEqual([]);
  return total;
}

it('cuts the selected corner only and closes both planes across artist materials', () => {
  const upper = { ...walls, group: G.Upper };
  const result = applyClipAndCapCut([...cube, upper], cut);
  expect(result.surfaces).toContain(upper);
  expect(result.capTriangles).toBeGreaterThan(0);
  expect(result.removedTriangles).toBeGreaterThan(0);
  expect(
    volume(result.surfaces.filter((s) => s.group === G.Lower)),
  ).toBeCloseTo(8 - 0.75 * 2 * 1.4, 5);
  expect(applyClipAndCapCut([...cube, upper], cut)).toEqual(result);
});

it('leaves an independent limb beyond the box byte-identical even if the main plane crosses it', () => {
  const untouched = {
    ...walls,
    material: M.Helmet,
    positions: walls.positions.map((v, i) => (i % 3 === 0 ? v + 4 : v)),
  };
  const result = applyClipAndCapCut([...cube, untouched], cut);
  expect(result.surfaces.find((s) => s.material === M.Helmet)).toEqual(
    untouched,
  );
  expect(
    volume(result.surfaces.filter((s) => s.material !== M.Helmet)),
  ).toBeCloseTo(8 - 0.75 * 2 * 1.4, 5);
});

it('closes a notch inside a face even when no source vertex lies in bounds', () => {
  const result = applyClipAndCapCut(cube, {
    ...cut,
    bounds: { lo: [-0.55, -0.4, -1], hi: [0.25, 0.1, 1] },
  });
  expect(result.removedTriangles).toBeGreaterThan(0);
  expect(volume(result.surfaces)).toBeCloseTo(8 - 0.8 * 0.5 * 1.4, 5);
});

it.each([
  ['main plane', [0.4, -0.25, 2], [0.4, 0, 2], 8 - 1 * 2 * 1.4],
  ['x wall', [0.4, -0.25, 2], [0.65, -0.25, 2], 8 - 0.75 * 2 * 1.65],
  [
    'y wall',
    [0.3, -0.4, 0.5],
    [0.2, 0.1, 0.5],
    8 - 0.6 * 1.5 * 1.3 - 0.5 * 1.5 * 1.2,
  ],
] as const)(
  'keeps a cascade closed where the shin and thigh share the %s',
  (_wall, first, second, expected) => {
    const slice = (
      [z, x, y]: readonly number[],
      section: SectionId,
    ): ISectionCut => ({
      ...cut,
      section,
      plane: { ...cut.plane, point: [0, 0, z] },
      bounds: { lo: [-2, -2, -2], hi: [x, y, 2] },
    });
    const thigh = applyClipAndCapCut(cube, slice(first, SectionId.LEFT_THIGH));
    const shin = applyClipAndCapCut(
      thigh.surfaces,
      slice(second, SectionId.LEFT_SHIN),
    );
    expect(volume(shin.surfaces)).toBeCloseTo(expected, 5);
  },
);

it('removes the shared interior wall when both neighboring legs are lost', () => {
  const first = applyClipAndCapCut(cube, cut);
  const both = applyClipAndCapCut(first.surfaces, {
    ...cut,
    section: SectionId.RIGHT_THIGH,
    bounds: { lo: [-0.25, -2, -2], hi: [2, 2, 2] },
  });
  for (const { positions, indices } of both.surfaces) {
    expect(indices.every((i) => positions[3 * i + 2] >= Math.fround(0.4))).toBe(
      true,
    );
  }
  expect(volume(both.surfaces)).toBeCloseTo(2 * 2 * 0.6, 5);
});

it('leaves no floating cap when the next cut removes the opposite side of the same plane', () => {
  const first = applyClipAndCapCut(cube, cut);
  const both = applyClipAndCapCut(first.surfaces, {
    ...cut,
    plane: { ...cut.plane, normal: [0, 0, 1] },
  });
  for (const { positions, indices } of both.surfaces) {
    expect(indices.every((i) => positions[3 * i] >= -0.25)).toBe(true);
  }
  expect(volume(both.surfaces)).toBeCloseTo(1.25 * 2 * 2, 5);
});

it('keeps a welded panel in the contour even when the panel lies outside the selected area', () => {
  const right = {
    ...walls,
    material: M.Helmet,
    indices: walls.indices.slice(6, 12),
  };
  const others = {
    ...walls,
    indices: walls.indices.filter((_, i) => i < 6 || i >= 12),
  };
  const result = applyClipAndCapCut([base, others, right, top], cut);
  expect(volume(result.surfaces)).toBeCloseTo(8 - 0.75 * 2 * 1.4, 5);
});

it('keeps paint keys unique when a cap shares the material of an unrelated panel', () => {
  const trim = { ...base, material: M.Trim };
  const frame = {
    ...top,
    material: M.Frame,
    positions: top.positions.map((v, i) => (i % 3 === 0 ? v + 4 : v)),
  };
  const result = applyClipAndCapCut([trim, walls, top, frame], cut);
  const materials = result.surfaces.map((s) => s.material);
  expect(new Set(materials).size).toBe(materials.length);
});

it('leaves a welded visor outside the selected arm byte-identical and the hull closed', () => {
  const eye = {
    ...walls,
    material: M.Eye,
    indices: walls.indices.slice(6, 12),
  };
  const shell = {
    ...walls,
    indices: walls.indices.filter((_, i) => i < 6 || i >= 12),
  };
  const result = applyClipAndCapCut([base, shell, eye, top], cut);
  expect(result.surfaces.find((s) => s.material === M.Eye)).toEqual(eye);
  expect(volume(result.surfaces)).toBeCloseTo(8 - 0.75 * 2 * 1.4, 5);
});

it('preserves a source opening instead of capping an unclosed contour', () => {
  const open = { ...walls, indices: walls.indices.slice(6) };
  const result = applyClipAndCapCut([base, open, top], {
    ...cut,
    bounds: { lo: [-1, -1, -1], hi: [1, 1, 1] },
  });
  expect(result.capTriangles).toBe(0);
  expect(result.removedTriangles).toBeGreaterThan(0);
});

it('leaves previously calibrated whole-triangle bounds unchanged without the opt-in', () => {
  const result = applyClipAndCapCut(cube, {
    ...cut,
    clipBounds: undefined,
    bounds: { lo: [-0.55, -0.4, -1], hi: [0.25, 0.1, 1] },
  });
  expect(result.removedTriangles).toBe(0);
  expect(result.capTriangles).toBe(0);
  expect(volume(result.surfaces)).toBeCloseTo(8, 5);
});

// One face from a different material uses the adjacent float32 value.
// The far side of the panel keeps its original artist-authored seam.
function shiftedBack(delta: number, diagonal = false) {
  const back = {
    ...walls,
    material: M.Trim,
    indices: walls.indices.slice(0, 6),
    positions: walls.positions.map((v, i) =>
      i % 3 === 1 ? v + delta : diagonal && i % 3 === 0 ? v * (1 - delta) : v,
    ),
  };
  return [base, { ...walls, indices: walls.indices.slice(6) }, back, top];
}
const fullCut = {
  ...cut,
  bounds: { lo: [-10, -10, -10], hi: [10, 10, 10] },
} as const;

const plainCut: ISectionCut = {
  ...cut,
  bounds: undefined,
  clipBounds: undefined,
};

function assertClosedPlane(mesh: readonly IMiniatureSurface[], height = 0.4) {
  const balance = new Map<string, number>();
  for (const { positions: p, indices: idx } of mesh) {
    for (let i = 0; i < idx.length; i += 3) {
      for (let e = 0; e < 3; e++) {
        const a = 3 * idx[i + e],
          b = 3 * idx[i + ((e + 1) % 3)];
        if (
          p[a + 2] !== Math.fround(height) ||
          p[b + 2] !== Math.fround(height)
        )
          continue;
        const from = p.slice(a, a + 3).join(','),
          to = p.slice(b, b + 3).join(',');
        const key = from < to ? from + '|' + to : to + '|' + from;
        balance.set(key, (balance.get(key) ?? 0) + (from < to ? 1 : -1));
      }
    }
  }
  expect(balance.size).toBeGreaterThan(0);
  expect([...balance].filter(([, n]) => n !== 0)).toEqual([]);
}

function panelJunction(whole: ISectionCut, subdivide: boolean, slope = 0) {
  // At z=40 the converted print's coordinate precision is 2^-18. The
  // back panel differs by four float steps in y, but less than one in z.
  const height = 40.4;
  const mesh = shiftedBack(2 ** -22).map((s) => {
    const positions = s.positions.slice();
    for (let i = 0; i < positions.length; i += 3) {
      positions[i + 2] += 40;
      if (s.material === M.Trim) {
        if (subdivide && positions[i + 2] < height) positions[i + 2] += 0.4;
        positions[i + 1] += slope * (positions[i + 2] - height);
      }
    }
    return { ...s, positions };
  });
  return applyClipAndCapCut(mesh, {
    ...whole,
    plane: { ...cut.plane, point: [0, 0, height] },
    ...(whole.bounds && { bounds: { lo: [-2, -2, 38], hi: [2, 2, 42] } }),
  });
}

// A box around the whole model and no box at all describe the same cut, so
// both must close the same outlines and leave the same ones open.
describe.each<[string, ISectionCut]>([
  ['a box', fullCut],
  ['no box', plainCut],
])('the outline of a cut with %s', (_, whole) => {
  it.each([false, true])(
    'welds complementary endpoints one float32 step apart per component (diagonal %s)',
    (diagonal) => {
      const result = applyClipAndCapCut(shiftedBack(2 ** -24, diagonal), whole);
      expect(result.capTriangles).toBeGreaterThan(0);
      assertClosedPlane(result.surfaces);
    },
  );

  it('preserves the directed edge count where overlapping shells share one contour segment', () => {
    // Same right panel, different left panel. Losing either occurrence of
    // their shared directed edge opens one of the two otherwise closed loops.
    const other = cube.map((s) => ({
      ...s,
      positions: s.positions.map((v, i) => (i % 3 === 0 && v < 0 ? 0 : v)),
    }));
    const result = applyClipAndCapCut([...cube, ...other], whole);
    assertClosedPlane(result.surfaces);
    expect(result.capTriangles).toBe(12);
  });

  it('does not span a real slit between separate source panels', () => {
    expect(applyClipAndCapCut(shiftedBack(2 ** -22), whole).capTriangles).toBe(
      0,
    );
  });

  it('aligns overlapping copies of one edge only at equal opposite multiplicity', () => {
    const layer = shiftedBack(2 ** -24);
    const doubled = applyClipAndCapCut([...layer, ...layer], whole);
    expect(doubled.capTriangles).toBe(12);
    assertClosedPlane(doubled.surfaces);
  });

  it('leaves a repeated shell end open when only a single matching edge exists', () => {
    const layer = shiftedBack(2 ** -24);
    const unbalanced = applyClipAndCapCut([...layer, layer[1]], whole);
    expect(unbalanced.capTriangles).toBe(0);
  });

  it('aligns differently subdivided source edges that coincide across their overlap', () => {
    const result = panelJunction(whole, true);
    expect(result.capTriangles).toBeGreaterThan(0);
    assertClosedPlane(result.surfaces, 40.4);
  });

  it('preserves a narrow gap between equally divided source panels', () => {
    expect(panelJunction(whole, false).capTriangles).toBe(0);
  });

  it('preserves distinct source edges that converge only at the cut plane', () => {
    expect(panelJunction(whole, true, 0.00005).capTriangles).toBe(0);
  });
});

const edgesOf = (mesh: readonly IMiniatureSurface[]) =>
  mesh.flatMap(({ positions: p, indices }) =>
    Array.from(indices, (v, i) => {
      const next = indices[i % 3 === 2 ? i - 2 : i + 1];
      const [from, to] = [v, next].map((n) => p.slice(3 * n, 3 * n + 3));
      return from.join() + '>' + to.join();
    }),
  );

it('gives each layer of doubled skin its cap', () => {
  const single = applyClipAndCapCut(cube, plainCut);
  assertClosedPlane(single.surfaces);
  expect(single.capTriangles).toBe(6);
  const doubled = applyClipAndCapCut([...cube, ...cube], plainCut);
  assertClosedPlane(doubled.surfaces);
  expect(doubled.capTriangles).toBe(12);
});

type Node = readonly [number, number];
const [O, X, Y, HALF]: Node[] = [
  [0, 0],
  [4, 0],
  [0, 4],
  [2, 0],
];
const level: ISectionCut = {
  ...plainCut,
  plane: { point: [0, 0, 0], normal: [0, 0, 1] },
};
/** A closed shell around a ring that lies in the plane, with a tip above and
 * one below. */
function spindle(ring: readonly Node[], reach: number, y = 1) {
  const n = ring.length;
  const positions = new Float32Array(
    [...ring.map((p) => [...p, 0]), [1, y, -reach], [1, y, reach]].flat(),
  );
  const indices = ring.flatMap((_, i) => {
    const next = (i + 1) % n;
    return [i, next, n + 1, next, i, n];
  });
  return {
    ...base,
    positions,
    normals: positions.map(() => 0),
    indices: new Uint32Array(indices),
  };
}

it('caps a second layer when the return of the first is divided', () => {
  const lower = spindle([X, HALF, O, [0, -4]], 1, -1);
  const mesh = [lower, spindle([O, X, Y], 2), spindle([O, X, Y], 1)];
  assertClosedPlane(applyClipAndCapCut(mesh, level).surfaces, 0);
});

it('caps the layer that is left when another runs back along it', () => {
  // As single edges, one layer and the reversed one cancel out.
  const layers = [spindle([O, X, Y], 1), spindle([O, X, Y], 2)];
  const mesh = [...layers, spindle([O, Y, X], 3)];
  assertClosedPlane(applyClipAndCapCut(mesh, level).surfaces, 0);
});

/** A closed shell that stands on the plane, or hangs under it. */
const side = (z: number) => ({
  ...base,
  material: M.Eye,
  positions: new Float32Array([4, 0, 0, 14, 0, 0, 4, 10, 0, 6, 2, z]),
  normals: new Float32Array(12),
  indices: new Uint32Array(
    z > 0
      ? [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3]
      : [0, 1, 2, 1, 0, 3, 2, 1, 3, 0, 2, 3],
  ),
});

it('caps a face in the plane whose own walls are cut away', () => {
  const alone = applyClipAndCapCut([side(4)], level);
  assertClosedPlane(alone.surfaces, 0);
  const lower = spindle([X, HALF, O, [0, -4]], 1, -1);
  assertClosedPlane(applyClipAndCapCut([side(4), lower], level).surfaces, 0);
});

it('counts the faces in the plane that a box spares', () => {
  // The box holds no corner of the faces in the plane, so all three stay.
  const bounds = { lo: [5, 1, -8], hi: [8, 4, 5] } as const;
  const mesh = [side(4), side(-4), side(-7)];
  const result = applyClipAndCapCut(mesh, { ...level, bounds });
  assertClosedPlane(result.surfaces, 0);
  expect(result.capTriangles).toBe(1);
});

it('does not trade a new opening for an old one that it closes', () => {
  // Two closed shells overlap in the plane. A third, away from them, is open
  // there already. Capping that one must not outweigh a cap in a wrong place.
  const shell = (positions: number[], indices: number[]) => ({
    ...base,
    positions: new Float32Array(positions),
    normals: new Float32Array(positions.length),
    indices: new Uint32Array(indices),
  });
  const mesh = [
    shell(
      [2, 0, 0, 6, 0, 0, 4, 2, 0, 4, 1, 3, 4, 1, -3],
      [0, 1, 3, 1, 0, 4, 1, 2, 3, 2, 1, 4, 2, 0, 3, 0, 2, 4],
    ),
    shell(
      [0, 0, 0, 4, 0, 0, 4, 4, 0, 0, 4, 0, 2, 2, 3, 2, 2, 5],
      [
        1, 0, 4, 2, 1, 4, 3, 2, 4, 0, 3, 4, 0, 1, 2, 0, 2, 3, 0, 1, 5, 1, 2, 5,
        2, 3, 5, 3, 0, 5,
      ],
    ),
    shell(
      [10, 0, 0, 14, 0, 0, 10, 4, 0, 11, 1, 2, 11, 1, -2, 11, 1, -4],
      [
        0, 1, 3, 1, 2, 3, 2, 0, 3, 1, 0, 4, 2, 1, 4, 0, 2, 4, 1, 0, 5, 2, 1, 5,
        0, 2, 5,
      ],
    ),
  ];
  const bounds = { lo: [1, 0.75, -6], hi: [12, 2.5, 6] } as const;
  const { surfaces } = applyClipAndCapCut(mesh, { ...level, bounds });
  // No face may cross from one shell's outline to the other's.
  const cap = surfaces.filter((s) => s.material === M.Frame);
  expect(edgesOf(cap)).not.toContain('4,4,0>6,0,0');
  expect(edgesOf(cap)).not.toContain('6,0,0>4,4,0');
});

it('leaves closed shells that meet in the plane out of a repaired outline', () => {
  const lower = spindle([X, HALF, O, [0, -4]], 1, -1);
  const mesh = [lower, spindle([O, X, Y], 2), spindle([O, X, Y], 1)];
  const cut = applyClipAndCapCut([side(4), side(-4), ...mesh], level);
  assertClosedPlane(cut.surfaces, 0);
});

it('leaves a plain cut alone when the repair cannot close more of it', () => {
  const upper = { ...walls, group: G.Upper };
  const [, sides, back] = shiftedBack(2 ** -22);
  const result = applyClipAndCapCut([upper, sides, upper, back], plainCut);
  expect(result.capTriangles).toBe(0);
  expect(result.surfaces.map((s) => s.group)).toEqual([
    G.Upper,
    G.Lower,
    G.Upper,
    G.Lower,
  ]);
});

it('leaves a plain cut alone when most of its outline runs both ways', () => {
  // One open panel, and one that lies back to back with its own reverse: only
  // two edges are left to walk, which no cap can close.
  const upper = { ...walls, group: G.Upper };
  const front = panel(M.Armor, [0, 1, 5, 0, 5, 4]);
  const side = panel(M.Trim, [1, 2, 6, 1, 6, 5]);
  const back = panel(M.Trim, [2, 1, 6, 6, 1, 5]);
  const mesh = [front, upper, side, back];
  const result = applyClipAndCapCut(mesh, plainCut);
  expect(result.capTriangles).toBe(0);
  expect(result.surfaces.map((s) => s.group)).toEqual(mesh.map((s) => s.group));
});

it('repairs a plain cut without touching the other half of the body', () => {
  const upper = { ...walls, group: G.Upper };
  const eye = { ...top, group: G.Upper, material: M.Eye };
  const result = applyClipAndCapCut(
    [upper, ...shiftedBack(2 ** -24), eye],
    plainCut,
  );
  expect(result.capTriangles).toBeGreaterThan(0);
  expect(result.surfaces.filter((s) => s.group === G.Upper)).toEqual([
    upper,
    eye,
  ]);
  expect(result.surfaces.filter((s) => s === upper || s === eye)).toHaveLength(
    2,
  );
});

it('faces the cap of a repaired plain cut outward and keeps it closed when cut again', () => {
  const first = applyClipAndCapCut(shiftedBack(2 ** -24), plainCut);
  const cap = first.surfaces.filter((s) => s.material === M.Frame);
  const normals = cap.flatMap((s) => {
    const up = Array.from(s.normals).filter((_, i) => i % 3 === 2);
    const height = Array.from(s.positions).filter((_, i) => i % 3 === 2);
    return up.filter((_, i) => Math.abs(height[i] - 0.4) < 1e-6);
  });
  expect(normals.length).toBeGreaterThan(0);
  for (const z of normals) expect(z).toBeCloseTo(-1, 5);
  const second = applyClipAndCapCut(first.surfaces, {
    ...plainCut,
    plane: { point: [0.25, 0, 0], normal: [1, 0, 0] },
  });
  expect(second.capTriangles).toBeGreaterThan(0);
  assertClosedPlane(second.surfaces);
});

function capArea(mesh: readonly IMiniatureSurface[]) {
  const cap = mesh.find((s) => s.material === M.Frame);
  expect(cap).toBeDefined();
  if (!cap) throw new Error('Missing cap');
  const { positions: p, indices: idx } = cap;
  let area = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = 3 * idx[i],
      b = 3 * idx[i + 1],
      c = 3 * idx[i + 2];
    area +=
      Math.abs(
        (p[b] - p[a]) * (p[c + 1] - p[a + 1]) -
          (p[b + 1] - p[a + 1]) * (p[c] - p[a]),
      ) / 2;
  }
  return area;
}

// An artist panel doubles back on itself. Its two runs have different
// edge lengths, so no whole edge coincides with its opposite.
function foldedPanel(gap: number, shear: number): IMiniatureSurface {
  const ring = [
    [-1, -1],
    [0.5, -1],
    [1, 0.5],
    [1, 0.1875],
    [1, -0.25],
    [1 + gap, -0.125],
    [1 + gap, 0.125],
    [1 + gap, 0.375],
    [1 + gap, 0.75],
    [1 + gap, 1],
    [-1, 1],
  ];
  const positions = new Float32Array(
    ring.flatMap(([x, y]) => [x + shear * y, y, -1, x + shear * y, y, 1]),
  );
  const indices = new Uint32Array(
    ring.flatMap((_, i) => {
      const a = 2 * i,
        b = 2 * ((i + 1) % ring.length);
      return [a, b, b + 1, a, b + 1, a + 1];
    }),
  );
  return {
    ...walls,
    positions,
    indices,
    normals: positions.map((v) => v / Math.sqrt(3)),
  };
}

it.each([0, 1])(
  'subdivides exact reversed contours at their shared vertices (shear %s)',
  (shear) => {
    const result = applyClipAndCapCut([foldedPanel(0, shear)], {
      ...fullCut,
      plane: { ...cut.plane, point: [0, 0, 0] },
    });
    assertClosedPlane(result.surfaces, 0);
    expect(capArea(result.surfaces)).toBeCloseTo(3.625, 6);
  },
);

// Without a box only an open outline is repaired. The shell beside the panel
// needs that, and the panel must then get the same shared vertices.
it.each([0, 1])(
  'subdivides reversed contours in a repaired cut without a box (shear %s)',
  (shear) => {
    const beside = shiftedBack(2 ** -24).map((s) => ({
      ...s,
      positions: s.positions.map((v, i) => (i % 3 === 0 ? v - 4 : v)),
    }));
    const result = applyClipAndCapCut([foldedPanel(0, shear), ...beside], {
      ...plainCut,
      plane: { ...cut.plane, point: [0, 0, 0] },
    });
    assertClosedPlane(result.surfaces, 0);
    expect(capArea(result.surfaces)).toBeCloseTo(3.625 + 4, 5);
  },
);

it('keeps every face that lies in the plane when it repairs a plain cut', () => {
  // A closed shell on the kept side, inside out like some artist parts. Its lid
  // lies in the plane and is divided differently from its walls.
  const lid = {
    ...base,
    material: M.Eye,
    positions: new Float32Array([
      4, 0, 0.4, 14, 0, 0.4, 4, 10, 0.4, 9, 0, 0.4, 9, 5, 0.4, 4, 5, 0.4, 6, 2,
      4.8,
    ]),
    normals: new Float32Array(21),
    indices: new Uint32Array([
      4, 5, 3, 2, 5, 4, 1, 4, 3, 3, 5, 0, 6, 0, 2, 6, 2, 1, 6, 1, 0,
    ]),
  };
  const result = applyClipAndCapCut([...shiftedBack(2 ** -24), lid], plainCut);
  expect(result.capTriangles).toBeGreaterThan(0);
  const left = result.surfaces.filter((s) => s.material === M.Eye);
  expect(left.reduce((n, s) => n + s.indices.length / 3, 0)).toBe(7);
});

it('keeps the area and separate edges of a narrow turn that does not retrace', () => {
  const gap = 1 / 256;
  const result = applyClipAndCapCut([foldedPanel(gap, 0)], {
    ...fullCut,
    plane: { ...cut.plane, point: [0, 0, 0] },
  });
  assertClosedPlane(result.surfaces, 0);
  expect(capArea(result.surfaces)).toBeCloseTo(3.625 + gap * 1.1875, 6);
});

it('keeps a shared through-hole open on each overlapping layer', () => {
  const ring = (scale: number, inward = false) => ({
    ...walls,
    positions: walls.positions.map((v, i) => (i % 3 === 2 ? v : v * scale)),
    indices: inward ? walls.indices.slice().reverse() : walls.indices,
  });
  const result = applyClipAndCapCut(
    [ring(1), ring(0.8), ring(0.25, true), ring(0.25, true)],
    fullCut,
  );
  assertClosedPlane(result.surfaces);
  expect(capArea(result.surfaces)).toBeCloseTo(4 + 2.56 - 2 * 0.25, 5);
});

it('caps both closed contours when two shells meet at a single cut point', () => {
  const second = cube.map((s) => ({
    ...s,
    positions: s.positions.map((v, i) => (i % 3 === 2 ? v : v + 2)),
  }));
  const result = applyClipAndCapCut([...cube, ...second], fullCut);
  expect(result.capTriangles).toBe(12);
});

// Every point of these outlines matches its neighbor exactly. The walk along the
// wall meets the small loop first, and must not lose the wall it came from.
it.each([
  ['internal', 'a box', 0, 0.5, 3.5, fullCut],
  ['external', 'a box', 2, -0.5, 4, fullCut],
  ['internal', 'no box', 0, 0.5, 3.5, plainCut],
  ['external', 'no box', 2, -0.5, 4, plainCut],
] as const)(
  'uses only the enclosed area when a clockwise %s loop touches a wall, with %s',
  (_where, _box, x, y, expectedArea, whole) => {
    // A clockwise triangle touching the right wall at (1, 0). Rotating
    // around the junction moves it outside without reversing its winding.
    const inset = panel(
      M.Trim,
      [0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 4, 2, 4, 0],
    );
    inset.positions.set([
      1,
      0,
      -1,
      x,
      y,
      -1,
      x,
      -y,
      -1,
      0,
      0,
      0,
      1,
      0,
      1,
      x,
      y,
      1,
      x,
      -y,
      1,
    ]);
    const result = applyClipAndCapCut([walls, inset], {
      ...whole,
      plane: { point: [0, 0, 0], normal: [0, 0, -1] },
    });
    expect(capArea(result.surfaces)).toBeCloseTo(expectedArea, 5);
  },
);

it('repairs a plain cut only when asked to', () => {
  const broken = shiftedBack(2 ** -24);
  const plain = clipAndCap(broken, plainCut);
  expect(plain.capTriangles).toBe(0);
  expect(plain.plain).toBeUndefined();
  expect(clipAndCap(broken, plainCut, true).plain).toEqual(plain.surfaces);
  // An outline that closes by itself is the same either way.
  expect(clipAndCap(cube, plainCut, true)).toEqual(clipAndCap(cube, plainCut));
  expect(clipAndCap(broken, fullCut, true)).toEqual(
    clipAndCap(broken, fullCut),
  );
});
