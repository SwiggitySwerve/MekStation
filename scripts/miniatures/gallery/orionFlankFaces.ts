/**
 * The Orion's centre torso has no wall of its own along either flank: the
 * artist left a window there and only the side torso covers it, so losing a
 * side torso showed the background through the body. Cover each window with
 * one flat armour face. The artist did not sculpt it. Its outline comes from
 * the frame shells around the window, and it is a thin closed slab so that it
 * adds no open edge. It is added after the weapon seats are fitted.
 *
 * The face does not shut every view: it sits 0.3 inside the frame, so a strip
 * up to 3 pixels wide stays open beside it near the front view. A gap up to 7
 * pixels wide also stays open in steep views from behind, at headings of about
 * 340 to 350 and 10 to 20. That one is the collar's outer corner, which has no
 * back wall, so from straight behind its tip looks detached. A damage cut
 * cannot close either: the rear block and the collar are open shells, and a cut
 * through an open shell gets no cap. On the board, under one pixel of the right
 * face's lower front corner shows through the collar.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { omittedSectionsForLocations } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { segmentBodySurfaces } from '../meshMemory';
import { stripMesh, type IStripMesh } from './stripMesh';

type Vec = [number, number, number];
type Yz = readonly [number, number];
type Shell = IStripMesh['shells'][number];

/** How far the face reaches under its frame shells. */
const LAP = 0.9;
/** How far inboard of the narrowest frame flank the face sits. */
const INSET = 0.3;
const THICKNESS = 0.02;
/** How near a wall at the face's depth must stand to count as covering the
 * window. The open mesh has none closer than this. */
const WALL_GAP = 0.1;
/** The window the face was reviewed on: half width of the hull (5.56 to 5.64
 * over both levels and sides), and the frame corners (y, z). Used only to
 * refuse a mesh that has changed; the face itself is built from the mesh's own
 * corners. */
const REVIEWED_WALL = 5.6;
const REVIEWED: readonly (readonly [string, readonly Yz[]])[] = [
  ['rear block top', [[-2.73, 41.84]]],
  ['rear block bottom', [[-3.01, 38.63]]],
  ['chest corner', [[1.29, 41.39]]],
  ['collar top', [[2.13, 40.65]]],
  // The second is the board's right side, the first the other three windows.
  [
    'collar bottom',
    [
      [4.8, 34.92],
      [5.82, 34.41],
    ],
  ],
];
const TOLERANCE = 0.1;

function corners(mesh: IStripMesh, shell: Shell, side: number, from: number) {
  const out: Vec[] = [];
  for (const t of shell.triangles)
    for (let j = 0; j < 3; j++) {
      const i = 3 * mesh.indices[3 * t + j];
      if (side * mesh.positions[i] > from)
        out.push([
          mesh.positions[i],
          mesh.positions[i + 1],
          mesh.positions[i + 2],
        ]);
    }
  return out;
}

function best(points: readonly Vec[], score: (p: Vec) => number): Vec {
  return [...points].sort((a, b) => score(b) - score(a))[0];
}

/** Convex outline in (y, z), counter-clockwise. */
function convex(points: readonly Yz[]): Yz[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Yz, a: Yz, b: Yz) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: readonly Yz[]) => {
    const out: Yz[] = [];
    for (const q of list) {
      while (
        out.length > 1 &&
        cross(out[out.length - 2], out[out.length - 1], q) <= 1e-9
      )
        out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** Move every edge of a counter-clockwise convex outline outward. */
function widen(outline: readonly Yz[], by: number): Yz[] {
  const lines = outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
    return { n, c: n[0] * a[0] + n[1] * a[1] + by };
  });
  return lines.map((line, i): Yz => {
    const prior = lines[(i + lines.length - 1) % lines.length];
    const det = prior.n[0] * line.n[1] - prior.n[1] * line.n[0];
    return [
      (prior.c * line.n[1] - prior.n[1] * line.c) / det,
      (prior.n[0] * line.c - prior.c * line.n[0]) / det,
    ];
  });
}

/** One window: where its face sits and the outline it needs. `side` is -1 for
 * the model's left and 1 for its right. */
function flankWindow(mesh: IStripMesh, side: number) {
  const midline = mesh.shells.filter((s) => s.lo[0] < 0 && s.hi[0] > 0);
  const [hull] = [...midline].sort(
    (a, b) => b.triangles.length - a.triangles.length,
  );
  const reach = (s: Shell) => (side < 0 ? -s.lo[0] : s.hi[0]);
  const wall = reach(hull);
  const flank = midline.filter((s) => s !== hull && reach(s) > wall - 0.4);
  const one = (name: string, found: readonly Shell[]) => {
    if (found.length !== 1)
      throw new Error(
        `Orion flank window: expected one ${name}, found ${found.length}`,
      );
    return found[0];
  };
  const rear = one(
    'rear block',
    flank.filter((s) => s.hi[1] < 0),
  );
  const collar = one(
    'collar',
    flank.filter((s) => s.lo[1] > 0 && reach(s) > wall + 0.5),
  );
  const chest = one(
    'chest',
    flank.filter((s) => s.lo[1] > 0 && reach(s) <= wall + 0.5),
  );
  // The rear block's front face: its forward-most flank points.
  const front = corners(mesh, rear, side, reach(rear) - 0.4).filter(
    (p) => p[1] > rear.hi[1] - 0.35,
  );
  const lip = corners(mesh, collar, side, wall - 0.4);
  const found: Vec[] = [
    best(front, (p) => p[2]),
    best(front, (p) => -p[2]),
    best(corners(mesh, chest, side, reach(chest) - 0.4), (p) => -p[1]),
    best(lip, (p) => p[2]),
    best(lip, (p) => -p[2]),
  ];
  if (Math.abs(wall - REVIEWED_WALL) > TOLERANCE)
    throw new Error(
      `Orion flank window changed shape: hull half width ${wall.toFixed(2)}`,
    );
  REVIEWED.forEach(([name, allowed], i) => {
    const p = found[i];
    const near = ([y, z]: Yz) =>
      Math.abs(p[1] - y) <= TOLERANCE && Math.abs(p[2] - z) <= TOLERANCE;
    if (!allowed.some(near))
      throw new Error(
        `Orion flank window changed shape: ${name} at ` +
          `(${p[1].toFixed(2)}, ${p[2].toFixed(2)}), reviewed ` +
          allowed.map(([y, z]) => `(${y}, ${z})`).join(' or '),
      );
  });
  // The window's floor is the rear block's underside: below it the face would
  // show from low angles. The floor corner sits under the chest's rear corner,
  // ahead of the rear block, where nothing below would otherwise hide it.
  const floor = rear.lo[2];
  const hullYz = convex([
    ...found.map((p): Yz => [p[1], p[2]]),
    [found[2][1], floor],
  ]);
  const above: Yz[] = [];
  hullYz.forEach((a, i) => {
    const b = hullYz[(i + 1) % hullYz.length];
    if (a[1] >= floor) above.push(a);
    if (a[1] < floor !== b[1] < floor) {
      const t = (floor - a[1]) / (b[1] - a[1]);
      above.push([a[0] + t * (b[0] - a[0]), floor]);
    }
  });
  const distinct = above.filter((a, i) => {
    const b = above[(i + 1) % above.length];
    return Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-4;
  });
  return {
    x: side * (Math.min(reach(rear), reach(chest), wall) - INSET),
    outline: widen(distinct, LAP),
  };
}

/** Whether a wall already stands at the face's depth across the middle of the
 * outline, as it does once the window has been closed. */
function covered(mesh: IStripMesh, x: number, outline: readonly Yz[]) {
  const y = outline.reduce((sum, p) => sum + p[0], 0) / outline.length;
  const z = outline.reduce((sum, p) => sum + p[1], 0) / outline.length;
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k): Vec => {
      const i = 3 * mesh.indices[t + k];
      return [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]];
    });
    if ([a, b, c].some((p) => Math.abs(p[0] - x) >= WALL_GAP)) continue;
    const side = (p: Vec, q: Vec) =>
      (q[1] - p[1]) * (z - p[2]) - (q[2] - p[2]) * (y - p[1]);
    const sides = [side(a, b), side(b, c), side(c, a)];
    // A triangle seen edge-on covers nothing.
    const area = sides[0] + sides[1] + sides[2];
    if (area && sides.every((v) => v * area >= 0)) return true;
  }
  return false;
}

/** Outer face, inner face and rim, all wound outward. */
function slab(x: number, side: number, outline: readonly Yz[]) {
  const positions: number[] = [],
    normals: number[] = [],
    indices: number[] = [];
  const add = (face: readonly Vec[], normal: Vec) => {
    const base = positions.length / 3;
    for (const p of face) {
      positions.push(...p);
      normals.push(...normal);
    }
    const [a, b, c] = face;
    const u = [0, 1, 2].map((d) => b[d] - a[d]),
      w = [0, 1, 2].map((d) => c[d] - a[d]);
    const n = [
      u[1] * w[2] - u[2] * w[1],
      u[2] * w[0] - u[0] * w[2],
      u[0] * w[1] - u[1] * w[0],
    ];
    const flip = n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2] < 0;
    for (let i = 2; i < face.length; i++)
      indices.push(base, base + (flip ? i : i - 1), base + (flip ? i - 1 : i));
  };
  const at = (depth: number) =>
    outline.map(([y, z]): Vec => [x - side * depth, y, z]);
  const outer = at(0),
    inner = at(THICKNESS);
  add(outer, [side, 0, 0]);
  add(inner, [-side, 0, 0]);
  const centre = outline.reduce(
    (m, [y, z]) => [m[0] + y / outline.length, m[1] + z / outline.length],
    [0, 0],
  );
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    const dy = outline[j][0] - outline[i][0],
      dz = outline[j][1] - outline[i][1];
    const length = Math.hypot(dy, dz);
    let normal: Vec = [0, dz / length, -dy / length];
    const outward =
      normal[1] * ((outline[i][0] + outline[j][0]) / 2 - centre[0]) +
      normal[2] * ((outline[i][1] + outline[j][1]) / 2 - centre[1]);
    if (outward < 0) normal = [0, -normal[1], -normal[2]];
    add([outer[i], outer[j], inner[j], inner[i]], normal);
  }
  return {
    group: G.Upper,
    material: M.Armor,
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
  };
}

/** The body with a face over each window, the two faces last. Any other model
 * gets its own body back. Throws rather than leave an Orion window without its
 * face, or give one a second. */
export function closeOrionFlanks(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly IMiniatureSurface[] {
  if (modelId !== 'orion-on1-k') return surfaces;
  const mesh = stripMesh(surfaces, G.Upper);
  const faces = [-1, 1].map((side) => {
    const { x, outline } = flankWindow(mesh, side);
    if (covered(mesh, x, outline))
      throw new Error('Orion flank window is already closed');
    return slab(x, side, outline);
  });
  // A face outboard of a torso cut would leave with the side torso it replaces.
  const omitted = omittedSectionsForLocations(
    [L.LEFT_TORSO, L.RIGHT_TORSO],
    C.BIPED,
  );
  const count = (list: readonly IMiniatureSurface[]) =>
    list.reduce((n, s) => n + s.indices.length, 0);
  const kept = segmentBodySurfaces(faces, omitted, cuts).surfaces;
  if (count(kept) !== count(faces))
    throw new Error('Orion flank face would leave with a side torso');
  return [...surfaces, ...faces];
}
