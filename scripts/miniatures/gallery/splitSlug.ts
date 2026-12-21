/**
 * A split autocannon can share its casting with the upper arm while the
 * opposite fist hides almost the entire length of two separate sleeves.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { applyClipAndCapCut } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  type ISectionCut,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { armBacking, armWall } from './armShaft';
import {
  barrelFaces,
  boreProbe,
  section,
  type Face,
  type IBarrelAxis,
} from './barrelAxis';
import { pairedBarrel } from './barrels';
import { pairedRemovals } from './registration';
import { rosterStatus, type IGalleryRoster } from './rosters';
import { splitArmCandidate, type ISplitArmPreview } from './splitArm';
import { splitArmRack, splitRackWarning } from './splitArmRack';
import {
  galleryBounds,
  type IStripMesh,
  StripEdits,
  stripMesh,
} from './stripMesh';
import { span } from './stripShellGeometry';
import { countOpenSeams } from './verifySeams';

type Shell = IStripMesh['shells'][number];
type Mesh = IStripResult['surfaces'];

function wall(faces: readonly Face[], rising = false) {
  return armWall(
    faces,
    (v, length) => v.y > length * 0.5 && (rising ? v.z : -v.z) > length * 0.14,
  );
}

function shaft(
  faces: readonly Face[],
  forward: Vector3,
  up: Vector3,
  size: number,
  fused: boolean,
) {
  const right = forward.clone().cross(up).normalize();
  const end = faces.reduce(
    (depth, face) => Math.max(depth, ...face.map((p) => p.dot(forward))),
    -Infinity,
  );
  const slice = (d: number) => section(faces, forward, end - d, right, up);
  const middle = slice(size * (fused ? 0.075 : 0.04));
  if (!middle) return;
  const { width, height } = middle;
  if (Math.min(width, height) < Math.max(width, height) * 0.8) return;
  for (const d of [0.025, 0.08, 0.12]) {
    const s = slice(size * d);
    if (
      !s ||
      Math.hypot(s.x - middle.x, s.z - middle.z) > 0.1 * width ||
      Math.abs(s.width - width) > 0.14 * width ||
      Math.abs(s.height - height) > 0.14 * height
    )
      return;
  }
  // On the cannon the sight sits above the bore. Locate the lip ahead
  // of the sight, retaining the wider shaft dimensions for the new gun.
  const mouth = fused ? slice(size * 0.0013) : middle;
  if (!mouth) return;
  const { x, z } = mouth;
  const origin = right
    .clone()
    .multiplyScalar(x)
    .addScaledVector(forward, end)
    .addScaledVector(up, z);
  const frame = {
    origin: origin.toArray(),
    forward: forward.toArray(),
    up: up.toArray(),
    scale: 1,
  };
  const probe = boreProbe(
    faces,
    { forward, right, up, width: mouth.width, height: mouth.height },
    origin,
  );
  const floor = probe(0, 0);
  const recessed =
    Number.isFinite(floor) &&
    floor > width * 0.08 &&
    floor < width * 0.65 &&
    [-1, 1].every(
      (sign) =>
        Math.min(probe(0, sign * 0.36), probe(0, sign * 0.43)) < floor * 0.5 &&
        Math.min(probe(sign * 0.36, 0), probe(sign * 0.43, 0)) < floor * 0.5,
    );
  return {
    frame,
    width,
    height,
    recessed,
    flat: Math.abs(floor) < width * 0.02,
    slice,
    end,
  };
}

function underFist(
  mesh: IStripMesh,
  surfaces: Mesh,
  size: number,
  detailed: boolean,
) {
  const tubes = mesh.shells
    .filter(
      (s) =>
        s.hi[0] < -size * 0.2 &&
        s.lo[1] > 0 &&
        s.hi[2] < size * 0.55 &&
        span(s, 1) > size * 0.2 &&
        span(s, 1) > 4 * span(s, 0) &&
        span(s, 1) > 2 * span(s, 2),
    )
    .sort((a, b) => b.hi[0] - a.hi[0]);
  if (tubes.length !== 2) return;
  const edits = new StripEdits(mesh);
  if (!edits.remove(tubes.flatMap((s) => s.triangles))) return;
  const bare = edits.apply(surfaces);
  const middle = (s: Shell) =>
    new Vector3(...s.lo).lerp(new Vector3(...s.hi), 0.5);
  const separation = middle(tubes[0]).sub(middle(tubes[1]));
  const roots: IRemoval[] = [];
  for (const tube of tubes) {
    const faces = barrelFaces(mesh, { kind: 'shell', shell: tube.id }, 1);
    const f = wall(faces);
    if (!f) return;
    const u = separation.clone().cross(f).normalize();
    const s = shaft(faces, f, u, size, false);
    if (
      !s ||
      (!s.recessed && (detailed || !s.flat)) ||
      separation.length() < s.width * 1.4 ||
      separation.length() > s.width * 2.1
    )
      return;
    const reach = armBacking(bare, s);
    if (!reach || reach < s.width * 0.5 || reach > s.width) return;
    const { frame, width, height } = s;
    const axis = { frame, width, height, reach };
    roots.push({
      location: L.LEFT_ARM,
      kind: 'shell',
      rear: false,
      width,
      height,
      reach,
      center: applyFrame(frame, [0, -reach, 0]),
      removedTriangles: tube.triangles.length,
      capTriangles: 0,
      ...(s.recessed ? { axis } : { supportAxis: axis }),
    });
  }
  const [a, b] = roots.map((r) => r.axis ?? r.supportAxis!);
  const other = applyFrame(invertFrame(a.frame), b.frame.origin);
  if (
    Math.hypot(other[1], other[2]) > a.width * 0.1 ||
    new Vector3(...a.frame.forward).distanceTo(
      new Vector3(...b.frame.forward),
    ) > 0.01
  )
    return;
  return { bare, roots };
}

/** A trim may cross a welded arm only in its narrow neck, with the
 * receiver flare behind it. No other shell may enter the removed half. */
function cannon(mesh: IStripMesh, bare: Mesh, size: number) {
  const arms = mesh.shells.filter(
    (s) =>
      s.lo[0] > 0 &&
      s.hi[1] > size * 0.35 &&
      s.lo[2] < size * 0.35 &&
      s.hi[2] > size * 0.7,
  );
  if (arms.length !== 1) return;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: arms[0].id }, 1);
  const outer = faces.filter((face) =>
    face.some((p) => p.z < size * 0.54 && p.y > size * 0.22),
  );
  const f = wall(outer),
    up = wall(outer, true);
  if (!f || !up || Math.abs(f.dot(up)) > 0.02) return;
  const s = shaft(faces, f, up.projectOnPlane(f).normalize(), size, true);
  if (!s?.recessed) return;
  const { frame, width, height, slice } = s;
  // Find the first flared section after the straight barrel. Keep a
  // short length of neck in front of that flare for the replacement.
  let shoulder = 0;
  for (let step = 15; step <= 23; step++) {
    const depth = (size * step) / 100;
    const ring = slice(depth);
    if (!ring) return;
    if (ring.height > height * 1.25) {
      shoulder = depth;
      break;
    }
  }
  if (!shoulder) return;
  // A plane through a row of existing vertices may not close. Try only
  // adjacent stations within the verified neck, accepting a sealed cap.
  for (const offset of [0, 0.025, -0.025, 0.05, -0.05]) {
    const reach = shoulder - height * (0.3 + offset);
    const neck = slice(reach);
    if (
      !neck ||
      neck.width > width * 0.9 ||
      neck.width < width * 0.65 ||
      Math.abs(neck.height - height) > height * 0.12
    )
      return;
    const p = new Vector3();
    for (const shell of mesh.shells) {
      if (shell.id === arms[0].id) continue;
      for (const t of shell.triangles)
        for (let k = 0; k < 3; k++) {
          if (
            p.fromArray(mesh.positions, mesh.indices[t * 3 + k] * 3).dot(f) >=
            s.end - reach
          )
            return;
        }
    }
    const center = applyFrame(frame, [0, -reach, 0]);
    const cut: ISectionCut = {
      section: S.RIGHT_UPPER_ARM,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: center, normal: frame.forward },
    };
    const { surfaces, capTriangles, removedTriangles } = applyClipAndCapCut(
      bare,
      cut,
    );
    if (
      !capTriangles ||
      !removedTriangles ||
      countOpenSeams(bare, surfaces, [cut]) ||
      stripMesh(surfaces, G.Upper).shells.length !== mesh.shells.length - 2
    )
      continue;
    const contact = armBacking(surfaces, s);
    if (!contact || Math.abs(contact - reach) > width * 0.01) return;
    const root: IRemoval = {
      location: L.RIGHT_ARM,
      kind: 'trim',
      rear: false,
      center,
      width,
      height,
      reach,
      capTriangles,
      removedTriangles,
      axis: { frame, width, height, reach },
    };
    return { surfaces, root };
  }
}

function strip(surfaces: Mesh, detailed: boolean): IStripResult | undefined {
  const mesh = stripMesh(surfaces, G.Upper);
  const { height } = galleryBounds(surfaces);
  const pair = underFist(mesh, surfaces, height, detailed);
  const gun = pair && cannon(mesh, pair.bare, height);
  if (pair && gun)
    return {
      surfaces: gun.surfaces,
      removals: [...pair.roots, gun.root],
      warnings: [splitRackWarning],
    };
}

/** Board simplification can erase the small recessed lips. Check both
 * shortened sleeves against the studio bores and their exposed bases. */
function pairedSleeve(b: IRemoval, a: IRemoval) {
  const high = a.axis,
    low = b.supportAxis;
  if (!high || !low) return;
  const local = invertFrame(high.frame);
  const [x, y, z] = applyFrame(local, low.frame.origin);
  const diameter = Math.min(high.width, high.height);
  const distance = (p: readonly number[], q: readonly number[]) =>
    Math.hypot(...p.map((n, i) => n - q[i]));
  if (
    y < 0 &&
    y > -diameter * 0.2 &&
    Math.hypot(x, z) < diameter * 0.08 &&
    distance(a.center, b.center) < diameter * 0.16 &&
    distance(high.frame.forward, low.frame.forward) < 0.02 &&
    distance(high.frame.up, low.frame.up) < 0.04 &&
    Math.abs(high.width - low.width) < diameter * 0.14 &&
    Math.abs(high.height - low.height) < diameter * 0.14
  )
    return high;
}

export function pairedSplitSlug(
  studio: Mesh,
  board: Mesh,
  geometry: IGalleryGeometry,
  source: IGalleryRoster,
): ISplitArmPreview | undefined {
  if (geometry.configuration !== C.BIPED || geometry.rigid) return;
  const trial = splitArmCandidate(source, 'lb-x');
  if (trial?.location !== L.RIGHT_ARM) return;
  const { weapons } = rosterStatus(trial.roster, false);
  if (
    weapons.length !== 4 ||
    weapons.some((w) => w.isRearMounted !== false) ||
    weapons.filter(
      (w) => w.location === L.LEFT_ARM && w.style === 'ppc.light.s1',
    ).length !== 2 ||
    !weapons.some(
      (w) => w.location === L.LEFT_TORSO && w.style === 'missile.mml.s1.r5',
    )
  )
    return;
  const high = strip(studio, true);
  const low = high && strip(board, false);
  if (!high || !low) return;
  const pairs = pairedRemovals(high.removals, low.removals);
  if (pairs.size !== 3) return;
  const boardAxes = new Map<IRemoval, IBarrelAxis>();
  for (const [b, a] of pairs) {
    const axis =
      pairedBarrel(b, a) ??
      (a.location === L.LEFT_ARM ? pairedSleeve(b, a) : undefined);
    if (!axis) return;
    boardAxes.set(b, axis);
  }
  const fitted = splitArmRack(high, low) ?? { high, low };
  return { ...fitted, boardAxes, roster: trial.roster };
}
