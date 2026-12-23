/**
 * Clean shoulder breaks for the Orion. Each shoulder box ends in a round rim
 * with a ring of small teeth that grip the arm ball. Once the arm is gone the
 * teeth stand free and the edge looks jagged. Cut them off just inside the
 * rim, so the break is one flat closed disc.
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { BODY_SIDES } from './bodySides';
import { stripMesh, type IStripMesh } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

/** How far inside the rim the cut lies. */
const DEPTH = 0.05;
/** The cut keeps this far outboard: the plates nearer the hull pass the same
 * plane, and a cut through them would stay open. */
const WALL = 10.1;
/** Sideways turns to try, in degrees. The studio left arm ball meets the rim
 * so closely that a cut along the rim itself does not close. */
const TURNS = [0, 1.5, -1.5];

const dot = (a: FrameVec3, b: FrameVec3) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function face(mesh: IStripMesh, t: number) {
  const [a, b, c] = [0, 1, 2].map((k): FrameVec3 => {
    const i = 3 * mesh.indices[3 * t + k];
    return [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]];
  });
  const [ux, uy, uz] = [0, 1, 2].map((d) => b[d] - a[d]),
    [vx, vy, vz] = [0, 1, 2].map((d) => c[d] - a[d]);
  const n: FrameVec3 = [
    uy * vz - uz * vy,
    uz * vx - ux * vz,
    ux * vy - uy * vx,
  ];
  const area = Math.hypot(...n);
  const normal: FrameVec3 = [n[0] / area, n[1] / area, n[2] / area];
  return { points: [a, b, c], area, normal };
}

/** The shoulder box: it starts at the hull and reaches furthest out of the
 * pieces that leave with the side torso. */
function shoulderBox(mesh: IStripMesh, sign: number, hull: number): Shell {
  const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const outer = (s: Shell) => (sign < 0 ? -s.lo[0] : s.hi[0]);
  const [box] = mesh.shells
    .filter((s) => inner(s) > hull && inner(s) < hull + 1)
    .sort((a, b) => outer(b) - outer(a));
  if (!box || outer(box) < WALL)
    throw new Error('Orion shoulder break: no shoulder box');
  return box;
}

/** The rim faces out and down, and is the largest flat area that does. */
function rimPlane(mesh: IStripMesh, box: Shell, sign: number) {
  const faces = box.triangles
    .map((t) => face(mesh, t))
    .filter(
      ({ area, normal: [x, y, z] }) =>
        area > 0 &&
        sign * x > 0.7 &&
        sign * x < 0.95 &&
        Math.abs(y) < 0.05 &&
        z < 0,
    )
    .map((f) => ({ ...f, offset: dot(f.normal, f.points[0]) }));
  let best = faces[0],
    most = 0;
  for (const f of faces) {
    const area = faces
      .filter(
        (g) =>
          dot(g.normal, f.normal) > 0.9999 &&
          Math.abs(g.offset - f.offset) < DEPTH,
      )
      .reduce((sum, g) => sum + g.area, 0);
    if (area > most) [best, most] = [f, area];
  }
  if (!best) throw new Error('Orion shoulder break: no rim');
  return best;
}

function armBreak(
  body: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  cuts: readonly ISectionCut[],
  { sign, arm, torso }: (typeof BODY_SIDES)[number],
): ISectionCut {
  const hull = cuts.find((c) => c.section === torso && c.group === G.Upper);
  if (!hull) throw new Error('Orion shoulder break: no side torso cut');
  const box = shoulderBox(mesh, sign, sign * hull.plane.point[0]);
  const { normal, offset, points } = rimPlane(mesh, box, sign);
  // Turn about the middle of the rim, so that no side of it is cut deep.
  const x = (sign * (WALL + (sign < 0 ? -box.lo[0] : box.hi[0]))) / 2;
  const y = (box.lo[1] + box.hi[1]) / 2;
  const z = (offset - DEPTH - normal[0] * x - normal[1] * y) / normal[2];
  const reach = Math.max(...points.map((p) => Math.abs(p[0]))) + 20;
  const bounds: ISectionCut['bounds'] = {
    lo: [sign < 0 ? -reach : WALL, -reach, box.lo[2] - 1],
    hi: [sign < 0 ? -WALL : reach, reach, box.hi[2] + reach],
  };
  const check = createSectionGeometryCheck(body);
  for (const turn of TURNS) {
    const angle = (turn * Math.PI) / 180;
    const cut: ISectionCut = {
      section: arm,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: {
        point: [x, y, z],
        normal: [
          normal[0] * Math.cos(angle),
          Math.sin(angle),
          normal[2] * Math.cos(angle),
        ],
      },
      clipBounds: true,
      bounds,
    };
    if (!check(cut).length && closedCascade(body, [...cuts, cut], cut))
      return cut;
  }
  throw new Error('Orion shoulder break does not close: ' + arm);
}

/** One flat break per arm that can be lost, for the Orion body only. */
export function orionArmBreaks(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  const mesh = stripMesh(body, G.Upper);
  return BODY_SIDES.filter(({ arm }) =>
    cuts.some((c) => c.section === arm),
  ).map((side) => armBreak(body, mesh, cuts, side));
}
