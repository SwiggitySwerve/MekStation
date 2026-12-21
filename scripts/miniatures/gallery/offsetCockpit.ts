/**
 * A welded, raised cockpit sits above the three left chest guns on the
 * primitive Thunderbolt. The converted glass mask marks a grille below it.
 * Correct only the paired review copy, before fitting seats or damage cuts.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Triangle, Vector3 } from 'three';

import {
  groupBounds,
  merge,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IPairedPrint } from './pairedPrint';
import type { IStripMesh } from './stripMesh';

import { underNoseBattery, uprightSlices } from './shoulderContacts';
import { backs, frontFace, type ISlicePiece } from './stripCandidates';
import { galleryEyes, StripEdits, stripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

// A horizontal slice has axes x, z, -y. Follow the recessed center pane
// and its angled wings, excluding both returns and the overhanging brow.
function windowFaces(mesh: IStripMesh, roof: ISlicePiece) {
  const x = (roof.lo[0] + roof.hi[0]) / 2,
    z = roof.hi[1];
  const w = roof.hi[0] - roof.lo[0],
    front = -roof.lo[2];
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    n = new Vector3();
  const inside = (p: Vector3) =>
    Math.abs(p.x - x) < 0.445 * w &&
    p.z > z - 0.6 * w &&
    p.z < z - 0.25 * w &&
    p.y > front - 0.29 * w &&
    p.y < front - 0.07 * w;
  const faces = mesh.shells[roof.shell].triangles.filter((t) => {
    const i = t * 3;
    if (
      !inside(a.fromArray(mesh.positions, 3 * mesh.indices[i])) ||
      !inside(b.fromArray(mesh.positions, 3 * mesh.indices[i + 1])) ||
      !inside(c.fromArray(mesh.positions, 3 * mesh.indices[i + 2]))
    )
      return false;
    Triangle.getNormal(a, b, c, n);
    return (
      Math.abs(n.z) < 0.1 &&
      n.y > 0.73 &&
      (Math.abs(n.x) < 0.1 || n.x * (a.x - x) > 0)
    );
  });
  for (const side of [-1, 0, 1]) {
    const at = x + side * w * 0.29;
    const pane = frontFace(mesh, undefined, at, z - 0.36 * w, 1);
    const brow = frontFace(mesh, undefined, at, z - 0.22 * w, 1);
    if (
      pane.triangle === undefined ||
      !faces.includes(pane.triangle) ||
      brow.shell !== roof.shell ||
      brow.depth - pane.depth < w * 0.07
    )
      return;
  }
  return faces;
}

function fit(level: IPairedPrint['studio']) {
  const { strip, paired, cutPlan } = level;
  if (!cutPlan) return;
  const head = cutPlan.refined.find((c) => c.section === S.HEAD);
  const side = cutPlan.refined.find((c) => c.section === S.LEFT_TORSO);
  const right = cutPlan.refined.find((c) => c.section === S.RIGHT_TORSO);
  const launcher = paired.find(
    (r) => r.location === L.RIGHT_TORSO && !r.rear && r.openings === 15,
  );
  const guns = paired.filter((r) => r.location === L.LEFT_TORSO);
  if (
    !head?.bounds ||
    !head.clipBounds ||
    head.group !== G.Upper ||
    head.mode !== SectionCutMode.CLIP_AND_CAP ||
    head.plane.normal[1] !== 1 ||
    !side ||
    side.group !== G.Upper ||
    side.bounds ||
    side.plane.normal[0] !== -1 ||
    side.mode !== SectionCutMode.CLIP_AND_CAP ||
    guns.length !== 3 ||
    !right ||
    right.group !== G.Upper ||
    right.mode !== SectionCutMode.CLIP_AND_CAP ||
    right.plane.normal[0] !== 1 ||
    launcher?.kind !== 'wells' ||
    paired.some((r) => r.location === L.HEAD)
  )
    return;

  const { eye, headGroup } = galleryEyes(strip.surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const span = eye.hi[0] - eye.lo[0];
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const wall = side.plane.point[0];
  // Only the small peak directly over the gun bank crosses the old wall.
  // The tall launcher and the shoulder each have their own distinct peak.
  const slice = uprightSlices(mesh);
  const peaks = slice(eye.hi[2] + 0.89 * span).filter(
    (p) =>
      !p.protected &&
      p.lo[0] < wall &&
      p.hi[0] > wall &&
      p.hi[0] < 0 &&
      -p.lo[2] < eye.lo[1] &&
      guns.every((r) => r.center[0] > p.lo[0] && r.center[0] < p.hi[0]),
  );
  if (peaks.length !== 1) return;
  const [roof] = peaks;
  const width = roof.hi[0] - roof.lo[0];
  if (width < span || width > 1.3 * span) return;
  const windows = windowFaces(mesh, roof);
  const edits = new StripEdits(mesh);
  if (!windows || !edits.remove(windows)) return;
  const surfaces = merge([
    ...edits
      .apply(strip.surfaces)
      .map((s) =>
        s.material === M.Eye && s.group === G.Upper
          ? { ...s, material: M.Frame }
          : s,
      ),
    ...edits.removed(strip.surfaces).map((s) => ({ ...s, material: M.Eye })),
  ]);
  const glass = galleryEyes(surfaces, G.Upper).eye;
  const floor = glass.lo[2] - width / 24;
  const x = (roof.lo[0] + roof.hi[0]) / 2;
  const front = -roof.lo[2];
  // Keep a strip of hull between the two caps so simultaneous losses
  // never cut the same edge twice. The grille remains on the center torso.
  const cockpit: ISectionCut = {
    ...head,
    plane: { point: [x, front, floor], normal: [0, 0, 1] },
    bounds: {
      lo: [roof.lo[0] - width * 0.08, -roof.hi[2] - width * 0.05, floor],
      hi: [
        roof.hi[0] + width * 0.04,
        front + width * 0.1,
        roof.hi[1] + width * 0.025,
      ],
    },
  };
  const flank: ISectionCut = {
    ...side,
    plane: { ...side.plane, point: [roof.lo[0] - width * 0.1, 0, 0] },
  };
  const check = createSectionGeometryCheck(surfaces);
  if (check(cockpit).length || check(flank).length) return;
  const corrected = cutPlan.refined.map((c) =>
    c === head ? cockpit : c === side ? flank : c,
  );
  // Preserve the measured under-grille gun plate independently of the
  // raised head. All three left sockets must still leave with the flank.
  const inner = Math.min(...guns.map((r) => -r.center[0] - r.width / 2));
  const plate = underNoseBattery(head, flank, guns, inner).find(
    (p) =>
      !check(p).length && closedCascade(surfaces, [...corrected, p], flank),
  );
  if (!plate) return;
  // The launcher housing overhangs the right wall. At the center of
  // the missile bank it separates from the small central instrument.
  // Follow that gap down to the cockpit floor, leaving the belt alone.
  const [rx, , rz] = launcher.center;
  const peaksAtRack = slice(rz);
  const [rack, extra] = peaksAtRack.filter((p) => p.lo[0] < rx && p.hi[0] > rx);
  const [sensor, other] = peaksAtRack.filter((p) => p.lo[0] < 0 && p.hi[0] > 0);
  if (
    !rack ||
    !sensor ||
    extra ||
    other ||
    rack.protected ||
    rack.shell !== roof.shell ||
    sensor.shell !== rack.shell ||
    sensor.hi[0] >= rack.lo[0] ||
    rack.lo[0] >= right.plane.point[0] ||
    rz - launcher.height / 2 <= floor ||
    !backs(mesh, mesh.shells[rack.shell], launcher)
  )
    return;
  const edge = (sensor.hi[0] + rack.lo[0]) / 2;
  const upper = groupBounds(surfaces, G.Upper);
  const casing: ISectionCut = {
    ...right,
    plane: { point: [edge, 0, floor], normal: [1, 0, 0] },
    clipBounds: true,
    bounds: { lo: [0, upper.lo[1], floor], hi: upper.hi },
  };
  const refined = [...corrected, plate, casing];
  if (check(casing).length || !closedCascade(surfaces, refined, right)) return;
  const losses = [
    S.HEAD,
    ...sectionSubtree(S.LEFT_TORSO),
    ...sectionSubtree(S.RIGHT_TORSO),
  ];
  const cuts = refined.filter((c) => losses.includes(c.section));
  if (
    countOpenSeams(
      surfaces,
      segmentBodySurfaces(surfaces, losses, cuts).surfaces,
      cuts,
    )
  )
    return;
  return {
    at: [x, front, roof.hi[1], width, edge],
    level: {
      ...level,
      strip: { ...strip, surfaces },
      cutPlan: { ...cutPlan, refined },
    },
  };
}

/** Both meshes must show the same three-pane recess under the same roof. */
export function pairedOffsetCockpit(pair: IPairedPrint): IPairedPrint {
  const a = fit(pair.studio);
  const b = a && fit(pair.board);
  if (!a || !b || a.at.some((n, i) => Math.abs(n - b.at[i]) > a.at[3] * 0.02))
    return pair;
  return { ...pair, studio: a.level, board: b.level };
}
