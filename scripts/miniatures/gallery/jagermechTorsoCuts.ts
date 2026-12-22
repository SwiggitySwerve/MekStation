/**
 * The JagerMech side torso planes had no height limit, so they also shaved
 * the outer tips off the overhead antenna, which belongs to the center. The
 * studio left plane passed just outside the inner corner of the rear shoulder
 * fin and left a chip of it in the air. Stop each cut in the empty band under
 * the antenna, and move a plane inward only as far as needed to take a chip.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { stripMesh, type IStripMesh } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

// Measured on both levels of jagermech-rangefinder, in model units. Outboard
// of either plane the torso and arm end at Z 47.5 and the antenna tips start
// at Z 49.7. The fin chip has 0.26 square units of surface; the smallest
// separate piece of the artist print has 16.7. CLEARANCE is a chosen margin,
// small enough not to show.
const EMPTY_BAND = 1;
const CHIP_AREA = 1;
const CLEARANCE = 1 / 32;

function area(mesh: IStripMesh, triangles: readonly number[]) {
  const face = new Triangle();
  const read = (corner: Vector3, at: number) =>
    corner.fromArray(mesh.positions, 3 * mesh.indices[at]);
  let total = 0;
  for (const t of triangles) {
    read(face.a, 3 * t);
    read(face.b, 3 * t + 1);
    read(face.c, 3 * t + 2);
    total += face.getArea();
  }
  return total;
}

/** The middle of the highest empty band in what the plane would remove. */
function ceiling(
  surfaces: readonly IMiniatureSurface[],
  torso: ISectionCut,
): number | undefined {
  // Cutting the other way leaves only the outboard geometry.
  const { point, normal } = torso.plane;
  const reversed: ISectionCut = {
    ...torso,
    plane: { point, normal: [-normal[0], 0, 0] },
  };
  const outboard = segmentBodySurfaces(
    surfaces,
    [torso.section],
    [reversed],
  ).surfaces;
  const pieces = [...stripMesh(outboard, G.Upper).shells].sort(
    (a, b) => a.lo[2] - b.lo[2],
  );
  let top = Infinity,
    middle: number | undefined;
  for (const { lo, hi } of pieces) {
    if (lo[2] - top >= EMPTY_BAND) middle = (top + lo[2]) / 2;
    top = top === Infinity ? hi[2] : Math.max(top, hi[2]);
  }
  return middle;
}

/** Slivers the cut leaves against its own face, attached to nothing. */
function chips(surfaces: readonly IMiniatureSurface[], cut: ISectionCut) {
  const sign = cut.plane.normal[0];
  const edge = sign * cut.plane.point[0];
  const after = segmentBodySurfaces(surfaces, [cut.section], [cut]).surfaces;
  const mesh = stripMesh(after, G.Upper);
  return mesh.shells.filter(
    ({ lo, hi, triangles }) =>
      Math.max(sign * lo[0], sign * hi[0]) > edge - CLEARANCE &&
      area(mesh, triangles) < CHIP_AREA,
  );
}

function fitted(
  surfaces: readonly IMiniatureSurface[],
  torso: ISectionCut,
): ISectionCut | undefined {
  const [sign, ny, nz] = torso.plane.normal;
  if (
    torso.group !== G.Upper ||
    torso.mode !== Mode.CLIP_AND_CAP ||
    torso.bounds ||
    Math.abs(sign) !== 1 ||
    ny !== 0 ||
    nz !== 0
  )
    return;
  const top = ceiling(surfaces, torso);
  if (top === undefined) return;
  const [x, y, z] = torso.plane.point;
  const { lo, hi } = groupBounds(surfaces, G.Upper);
  const bounded = (edge: number): ISectionCut => ({
    ...torso,
    plane: { point: [sign * edge, y, z], normal: torso.plane.normal },
    bounds: {
      lo: [lo[0] - 1, lo[1] - 1, lo[2] - 1],
      hi: [hi[0] + 1, hi[1] + 1, top],
    },
    clipBounds: true,
  });
  const upright = bounded(sign * x);
  const loose = chips(surfaces, upright);
  if (!loose.length) return upright;
  const inner = Math.min(
    ...loose.map((c) => Math.min(sign * c.lo[0], sign * c.hi[0])),
  );
  const moved = bounded(inner - CLEARANCE);
  return chips(surfaces, moved).length ? undefined : moved;
}

export function jagermechTorsoCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'jagermech-rangefinder') return cuts;
  const changes = new Map<ISectionCut, ISectionCut>();
  for (const section of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
    const own = cuts.filter((c) => c.section === section);
    const next = own.length === 1 ? fitted(surfaces, own[0]) : undefined;
    if (!next) return cuts;
    changes.set(own[0], next);
  }
  const plan = cuts.map((c) => changes.get(c) ?? c);
  const check = createSectionGeometryCheck(surfaces);
  return [...changes.values()].every(
    (c) => !check(c).length && closedCascade(surfaces, plan, c),
  )
    ? plan
    : cuts;
}
