/**
 * Two knurled sleeves are welded to each other and the side of a closed
 * fist. A horizontal scan sees one casting. Find the recessed bores in
 * planes across the shafts, then use their separation to recover roll.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { applyClipAndCapCut } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { connectedVertices } from '../articulation';
import { confirmedArmStrips, type IArmStrips } from './armBatteryProof';
import { armBacking, armWall } from './armShaft';
import { boreProbe, roundRing, type Face } from './barrelAxis';
import { fitGalleryCuts, refineGalleryCuts, type galleryCutPlan } from './cuts';
import { removalShortfall } from './stripCandidates';
import { galleryBounds, stripMesh } from './stripMesh';
import { wellGraph } from './stripWells';
import { countOpenSeams } from './verifySeams';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

const target = { location: L.LEFT_ARM, rear: false };
const missing = removalShortfall(target, 0, 2);
type Plan = ReturnType<typeof galleryCutPlan>;

function wristBores(faces: Face[], height: number, reference?: Vector3) {
  const wall = armWall(
    faces,
    (v, length) => v.y > 0.9 * length && length > 0.002 * height,
  );
  if (!wall || (reference && reference.distanceTo(wall) > 0.02)) return;
  // The coarse shaft can lose longitudinal edges. Its surviving transverse
  // rings must still be flat and circular on the detailed print's axis.
  const forward = reference ?? wall;
  const vertical = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const lateral = forward.clone().cross(vertical);
  const points = [...new Set(faces.flat())]
    .filter((p) => p.x < -0.39 * height)
    .map((p) => new Vector3(p.dot(lateral), p.dot(forward), p.dot(vertical)))
    .sort((a, b) => b.y - a.y);
  const rows: Vector3[][] = [];
  for (const p of points) {
    const last = rows.at(-1);
    if (!last || last[0].y - p.y > 0.00004 * height) rows.push([p]);
    else last.push(p);
  }
  const rims = [];
  for (const row of rows) {
    if (row.length < (reference ? 4 : 12)) continue;
    const ring = roundRing(row, Math.PI * 0.9);
    if (!ring || ring.radius < 0.018 * height || ring.radius > 0.03 * height)
      continue;
    const { radius, x, z } = ring;
    const front = points.find((p) => ring.distance(p) < 0.68 * radius)?.y;
    if (
      front === undefined ||
      front - row[0].y < 0.86 * radius ||
      front - row[0].y > 0.95 * radius
    )
      continue;
    const tip = forward
      .clone()
      .multiplyScalar(front)
      .addScaledVector(lateral, x)
      .addScaledVector(vertical, z);
    const probe = boreProbe(
      faces,
      {
        forward,
        up: vertical,
        right: lateral,
        width: 2 * radius,
        height: 2 * radius,
      },
      tip,
    );
    const depth = probe(0, 0);
    if (!(depth > 1.7 * radius && depth < 1.9 * radius)) return;
    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI) / 6;
      const rim = probe(0.33 * Math.cos(angle), 0.33 * Math.sin(angle));
      if (!(Math.abs(rim) < (reference ? 0.09 : 0.001) * radius)) return;
    }
    rims.push({ tip, radius });
  }
  if (rims.length !== 2) return;
  const [a, b] = rims.sort((a, b) => b.tip.z - a.tip.z);
  const radius = (a.radius + b.radius) / 2;
  const across = a.tip.clone().sub(b.tip);
  if (
    Math.abs(across.dot(forward)) > 0.03 * radius ||
    Math.abs(a.radius - b.radius) > 0.01 * radius
  )
    return;
  const spacing = across.projectOnPlane(forward).length();
  const up = across.normalize();
  if (spacing < 1.6 * radius || spacing > 1.8 * radius || up.z < 0.85) return;
  const mid = a.tip.clone().lerp(b.tip, 0.5);
  return { rims, radius, mid, forward, up, spacing };
}

function expose(source: IStripResult, reference?: Vector3) {
  const other = source.removals.filter((r) => r.location === L.RIGHT_ARM);
  if (
    !source.warnings.includes(missing) ||
    source.removals.some((r) => r.location === L.LEFT_ARM) ||
    other.length !== 1 ||
    other[0].kind !== 'trim' ||
    other[0].rear ||
    !other[0].axis
  )
    return;
  const { height } = galleryBounds(source.surfaces);
  const mesh = stripMesh(source.surfaces, G.Upper);
  const carriers = mesh.shells.filter(
    (s) => s.lo[0] < -0.4 * height && s.hi[0] > 0.4 * height,
  );
  if (carriers.length !== 1) return;
  const [carrier] = carriers;
  const { points } = wellGraph(mesh);
  const triangle = (t: number): Face => [
    points[mesh.indices[3 * t]],
    points[mesh.indices[3 * t + 1]],
    points[mesh.indices[3 * t + 2]],
  ];
  const faces = carrier.triangles
    .filter((t) => mesh.materialByTriangle[t] === M.Weapon)
    .map(triangle)
    .filter((face) =>
      face.every(
        (p) =>
          p.x < -0.38 * height && p.z < 0.65 * height && p.y > 0.22 * height,
      ),
    );
  const fit = wristBores(faces, height, reference);
  if (!fit) return;
  const { rims, mid, forward, up, radius, spacing } = fit;
  // Land between two bands of knurling. Clip along the rolled inner edge
  // of the sleeves to leave the palm and the backs of both cylinders.
  const right = forward.clone().cross(up);
  const point = mid.clone().addScaledVector(right, 0.86 * radius);
  const y = mid.y - 2.5 * radius;
  const lo = [carrier.lo[0] - radius, y, mid.z - 4 * radius] as const;
  const hi = [
    mid.x + 4 * radius,
    carrier.hi[1] + radius,
    mid.z + 5 * radius,
  ] as const;
  for (const t of mesh.protectedFaces) {
    const face = triangle(t);
    if (
      [0, 1, 2].every(
        (k) =>
          face.some((p) => p.getComponent(k) >= lo[k]) &&
          face.some((p) => p.getComponent(k) <= hi[k]),
      )
    )
      return;
  }
  // Isolated ribs of the welded sleeves can be separate shells. A different
  // paint, an incomplete rib or any additional shell outside the cut is unsafe.
  const ribs = mesh.shells.filter(
    (s) =>
      s !== carrier && s.lo.every((v, k) => v <= hi[k] && s.hi[k] >= lo[k]),
  );
  if (
    ribs.some((s) =>
      s.triangles.some(
        (t) =>
          mesh.materialByTriangle[t] !== M.Weapon ||
          triangle(t).some((p) => p.y < y || right.dot(p) > right.dot(point)),
      ),
    )
  )
    return;
  const cuts: ISectionCut[] = [];
  const roots: IRemoval[] = [];
  let surfaces = source.surfaces;
  const split = mid.z + 0.45 * radius;
  // The artist knurling overlaps. Keep a tenth of the measured separation
  // clear so two independent housings can rotate with the same wrist.
  const width = 0.9 * spacing;
  for (const [i, { tip }] of rims.entries()) {
    const cut: ISectionCut = {
      section: S.LEFT_FOREARM,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      clipBounds: true,
      plane: {
        point: point.toArray(),
        normal: right.clone().negate().toArray(),
      },
      bounds:
        i === 0
          ? { lo: [lo[0], y, split], hi }
          : { lo, hi: [hi[0], hi[1], split] },
    };
    const result = applyClipAndCapCut(surfaces, cut);
    if (!result.capTriangles || !result.removedTriangles) return;
    cuts.push(cut);
    surfaces = result.surfaces;
    const reach = (tip.y - y) / forward.y;
    const frame = {
      origin: tip.toArray(),
      forward: forward.toArray(),
      up: up.toArray(),
      scale: 1,
    };
    roots.push({
      ...target,
      kind: 'trim',
      width,
      height: width,
      reach: tip.y - y,
      center: tip.clone().addScaledVector(forward, -reach).toArray(),
      axis: { frame, width, height: width, reach },
      capTriangles: result.capTriangles,
      removedTriangles: result.removedTriangles,
    });
  }
  if (countOpenSeams(source.surfaces, surfaces, cuts)) return;
  const bare = stripMesh(surfaces, G.Upper);
  if (bare.shells.length !== mesh.shells.length - ribs.length) return;
  for (const r of roots) {
    const depth = armBacking(surfaces, r.axis!);
    if (!depth || Math.abs(depth - r.axis!.reach) > 0.01 * width) return;
  }
  const strip = {
    ...source,
    surfaces,
    removals: [...source.removals, ...roots],
    warnings: source.warnings.filter((w) => w !== missing),
  };
  return { strip, forward, radius, y, bare, original: source.surfaces };
}

/** A hanging-arm plane would take the lower gun with half the fingers.
 * Follow the fist forward of the caps, then its connected arm up to the
 * elbow plane. The bent joint reaches farther inward than the fingers. */
function wristPlan(
  { strip, y, radius, bare, original }: NonNullable<ReturnType<typeof expose>>,
  geometry: IGalleryGeometry,
) {
  const { surfaces } = strip;
  // The new wrist seams must not shift the shoulder. Start with the
  // original joint locations and test the planes on the capped body.
  const seed = fitGalleryCuts(original, geometry);
  const fitted = refineGalleryCuts(surfaces, geometry, seed);
  const forearm = fitted.find((c) => c.section === S.LEFT_FOREARM);
  const hand = fitted.find((c) => c.section === S.LEFT_HAND);
  if (
    !forearm?.bounds ||
    !hand?.bounds ||
    forearm.plane.normal[2] !== -1 ||
    !forearm.clipBounds ||
    !hand.clipBounds
  )
    return;
  const front = y + 0.025 * radius;
  const { positions } = bare;
  const count = positions.length / 3;
  const below = (i: number) => positions[3 * i + 2] < forearm.plane.point[2];
  const root = connectedVertices(count, bare.indices, below);
  const digits = new Set<number>();
  let finger = -Infinity;
  for (let i = 0; i < count; i++) {
    if (positions[3 * i] < 0 && positions[3 * i + 1] > front && below(i)) {
      digits.add(root(i));
      finger = Math.max(finger, positions[3 * i]);
    }
  }
  let elbow = finger;
  for (let i = 0; i < count; i++)
    if (below(i) && digits.has(root(i)))
      elbow = Math.max(elbow, positions[3 * i]);
  const shoulder = forearm.bounds.hi[0];
  if (
    !(
      finger < shoulder &&
      elbow > shoulder &&
      elbow + 0.1 * radius < shoulder + radius
    )
  )
    return;
  const check = createSectionGeometryCheck(surfaces);
  const refined = fitted.map((cut): ISectionCut => {
    if (cut !== hand && cut !== forearm) return cut;
    const { lo, hi } = cut.bounds!;
    const limit = (cut === hand ? finger : elbow) + 0.1 * radius;
    const plane =
      cut === hand
        ? { point: [limit, front, 0] as const, normal: [0, 1, 0] as const }
        : cut.plane;
    return { ...cut, plane, bounds: { lo, hi: [limit, hi[1], hi[2]] } };
  });
  for (const cut of refined) {
    if (
      cut.section !== S.LEFT_HAND &&
      cut.section !== S.LEFT_FOREARM &&
      cut.section !== S.LEFT_UPPER_ARM
    )
      continue;
    if (
      check(cut).length ||
      !closedCascade(surfaces, refined, cut, geometry.configuration)
    )
      return;
  }
  return { seed, refined };
}

export function pairedWristMachineGuns(
  { high, low }: IArmStrips,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): (IArmStrips & { studio: Plan; board: Plan }) | undefined {
  const left = status.weapons.filter((w) => w.location === L.LEFT_ARM);
  const right = status.weapons.filter((w) => w.location === L.RIGHT_ARM);
  if (
    status.issues ||
    geometry.configuration !== C.BIPED ||
    geometry.rigid ||
    !geometry.sections.includes(S.LEFT_HAND) ||
    !geometry.sections.includes(S.LEFT_FOREARM) ||
    left.length !== 2 ||
    left.some(
      (w) => w.style !== 'machine-gun.s1' || w.isRearMounted !== false,
    ) ||
    right.length !== 1 ||
    right[0].style !== 'laser.s3' ||
    right[0].isRearMounted !== false
  )
    return;
  const a = expose(high);
  const b = a && expose(low, a.forward);
  if (!a || !b || !confirmedArmStrips(a.strip, b.strip, [2, 1])) return;
  const studio = wristPlan(a, geometry);
  const board = studio && wristPlan(b, geometry);
  if (studio && board) return { high: a.strip, low: b.strip, studio, board };
}
