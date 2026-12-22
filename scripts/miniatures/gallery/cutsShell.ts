/**
 * Choose whole-limb removal only where the artist supplied a separate piece.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  inBounds,
  pointKey,
  signedDist,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  type ISectionCut,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { planeFrame } from '@/components/gameplay/miniatureHierarchy/planarClip';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import { openSeamOnly } from './cutsSeams';
import { type IStripMesh, stripMesh } from './stripMesh';

/** Every vertex of a connected shell leaves together. Check a witness
 * from each one so equal-sized pieces cannot silently trade places. */
export function selectedShells(
  surfaces: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  cut: ISectionCut,
): IStripMesh['shells'] {
  const result = segmentBodySurfaces(surfaces, [cut.section], [cut]);
  const retained = new Set<string>();
  for (const { group, positions: p, indices } of result.surfaces) {
    if (group !== mesh.group) continue;
    for (const v of indices)
      retained.add(pointKey(p[3 * v], p[3 * v + 1], p[3 * v + 2]));
  }
  const { positions: p, indices } = mesh;
  return mesh.shells.filter((s) => {
    const v = indices[3 * s.triangles[0]];
    return !retained.has(pointKey(p[3 * v], p[3 * v + 1], p[3 * v + 2]));
  });
}

export function selectsExactly(
  surfaces: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  cut: ISectionCut,
  expected: IStripMesh['shells'],
): boolean {
  const selected = new Set(selectedShells(surfaces, mesh, cut));
  return mesh.shells.every((s) => selected.has(s) === expected.includes(s));
}

/** A detached helmet can overlap the collar and extend just beyond the
 * visor box. Keep the same selector, and require that it takes exactly
 * the one compact helmet carrying all the glass, including its open rim. */
export function wholeHelmet(
  surfaces: readonly IMiniatureSurface[],
  head: ISectionCut,
  unit: number,
  check: (cut: ISectionCut) => readonly string[],
): ISectionCut {
  const { bounds, group, plane, section } = head;
  if (
    !head.clipBounds ||
    !bounds ||
    plane.normal[2] !== 1 ||
    !openSeamOnly(head, check)
  )
    return head;
  const mesh = stripMesh(surfaces, group);
  const eyes = mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (eyes.length !== 1) return head;
  const [helmet] = eyes;
  if (
    helmet.lo[2] < bounds.lo[2] ||
    helmet.lo[0] < bounds.lo[0] - unit ||
    helmet.hi[0] > bounds.hi[0] + unit ||
    !helmet.triangles.some((t) => mesh.materialByTriangle[t] === M.Helmet)
  )
    return head;
  const candidate = {
    section,
    group,
    plane,
    bounds,
    mode: SectionCutMode.REMOVE_SHELLS,
  };
  const result = segmentBodySurfaces(surfaces, [section], [candidate]);
  return result.removedTriangles === helmet.triangles.length &&
    !check(candidate).length
    ? candidate
    : head;
}

/** A separate sole can wrap around a shin. Cutting at the ankle would
 * slice the shin itself. Require a complete shoe in this foot's lane,
 * with just one part entering it from above the knee, clear of the floor. */
export function wholeFoot(
  surfaces: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  foot: ISectionCut,
  knee: ISectionCut,
  sole: number,
): ISectionCut {
  const ankle = foot.plane.point[2];
  const { lo, hi } = foot.bounds!;
  const low = mesh.shells.filter(
    (s) =>
      s.lo[2] < ankle &&
      s.hi[0] >= lo[0] &&
      s.lo[0] <= hi[0] &&
      s.hi[1] >= lo[1] &&
      s.lo[1] <= hi[1],
  );
  if (
    low.some(
      (s) =>
        s.lo[0] < lo[0] ||
        s.hi[0] > hi[0] ||
        s.lo[1] < lo[1] ||
        s.hi[1] > hi[1],
    )
  )
    return foot;
  const through = low.filter((s) => s.hi[2] >= ankle);
  if (through.length !== 1) return foot;
  const [shin] = through;
  if (
    shin.hi[2] <= knee.plane.point[2] ||
    shin.lo[2] <= sole + (ankle - sole) * 0.1
  )
    return foot;
  const shoe = low.filter((s) => s !== shin);
  if (
    !shoe.some(
      (s) =>
        s.lo[2] === sole &&
        s.hi[2] > shin.lo[2] &&
        s.lo[0] <= shin.hi[0] &&
        s.hi[0] >= shin.lo[0] &&
        s.lo[1] <= shin.hi[1] &&
        s.hi[1] >= shin.lo[1],
    )
  )
    return foot;

  // All the shoe centroids must be inside the box and below the ankle.
  // An exact count rules out the runtime selector also taking the shin.
  const candidate = { ...foot, mode: SectionCutMode.REMOVE_SHELLS };
  const result = segmentBodySurfaces(surfaces, [foot.section], [candidate]);
  const faces = shoe.reduce((sum, s) => sum + s.triangles.length, 0);
  return result.removedTriangles === faces ? candidate : foot;
}

interface IQuadGuard {
  readonly shin: ISectionCut;
  readonly hip: number;
  readonly wall: number;
}

/** Rigid quad prints share a motion group with low belly plates. A foot
 * lane can run under those plates. Bring the selector up to the hip joint,
 * but keep shell centers outside the inner two thirds of the torso. */
function quadSelector(
  cut: ISectionCut,
  { hip, wall }: IQuadGuard,
): ISectionCut {
  const { lo, hi } = cut.bounds!;
  const edge = (2 * wall) / 3;
  const z = lo[2] + (hip - lo[2]) * 0.85;
  return {
    ...cut,
    bounds:
      wall < 0
        ? { lo, hi: [Math.min(edge, hi[0]), hi[1], hi[2]] }
        : { hi, lo: [Math.max(edge, lo[0]), lo[1], lo[2]] },
    plane: { point: [0, 0, z], normal: cut.plane.normal },
  };
}

/** Compare actual runtime shell selection against the fitted limb volume.
 * The ends of a real limb can tuck under a shoulder or enter a hip, so a
 * little overlap is expected. A nearly intact limb or a missing torso
 * cannot be corrected by dropping a shell. Keep the planar cut instead. */
export function wholeLimb(
  surfaces: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  cut: ISectionCut,
  guard?: IQuadGuard,
): ISectionCut {
  if (
    mesh.shells.some((s) => s.triangles.length * 3 >= mesh.indices.length * 0.9)
  )
    return cut;
  const selector = guard ? quadSelector(cut, guard) : cut;
  const candidate = { ...selector, mode: SectionCutMode.REMOVE_SHELLS };
  const result = segmentBodySurfaces(surfaces, [cut.section], [candidate]);
  if (!result.removedTriangles) return cut;
  const f = planeFrame(selector.plane.point, selector.plane.normal);
  const count = (body: readonly IMiniatureSurface[]) => {
    let limb = 0,
      eye = 0,
      other = 0,
      shin = 0,
      protectedVertices = 0;
    for (const { indices, positions, material, group } of body) {
      if (group !== cut.group) continue;
      if (material === M.Eye) eye += indices.length;
      for (const v of indices) {
        const x = positions[3 * v],
          y = positions[3 * v + 1],
          z = positions[3 * v + 2];
        if (guard) {
          // Below the knee, every vertex in the original lane must leave
          // and every vertex outside it must survive. Protect the central
          // half of the torso even above the knee.
          if (z < guard.shin.plane.point[2]) {
            if (inBounds(x, y, z, guard.shin.bounds!)) shin++;
            else protectedVertices++;
          } else if (Math.sign(guard.wall) * x < Math.abs(guard.wall) / 2)
            protectedVertices++;
        }
        if (
          signedDist(x, y, z, f) > 0 &&
          (!selector.bounds || inBounds(x, y, z, selector.bounds))
        )
          limb++;
        else other++;
      }
    }
    return { limb, eye, other, shin, protectedVertices };
  };
  const before = count(surfaces);
  const after = count(result.surfaces);
  if (
    !before.limb ||
    !after.other ||
    after.eye !== before.eye ||
    (guard &&
      (!before.shin ||
        after.shin ||
        before.protectedVertices !== after.protectedVertices)) ||
    after.limb > 0.1 * before.limb ||
    before.other - after.other > 0.28 * before.limb
  )
    return cut;
  return candidate;
}
