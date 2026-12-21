/**
 * A pair of single-piece gun arms can have separate ornamental bolts.
 * Trace their actual contacts before matching the two shoulder selectors.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode as Mode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { fitShoulderBrackets } from './shoulderBrackets';
import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { armNeighbors } from './armLinks';
import { selectedShells, selectsExactly } from './cutsShell';
import { includeThighFitting } from './cutsThighFitting';
import { fitGallerySeats } from './seats';
import { backs } from './stripCandidates';
import { fragmentTree, shellTree } from './stripShellGeometry';
import { StripSupports } from './stripSupports';
import { wellGraph } from './stripWells';
import { attached } from './verifyFragments';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Cuts = readonly ISectionCut[];
type Input = Parameters<typeof fitShoulderBrackets>[0];
type Shell = IStripMesh['shells'][number];

function gunArm(
  body: Body,
  mesh: IStripMesh,
  cuts: Cuts,
  contacts: StripSupports,
  root: IRemoval,
  sign: number,
) {
  const arm = cuts.find(
    (c) => c.section === (sign < 0 ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM),
  );
  const wall = cuts.find(
    (c) => c.section === (sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO),
  );
  if (
    !arm ||
    !wall ||
    arm.mode !== Mode.REMOVE_SHELLS ||
    wall.mode !== Mode.CLIP_AND_CAP ||
    [arm, wall].some(
      (c) => c.group !== G.Upper || c.bounds || c.plane.normal[0] !== sign,
    ) ||
    sign * wall.plane.point[0] <= 0 ||
    sign * (arm.plane.point[0] - wall.plane.point[0]) <= 0 ||
    sign * (root.center[0] - arm.plane.point[0]) <= root.width / 2
  )
    return;
  const original = selectedShells(body, mesh, arm);
  const gun = original.find((s) => backs(mesh, s, root));
  if (!gun) return;
  // Only add pieces whose sole physical connection is the departing gun.
  const neighbors = armNeighbors(mesh, contacts, original);
  const studs = neighbors.filter(
    (s) =>
      (sign < 0 ? -s.hi[0] : s.lo[0]) > sign * wall.plane.point[0] &&
      contacts.neighbors(s.id).length === 1 &&
      contacts.neighbors(s.id)[0] === gun.id,
  );
  const parts = [...original, ...studs];
  const sockets = neighbors.filter((s) => !studs.includes(s));
  const [hull] = sockets;
  if (
    sockets.length !== 1 ||
    hull.lo[0] >= 0 ||
    hull.hi[0] <= 0 ||
    !contacts.neighbors(gun.id).includes(hull.id) ||
    parts.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))) ||
    attached(fragmentTree(mesh, parts), G.Lower, body)
  )
    return;
  return { arm, wall, parts, studs, hull, sign };
}

/** Two broad, sloped facets on each side share a straight inner edge.
 * A small bevel or a lone triangle cannot locate a chest panel. */
function panelEdge(
  mesh: IStripMesh,
  hull: Shell,
  keep: number,
  z: number,
  width: number,
) {
  const { points } = wellGraph(mesh);
  const edges: number[][] = [[], []];
  for (const t of hull.triangles) {
    const vertices = [0, 1, 2].map((j) => points[mesh.indices[3 * t + j]]);
    const sign = Math.sign(vertices[0].x);
    if (!vertices.every((p) => sign * p.x > keep && p.y > 0 && p.z > z))
      continue;
    const face = new Triangle(...vertices);
    if (face.getArea() < width * width) continue;
    const normal = face.getNormal(new Vector3());
    if (Math.abs(normal.x) > 0.001 || normal.y < 0.5 || normal.z < 0.5)
      continue;
    edges[sign < 0 ? 0 : 1].push(Math.min(...vertices.map((p) => sign * p.x)));
  }
  const inner = Math.min(...edges.flat());
  if (
    edges.some(
      (side) => side.length < 2 || side.some((x) => x - inner > width / 100),
    ) ||
    inner - keep > width / 2
  )
    return;
  // Leave an eighth of the measured gap clear of the molded panel edge.
  const x = inner - (inner - keep) / 8;
  // Do not clip the hip fittings that extend just above the waist. The
  // sloping sides of the hull must start entirely above this height.
  const floor = (hull.lo[2] + z) / 2;
  if (
    hull.triangles.some((t) =>
      [0, 1, 2].some((j) => {
        const p = points[mesh.indices[3 * t + j]];
        return Math.abs(p.x) >= x && p.z <= floor;
      }),
    )
  )
    return;
  return { x, floor };
}

export function pairedFlanks(
  body: Body,
  mesh: IStripMesh,
  cuts: Cuts,
  paired: readonly IRemoval[],
  head: ISectionCutBounds,
): Cuts | undefined {
  if (cuts.filter((c) => c.group === G.Upper).length !== 5) return;
  const a = paired.find((r) => r.location === L.LEFT_ARM);
  const b = paired.find((r) => r.location === L.RIGHT_ARM);
  if (!a || !b) return;
  const width = Math.min(a.width, b.width);
  if (
    a.center.some(
      (v, i) => Math.abs(v - (i === 0 ? -1 : 1) * b.center[i]) > width / 16,
    ) ||
    Math.abs(a.width - b.width) > width / 16
  )
    return;
  const contacts = new StripSupports(mesh);
  const left = gunArm(body, mesh, cuts, contacts, a, -1);
  const right = gunArm(body, mesh, cuts, contacts, b, 1);
  if (
    !left ||
    !right ||
    left.hull !== right.hull ||
    !!left.studs.length === !!right.studs.length
  )
    return;
  const [short, complete] = left.studs.length ? [left, right] : [right, left];
  const shoulder: ISectionCut = {
    ...short.arm,
    plane: { ...short.arm.plane, point: [-complete.arm.plane.point[0], 0, 0] },
  };
  if (!selectsExactly(body, mesh, shoulder, short.parts)) return;

  // Preserve the cockpit and the low front fasteners flanking the center.
  const { hull } = left;
  const z = Math.min(a.center[2], b.center[2]);
  const core = Math.max(-head.lo[0], head.hi[0]);
  const keep = Math.max(
    core,
    ...mesh.shells
      .filter(
        (s) =>
          s !== hull &&
          s.lo[1] > 0 &&
          s.lo[2] < z &&
          s.hi[2] > z &&
          s.lo[0] < core &&
          s.hi[0] > -core,
      )
      .map((s) => Math.max(-s.lo[0], s.hi[0])),
  );
  const panel = panelEdge(mesh, hull, keep, z, width);
  if (!panel) return;
  const { x, floor } = panel;
  for (const s of mesh.shells) {
    if (
      s === hull ||
      left.parts.includes(s) ||
      right.parts.includes(s) ||
      s.lo[2] >= floor ||
      (s.lo[0] > -x && s.hi[0] < x)
    )
      continue;
    if (s.hi[2] >= floor || !attached(shellTree(mesh, s.id), G.Lower, body))
      return;
  }
  const upper = groupBounds(body, G.Upper);
  const bounds: ISectionCutBounds = {
    lo: [upper.lo[0], upper.lo[1], floor],
    hi: upper.hi,
  };
  const walls = [left, right].map(
    ({ wall, sign }): ISectionCut => ({
      ...wall,
      bounds,
      plane: { ...wall.plane, point: [sign * x, 0, 0] },
    }),
  );
  const trial = cuts.map((c) =>
    c === short.arm
      ? shoulder
      : (walls.find((w) => w.section === c.section) ?? c),
  );
  const check = createSectionGeometryCheck(body);
  if (
    !check(shoulder).length &&
    walls.every((w) => !check(w).length && closedCascade(body, trial, w))
  )
    return includeThighFitting(body, trial);
}

/** When the corrected shoulder takes the backing of an estimated torso
 * plug, project that side onto the newly exposed chest. Keep every
 * measured bore and the unaffected side in their original frames. */
export function fitPairedFlankSeats(input: Input, cuts: Cuts): Input {
  const { cuts: prior, seats, surfaces, geometry, paired, reference } = input;
  if (cuts === prior) return input;
  const arm = cuts.find(
    (c) =>
      (c.section === S.LEFT_UPPER_ARM || c.section === S.RIGHT_UPPER_ARM) &&
      c.mode === Mode.REMOVE_SHELLS &&
      !prior.includes(c),
  );
  if (!arm) return input;
  const side = arm.section === S.LEFT_UPPER_ARM ? S.LEFT_TORSO : S.RIGHT_TORSO;
  const projected = fitGallerySeats(
    surfaces,
    geometry,
    cuts,
    paired,
    reference,
  );
  return {
    ...input,
    seats: seats.map((s) =>
      s.section === side && s.customOnly
        ? (projected.find((p) => p.id === s.id && p.section === side) ?? s)
        : s,
    ),
  };
}
