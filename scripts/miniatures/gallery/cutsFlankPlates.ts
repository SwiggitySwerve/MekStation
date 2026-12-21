/**
 * A centered battery can leave only a narrow gap between its rim and a
 * tower hinge. An offset cockpit instead exposes a groove between plates.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { joinedFlank } from './cutsGunHousing';
import { protectHipBridge } from './cutsHipBridge';
import { pairedFlanks } from './cutsPairedFlanks';
import { registerAerialWalls } from './cutsShoulderWalls';
import { registerRoofBarFlanks } from './roofBar';
import { uprightSlices } from './shoulderContacts';
import { backs, frontFace } from './stripCandidates';
import { galleryEyes, stripMesh } from './stripMesh';
import { attachedOnlyTo, span } from './stripShellGeometry';
import { registerTurnedBayRoof } from './turnedBayCuts';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

/** Two matching roof caps stand over the outer edges of a pair of
 * central launchers. The hinges can reach further in than either cap. */
function towerEdges(
  mesh: IStripMesh,
  paired: readonly IRemoval[],
  eye: ISectionCutBounds,
  neck: number,
  wall: ISectionCut,
) {
  const pair = paired.filter((r) => r.location === L.CENTER_TORSO);
  const [a, b] = pair;
  if (
    wall.bounds ||
    pair.length !== 2 ||
    !a.openings ||
    a.openings !== b.openings ||
    a.center[0] * b.center[0] >= 0 ||
    pair.some(
      (r) =>
        r.rear ||
        r.kind !== 'shell' ||
        r.face?.wells?.length !== r.openings ||
        r.center[2] + r.height / 2 >= neck,
    )
  )
    return;
  const hull = mesh.shells.find((s) => pair.every((r) => backs(mesh, s, r)));
  if (!hull) return;
  const roofs = mesh.shells
    .filter(
      (s) =>
        s.lo[2] > eye.hi[2] &&
        s.lo[1] < 0 &&
        s.hi[1] > 0 &&
        span(s, 1) > span(s, 0) &&
        span(s, 0) > span(s, 2),
    )
    .sort((l, r) => l.lo[0] - r.lo[0]);
  const [left, right] = roofs;
  if (
    roofs.length !== 2 ||
    left.hi[0] >= eye.lo[0] ||
    right.lo[0] <= eye.hi[0] ||
    Math.abs(left.hi[0] + right.lo[0]) > a.width / 8 ||
    roofs.some((s) => !attachedOnlyTo(mesh, s, [hull.id]))
  )
    return;
  const sign = wall.plane.normal[0];
  const inside = (s: ISectionCutBounds) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const visor = sign < 0 ? -eye.lo[0] : eye.hi[0];
  const roof = sign < 0 ? left : right;
  const x = wall.plane.point[0];
  if (x <= roof.lo[0] || x >= roof.hi[0]) return;
  const keep = Math.max(...pair.map((r) => sign * r.center[0] + r.width / 2));
  const limit = Math.min(
    ...mesh.shells
      .filter((s) => s.lo[2] > neck && inside(s) > visor)
      .map(inside),
  );
  if (keep >= limit || limit - keep > a.width / 4) return;
  // Stay within the measured clearance. Simplification may leave an
  // unclosable contour at the midpoint or at one of its neighboring planes.
  return [1 / 2, 1 / 4, 3 / 4, 1 / 8, 3 / 16].map(
    (f) => keep + (limit - keep) * f,
  );
}

/** A raised rack sits inboard of a wall bisecting a separate rear plate.
 * Use the gap to its center neighbor only if a corresponding groove is
 * also present on the front of that same casting. */
function grooveEdge(
  mesh: IStripMesh,
  paired: readonly IRemoval[],
  head: ISectionCutBounds,
  wall: ISectionCut,
  rack: ISectionCut,
) {
  const sign = wall.plane.normal[0];
  const roots = paired.filter(
    (r) => r.location === (sign < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO),
  );
  const [root] = roots;
  if (
    !wall.clipBounds ||
    !wall.bounds ||
    rack.mode !== Mode.REMOVE_SHELLS ||
    !rack.bounds ||
    (sign < 0 ? head.lo[0] <= 0 : head.hi[0] >= 0) ||
    roots.length !== 1 ||
    root.rear ||
    !root.openings ||
    root.face?.wells?.length !== root.openings ||
    !inBounds(...root.center, rack.bounds) ||
    sign * root.center[0] >= sign * wall.plane.point[0]
  )
    return;
  const plates = mesh.shells.filter(
    (s) =>
      s.hi[1] < 0 &&
      s.hi[2] < rack.bounds!.lo[2] &&
      s.lo[0] < wall.plane.point[0] &&
      s.hi[0] > wall.plane.point[0],
  );
  if (plates.length !== 1) return;
  const [plate] = plates;
  const middle = mesh.shells.filter(
    (s) =>
      s.lo[0] < 0 &&
      s.hi[0] > 0 &&
      s.hi[1] < 0 &&
      [1, 2].every(
        (i) =>
          Math.abs(s.lo[i] - plate.lo[i]) < root.width / 16 &&
          Math.abs(s.hi[i] - plate.hi[i]) < root.width / 16,
      ),
  );
  if (middle.length !== 1) return;
  const [center] = middle;
  const keep = sign < 0 ? -center.lo[0] : center.hi[0];
  const limit = sign < 0 ? -plate.hi[0] : plate.lo[0];
  if (keep >= limit || limit - keep >= root.width / 2) return;
  const edge = keep + (limit - keep) / 4;
  const z = plate.lo[2] + span(plate, 2) / 3;
  const face = (x: number) => frontFace(mesh, undefined, sign * x, z, 1);
  const groove = face(edge),
    inner = face(keep - root.width / 4),
    outer = face(limit + root.width / 4);
  if (
    groove.shell === undefined ||
    inner.shell !== groove.shell ||
    outer.shell !== groove.shell ||
    groove.depth >= Math.min(inner.depth, outer.depth) - root.width / 20 ||
    ![plate, center].every((s) => attachedOnlyTo(mesh, s, [groove.shell!]))
  )
    return;
  return [edge];
}

/** On a paired gun-arm casting the two curved shoulders can be welded
 * into the cockpit shell. Above the visor their inner edges are separate
 * and coincide with the two sides of the fitted head box. */
function crestEdges(
  mesh: IStripMesh,
  cuts: readonly ISectionCut[],
  head: ISectionCutBounds,
  eye: ISectionCutBounds,
) {
  const peaks = uprightSlices(mesh)((eye.hi[2] + head.hi[2]) / 2).sort(
    (a, b) => a.lo[0] - b.lo[0],
  );
  const [left, right] = peaks;
  if (
    peaks.length !== 2 ||
    left.shell !== right.shell ||
    !mesh.shells[left.shell].triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return;
  const edges = new Map<S, number>();
  for (const [peak, section, arm, elbow, sign] of [
    [left, S.LEFT_TORSO, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, -1],
    [right, S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, 1],
  ] as const) {
    const wall = cuts.filter((c) => c.section === section);
    const inner = sign < 0 ? -peak.hi[0] : peak.lo[0];
    const cheek = sign < 0 ? -head.lo[0] : head.hi[0];
    const glass = sign < 0 ? -eye.lo[0] : eye.hi[0];
    if (
      wall.length !== 1 ||
      wall[0].bounds ||
      wall[0].mode !== Mode.CLIP_AND_CAP ||
      wall[0].plane.normal[0] !== sign ||
      ![arm, elbow].every((id) =>
        cuts.some((c) => c.section === id && c.mode === Mode.REMOVE_SHELLS),
      ) ||
      peak.protected ||
      peak.lo[2] >= 0 ||
      peak.hi[2] <= 0 ||
      wall[0].plane.point[0] <= peak.lo[0] ||
      wall[0].plane.point[0] >= peak.hi[0] ||
      inner <= glass ||
      Math.abs(inner - cheek) > (inner - glass) / 10
    )
      return;
    // Stay just inside the molded edge, clear of the coplanar rim.
    edges.set(section, inner - (inner - glass) / 32);
  }
  return edges;
}

export function registerFlankPlates(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration: C,
): readonly ISectionCut[] {
  const head = cuts.find((c) => c.section === S.HEAD);
  if (
    configuration !== C.BIPED ||
    !head?.bounds ||
    !head.clipBounds ||
    head.group !== G.Upper
  )
    return cuts;
  const launcher = paired.some(
    (r) => r.openings && !r.rear && r.face?.wells?.length === r.openings,
  );
  if (!launcher && head.plane.normal[1] === 1)
    return registerAerialWalls(body, cuts, paired);
  if (!launcher && head.plane.normal[2] === 1 && paired.length === 5)
    return protectHipBridge(body, cuts, paired);
  if (
    !launcher &&
    (paired.length !== 2 ||
      head.plane.normal[2] !== 1 ||
      ![L.LEFT_ARM, L.RIGHT_ARM].every((location) =>
        paired.some(
          (r) =>
            r.location === location && r.kind === 'shell' && r.axis && !r.rear,
        ),
      ))
  )
    return cuts;
  if (head.plane.normal[2] !== 1)
    return registerTurnedBayRoof(body, cuts, paired, configuration, head);
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return cuts;
  const mesh = stripMesh(body, G.Upper);
  if (launcher) {
    const protectedBar = registerRoofBarFlanks(body, mesh, cuts, paired);
    if (protectedBar) return protectedBar;
  }
  const crests = launcher
    ? undefined
    : crestEdges(mesh, cuts, head.bounds, eye);
  if (!launcher && !crests)
    return pairedFlanks(body, mesh, cuts, paired, head.bounds) ?? cuts;
  let result = cuts;
  const check = createSectionGeometryCheck(body);
  for (const [section, sign] of [
    [S.LEFT_TORSO, -1],
    [S.RIGHT_TORSO, 1],
  ] as const) {
    const side = cuts.filter((c) => c.section === section);
    const [wall, rack] = side;
    if (
      !wall ||
      side.length > 2 ||
      wall.group !== G.Upper ||
      wall.mode !== Mode.CLIP_AND_CAP ||
      wall.plane.normal[0] !== sign
    )
      continue;
    const edges = crests
      ? [crests.get(section)!]
      : rack
        ? grooveEdge(mesh, paired, head.bounds, wall, rack)
        : towerEdges(mesh, paired, eye, head.plane.point[2], wall);
    if (!edges) continue;
    const omitted = sectionSubtree(section, configuration);
    for (const edge of edges) {
      if (
        paired.some(
          (r) =>
            (r.location === L.HEAD || r.location === L.CENTER_TORSO) &&
            sign * r.center[0] + r.width / 2 >= edge,
        )
      )
        continue;
      const candidate: ISectionCut = {
        ...wall,
        plane: { point: [sign * edge, 0, 0], normal: wall.plane.normal },
      };
      if (check(candidate).length) continue;
      const trial = result.map((c) => (c === wall ? candidate : c));
      if (
        !closedCascade(body, trial, candidate, configuration) ||
        !joinedFlank(
          body,
          trial.filter((c) => omitted.includes(c.section)),
          sign,
        )
      )
        continue;
      result = trial;
      break;
    }
  }
  return result;
}
