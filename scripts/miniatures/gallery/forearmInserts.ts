/**
 * Two lenses beside a raised fist are mounted inside permanent forearm rails.
 * The rail's axis fixes the aim. Its inside clearance limits the replacement.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Triangle, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IClusterInput } from './armClusters';
import type { IStripMesh } from './stripMesh';
import type { IRemoval, IStripResult } from './types';

import { confirmedArmStrips, type IArmStrips } from './armBatteryProof';
import {
  barrelAxis,
  barrelFaces,
  type Face,
  type IBarrelAxis,
} from './barrelAxis';
import { barrelAxesAgree } from './barrels';
import { selectsExactly } from './cutsShell';
import { visibleInsert } from './lensSleeve';
import { envelope, supportedHand, touchingShells } from './repairArm';
import {
  backs,
  frontFace,
  removalShortfall,
  supported,
} from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { attachedOnlyTo, span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

const missing = removalShortfall({ location: L.LEFT_ARM, rear: false }, 0, 2);
type Shell = IStripMesh['shells'][number];

function observe(
  mesh: IStripMesh,
  contacts: ShellContacts,
  rail: Shell,
  height: number,
) {
  const { id, lo, hi } = rail;
  if (
    hi[0] >= -0.2 * height ||
    lo[1] <= 0 ||
    span(rail, 1) < 2.5 * span(rail, 0) ||
    span(rail, 0) < 0.04 * height ||
    span(rail, 0) > 0.07 * height ||
    !rail.triangles.some((t) => mesh.materialByTriangle[t] === M.Armor)
  )
    return;
  const insert = frontFace(
    mesh,
    undefined,
    (lo[0] + hi[0]) / 2,
    (lo[2] + hi[2]) / 2,
    1,
  ).shell;
  if (insert === undefined || insert === id) return;
  const lens = mesh.shells[insert];
  if (lens.triangles.some((t) => mesh.materialByTriangle[t] !== M.Weapon))
    return;
  // Only the retaining rail and the actual backing may touch the lens.
  // Both have to remain physically joined after the insert is removed.
  const c = supported(
    mesh,
    { kind: 'shell', shell: id, lo, hi, insert },
    1,
    height,
    true,
  );
  if (
    c?.support === undefined ||
    !visibleInsert(mesh, c) ||
    !contacts.neighbors(id).includes(c.support) ||
    !attachedOnlyTo(mesh, lens, [id, c.support])
  )
    return;
  const axis = barrelAxis(mesh, c, 1);
  if (
    !axis ||
    axis.frame.forward[1] < 0.99 ||
    axis.reach < 0.5 * axis.width ||
    axis.reach > 0.75 * axis.width ||
    Math.abs(axis.width - axis.height) > 0.08 * axis.width
  )
    return;
  return { axis, lens, back: c.support, faces: barrelFaces(mesh, c, 1) };
}

function inspect(strip: IStripResult) {
  if (
    strip.warnings.length !== 1 ||
    strip.warnings[0] !== missing ||
    strip.removals.length !== 1 ||
    strip.removals[0].location !== L.RIGHT_ARM ||
    !strip.removals[0].axis
  )
    return;
  const mesh = stripMesh(strip.surfaces, G.Upper),
    contacts = new ShellContacts(mesh);
  const { height } = galleryBounds(strip.surfaces);
  const pair = mesh.shells
    .flatMap((s) => {
      const optic = observe(mesh, contacts, s, height);
      return optic ? [optic] : [];
    })
    .sort((a, b) => a.axis.frame.origin[0] - b.axis.frame.origin[0]);
  if (pair.length !== 2) return;
  const [a, b] = pair;
  const across = new Vector3(...b.axis.frame.origin).sub(
    new Vector3(...a.axis.frame.origin),
  );
  const forward = new Vector3(...a.axis.frame.forward),
    w = a.axis.width;
  if (
    a.lens === b.lens ||
    a.back !== b.back ||
    across.x < 2 * w ||
    across.x > 2.6 * w ||
    Math.abs(forward.dot(across)) > 0.03 * w ||
    forward.distanceTo(new Vector3(...b.axis.frame.forward)) > 0.02 ||
    Math.abs(w - b.axis.width) > 0.03 * w ||
    Math.abs(a.axis.reach - b.axis.reach) > 0.04 * w
  )
    return;
  const edits = new StripEdits(mesh);
  if (!edits.remove(pair.flatMap((p) => p.lens.triangles))) return;
  return {
    surfaces: edits.apply(strip.surfaces),
    pair: pair.map((p) => {
      const { frame } = p.axis;
      const up = across
        .clone()
        .cross(new Vector3(...frame.forward))
        .normalize();
      return {
        ...p,
        axis: { ...p.axis, frame: { ...frame, up: up.toArray() } },
      };
    }),
  };
}

/** A reduced rim can cut across the original circle between its vertices.
 * Bound the full opening from the heel out along the fitted firing ray.
 * The closest point is on an edge, at the heel or an interior intersection. */
function opening(faces: readonly Face[], axis: IBarrelAxis) {
  const { frame, reach } = axis;
  const ray = new Ray(
    new Vector3(...applyFrame(frame, [0, -reach, 0])),
    new Vector3(...frame.forward),
  );
  const point = new Vector3(),
    triangle = new Triangle();
  let radiusSq = Infinity;
  for (const [a, b, c] of faces) {
    if (ray.intersectTriangle(a, b, c, false, point)) return 0;
    triangle.set(a, b, c).closestPointToPoint(ray.origin, point);
    radiusSq = Math.min(
      radiusSq,
      point.distanceToSquared(ray.origin),
      ray.distanceSqToSegment(a, b),
      ray.distanceSqToSegment(b, c),
      ray.distanceSqToSegment(c, a),
    );
  }
  return 2 * Math.sqrt(radiusSq);
}

export function pairedForearmInserts(
  base: IArmStrips,
  input: IClusterInput,
): IArmStrips | undefined {
  const { geometry, status } = input;
  const guns = status.weapons.filter((w) => w.location === L.LEFT_ARM);
  if (
    !input.identified ||
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    !geometry.sections.includes(S.LEFT_FOREARM) ||
    !geometry.sections.includes(S.LEFT_HAND) ||
    status.issues ||
    status.weapons.length !== 3 ||
    guns.length !== 2 ||
    guns.some((w) => w.style !== 'laser.er.s2' || w.isRearMounted !== false) ||
    !status.weapons.some(
      (w) =>
        w.location === L.RIGHT_ARM &&
        w.isRearMounted === false &&
        w.style === 'pulse.s3',
    )
  )
    return;
  const high = inspect(base.high),
    low = high && inspect(base.low);
  if (!high || !low) return;
  // Validate each rail independently before computing a common safe diameter
  // for the two identical inserts on both levels.
  let width = Infinity;
  for (const [i, { axis, faces }] of high.pair.entries()) {
    const other = low.pair[i];
    if (!barrelAxesAgree(axis, other.axis)) return;
    const full = opening(faces, axis),
      coarse = opening(other.faces, axis);
    if (
      !(
        full > 0.65 * axis.width &&
        full < 0.8 * axis.width &&
        coarse > 0.8 * full &&
        coarse <= 1.05 * full
      )
    )
      return;
    width = Math.min(width, full, coarse);
  }
  const build = (source: IStripResult, level: typeof high): IStripResult => {
    const roots = level.pair.map(
      ({ axis, lens }): IRemoval => ({
        location: L.LEFT_ARM,
        rear: false,
        kind: 'shell',
        center: applyFrame(axis.frame, [0, -axis.reach, 0]),
        width,
        height: width,
        reach: axis.reach,
        axis: { ...axis, width, height: width },
        removedTriangles: lens.triangles.length,
        capTriangles: 0,
      }),
    );
    return {
      surfaces: level.surfaces,
      removals: [...source.removals, ...roots],
      warnings: [],
    };
  };
  return confirmedArmStrips(
    build(base.high, high),
    build(base.low, low),
    [2, 1],
  );
}

/** The sleeves run beside the fist and may end beyond the default wrist
 * plane. A planar cut there can cap an intact weapon. Follow the wrist
 * ball into the palm and test the complete hand and forearm separately. */
export function registerInsertWrist(
  body: IStripResult['surfaces'],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
): readonly ISectionCut[] | undefined {
  if (
    paired.length !== 3 ||
    !paired.some((r) => r.location === L.RIGHT_ARM && r.axis)
  )
    return;
  const roots = paired.filter(
    (r) =>
      r.location === L.LEFT_ARM &&
      !r.rear &&
      r.kind === 'shell' &&
      !r.capTriangles,
  );
  if (
    roots.length !== 2 ||
    roots.some(
      (r) =>
        !r.axis ||
        r.axis.frame.forward[1] < 0.99 ||
        r.axis.reach < 0.9 * r.axis.width ||
        r.axis.reach > 1.1 * r.axis.width,
    )
  )
    return;
  const one = (id: S) => {
    const matches = cuts.filter((c) => c.section === id);
    const [c] = matches;
    if (
      matches.length === 1 &&
      c.group === G.Upper &&
      c.mode === Mode.CLIP_AND_CAP &&
      c.clipBounds &&
      c.bounds &&
      c.plane.normal[1] === 1
    )
      return c;
  };
  const hand = one(S.LEFT_HAND),
    forearm = one(S.LEFT_FOREARM);
  if (!hand || !forearm) return;
  const mesh = stripMesh(body, G.Upper);
  const supports = mesh.shells.filter((s) =>
    roots.every((r) => backs(mesh, s, r)),
  );
  if (supports.length !== 1) return;
  const [cuff] = supports;
  const links = new ShellContacts(mesh);
  const neighbors = links.neighbors(cuff.id).map((id) => mesh.shells[id]);
  const rails: Shell[] = [];
  for (const { axis } of roots) {
    if (!axis) return;
    const [x, y, z] = axis.frame.origin;
    const fits = neighbors.filter(
      (s) =>
        s.lo[0] < x &&
        s.hi[0] > x &&
        s.lo[2] < z &&
        s.hi[2] > z &&
        Math.abs(s.hi[1] - y) < 0.1 * axis.width &&
        span(s, 1) > 4 * axis.width,
    );
    if (fits.length !== 1) return;
    const diameter = opening(
      barrelFaces(mesh, { kind: 'shell', shell: fits[0].id }, 1),
      axis,
    );
    if (diameter < axis.width - 1e-5 || diameter > 1.25 * axis.width) return;
    rails.push(fits[0]);
  }
  if (rails[0] === rails[1]) return;
  const front = Math.max(...roots.map((r) => r.center[1]));
  const balls = neighbors.filter(
    (s) =>
      s.lo[1] > front &&
      s.hi[1] > cuff.hi[1] &&
      links.neighbors(s.id).length === 2,
  );
  if (balls.length !== 1) return;
  const [ball] = balls;
  const palm =
    mesh.shells[links.neighbors(ball.id).find((id) => id !== cuff.id)!];
  const arm = [cuff, ball, ...rails];
  const fist = [
    ...touchingShells(
      mesh,
      mesh.shells.filter(
        (s) => s.lo[1] > front && s.hi[0] < 0 && !arm.includes(s),
      ),
      palm,
    ),
  ];
  if (fist.length !== 7 || !supportedHand(mesh, fist, arm, body, 0)) return;
  const all = [...arm, ...fist];
  const bounds = envelope(fist);
  const wrist: ISectionCut = {
    section: hand.section,
    group: G.Upper,
    mode: Mode.REMOVE_SHELLS,
    bounds,
    plane: {
      normal: hand.plane.normal,
      point: [0, (bounds.lo[1] + ball.hi[1]) / 2, 0],
    },
  };
  const elbow: ISectionCut = {
    section: forearm.section,
    group: G.Upper,
    mode: Mode.REMOVE_SHELLS,
    bounds: envelope(all),
    plane: forearm.plane,
  };
  if (
    !selectsExactly(body, mesh, wrist, fist) ||
    !selectsExactly(body, mesh, elbow, all)
  )
    return;
  return cuts.map((c) => (c === hand ? wrist : c === forearm ? elbow : c));
}
