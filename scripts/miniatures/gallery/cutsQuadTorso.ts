/**
 * Keep the raised legs of a wide, rigid quadruped outside its side torso.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import type { IStripMesh } from './stripMesh';

/** Intersect the print with the vertical plane between front and rear.
 * Use the actual edge crossings. A decimated plate may have no vertices
 * near the middle even when it runs the entire length of the body. */
export function quadHullWidth(
  { positions: p, indices }: Pick<IStripMesh, 'positions' | 'indices'>,
  hip: number,
): { left: number; right: number } | undefined {
  let left = 0,
    right = 0;
  for (let t = 0; t < indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = indices[t + k] * 3,
        b = indices[t + ((k + 1) % 3)] * 3;
      const y = p[a + 1],
        end = p[b + 1];
      if (y * end > 0) continue;
      const u = y === end ? 0 : y / (y - end);
      if (p[a + 2] + u * (p[b + 2] - p[a + 2]) < hip) continue;
      const x = p[a] + u * (p[b] - p[a]);
      left = Math.max(left, -x);
      right = Math.max(right, x);
    }
  }
  if (left && right) return { left, right };
}

/** Separate shoulder plates and gun pods can also span all four corners.
 * Require each raised arch to descend below the hip on its own side.
 * For a fused print, measure the gap between the arches on the same mesh. */
function raisedLegs(
  mesh: IStripMesh,
  hip: number,
  left: number,
  right: number,
  floor: number,
) {
  const { positions: p, indices } = mesh;
  const fused = mesh.shells.length === 1;
  const corners = new Set<number>();
  const arches = new Set<number>();
  const leg = hip - floor;
  for (const { lo, hi, triangles } of mesh.shells) {
    if (
      lo[2] >= hip ||
      hi[2] <= hip - leg / 16 ||
      (!fused && lo[0] * hi[0] <= 0)
    )
      continue;
    const separate = !fused && lo[1] * hi[1] > 0 && lo[2] < hip - leg / 2;
    for (const t of triangles)
      for (let j = 3 * t; j < 3 * t + 3; j++) {
        const i = 3 * indices[j],
          x = p[i],
          y = p[i + 1];
        // Only count a knee standing well clear of the hull. Paint and
        // beveled armor can overhang a little even on an ordinary quad.
        if (Math.abs(x) <= 1.4 * (x > 0 ? right : left) || !y) continue;
        const corner = Math.sign(x) + 2 * Math.sign(y);
        if (p[i + 2] > hip) corners.add(corner);
        if (corners.size === 4) return true;
        if (separate && p[i + 2] > hip - leg / 16) arches.add(corner);
      }
  }
  // A crouched front or rear pair can stop just below the bearing. Require
  // four separate arches reaching below mid-leg and a whole pair above it.
  return (
    arches.size === 4 &&
    [-1, 1].some((end) => corners.has(end * 2 - 1) && corners.has(end * 2 + 1))
  );
}

/** Preserve the ordinary cuts on narrow stances. For a splayed pose
 * the hull at the bearing occupies about half of the total width. Fit
 * the center and side armor to that hull, keeping the visor clear. */
export function boundQuadTorso(
  mesh: IStripMesh,
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  const left = cuts.find((c) => c.section === S.LEFT_TORSO)?.bounds;
  const right = cuts.find((c) => c.section === S.RIGHT_TORSO)?.bounds;
  const head = cuts.find((c) => c.section === S.HEAD)?.bounds;
  if (!left || !right || !head) return cuts;
  const hip = left.lo[2];
  const width = quadHullWidth(mesh, hip);
  if (
    !width ||
    width.left > -left.lo[0] * 0.55 ||
    width.right > right.hi[0] * 0.55 ||
    !raisedLegs(
      mesh,
      hip,
      width.left,
      width.right,
      Math.min(...mesh.shells.map((s) => s.lo[2])),
    )
  )
    return cuts;
  const pad = (left.hi[2] - hip) * 0.025;
  const { positions: p } = mesh;
  return cuts.map((c) => {
    const sign =
      c.section === S.LEFT_TORSO ? -1 : c.section === S.RIGHT_TORSO ? 1 : 0;
    if (!sign || !c.bounds) return c;
    const { lo, hi } = c.bounds;
    const span = sign < 0 ? width.left : width.right;
    const edge = span + pad;
    const visor = sign < 0 ? -head.lo[0] : head.hi[0];
    const wall = Math.max(visor + pad, span / 2);
    if (wall >= span - pad) return c;
    let rear = lo[1],
      front = hi[1],
      bottom = hip;
    // Fused arches climb away from the hull on either side of the
    // center plate. Preserve the outer third of the gap at both hips.
    if (mesh.shells.length === 1) {
      for (let i = 0; i < p.length; i += 3) {
        if (sign * p[i] <= edge || p[i + 2] < hip) continue;
        const y = p[i + 1];
        if (y < 0) rear = Math.max(rear, y);
        else front = Math.min(front, y);
      }
      rear *= 2 / 3;
      front *= 2 / 3;
    } else {
      // Keep the underside of the separate forward gun housings with
      // the flank. An exact hip-height slice can leave a thin floating lip.
      bottom -= 0.03 * (hi[2] - hip);
    }
    return {
      ...c,
      plane: { ...c.plane, point: [sign * wall, 0, 0] as const },
      bounds: {
        lo: [sign < 0 ? -edge : lo[0], rear, bottom] as const,
        hi: [sign > 0 ? edge : hi[0], front, hi[2]] as const,
      },
    };
  });
}
