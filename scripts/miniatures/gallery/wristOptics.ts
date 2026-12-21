/**
 * The two wrist lasers share the roll of their underslung rails. Their
 * lenses sit below and behind the front of the casting, under a closed fist.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import { applyClipAndCapCut } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IArmStrips } from './armBatteryProof';
import type { rosterStatus } from './rosters';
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
import { distance } from './seats';
import { removalShortfall } from './stripCandidates';
import {
  stripMesh,
  StripEdits,
  galleryBounds,
  type IStripMesh,
} from './stripMesh';
import {
  attachedOnlyTo,
  shellWitness,
  span,
  witnessedShell,
} from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { countOpenSeams } from './verifySeams';

const arm = L.RIGHT_ARM;
const missing = removalShortfall({ location: arm, rear: false }, 0, 2);

/** A stepped lip surrounds a convex lens. Board simplification erases
 * part of the rim, so it can corroborate a studio lens but never prove one. */
function observe(
  faces: readonly Face[],
  across: Vector3,
  detailed: boolean,
): IBarrelAxis | undefined {
  const forward = armWall(faces, (v, n) => v.y > 0.95 * n);
  if (!forward || Math.abs(across.dot(forward)) > 0.03 * across.length())
    return;
  const up = across.clone().cross(forward).normalize();
  const right = forward.clone().cross(up);
  const points = faces.flat(),
    depths = points.map((p) => forward.dot(p));
  const end = Math.max(...depths),
    length = end - Math.min(...depths);
  const station = (fraction: number, contour?: [number, number][]) =>
    section(faces, forward, end - length * fraction, right, up, contour);
  const heel = station(0.98),
    rail = station(0.01),
    contour: [number, number][] = [];
  const middle = station(0.4, contour);
  if (
    !heel ||
    !rail ||
    !middle ||
    Math.abs(heel.x - rail.x) > 0.02 * rail.width ||
    Math.abs(heel.width - heel.height) > 0.1 * heel.width ||
    Math.abs(middle.width - rail.width) > 0.05 * rail.width ||
    rail.z - heel.z < 0.8 * rail.width ||
    rail.z - heel.z > 1.2 * rail.width ||
    middle.height < 1.6 * rail.width ||
    middle.height > 2 * rail.width
  )
    return;
  // Measure only the lower shaft. The upper rail is wider and projects
  // ahead of the optic, so neither its width nor its nose is a muzzle.
  const xs = contour
    .filter(([, z]) => Math.abs(z - heel.z) < 0.36 * rail.width)
    .map(([x]) => x);
  const width = Math.max(...xs) - Math.min(...xs);
  if (
    !(
      width > 0.65 * rail.width &&
      width < 0.9 * rail.width &&
      length > 4 * width &&
      length < 6 * width
    )
  )
    return;
  const lip = Math.max(
    ...points
      .filter(
        (p) =>
          Math.abs(up.dot(p) - heel.z) < width * 0.5 &&
          Math.abs(right.dot(p) - heel.x) < width * 0.5,
      )
      .map((p) => forward.dot(p)),
  );
  if (end - lip < 0.15 * width || end - lip > 0.35 * width) return;
  const tip = forward
    .clone()
    .multiplyScalar(lip)
    .addScaledVector(up, heel.z)
    .addScaledVector(right, heel.x);
  const probe = boreProbe(
    faces,
    { forward, up, right, width, height: width },
    tip,
  );
  const center = probe(0, 0);
  if (!(center >= -0.01 * width && center < 0.1 * width)) return;
  for (const sign of [-1, 1]) {
    const circle = (t: number) => [probe(t * sign, 0), probe(0, t * sign)];
    if (detailed) {
      if (
        !circle(0.29).every(
          (d) => d > center + 0.05 * width && d < 0.2 * width,
        ) ||
        !circle(0.38).every((d) => Math.abs(d) < 0.01 * width)
      )
        return;
    } else if (!circle(0.29).every((d) => d > 0 && d < 0.2 * width)) return;
  }
  // Cut only the forward fifth of the rail, leaving its elbow attachment
  // and the wrist's existing support for the lower trim intact.
  return {
    frame: {
      origin: tip.toArray(),
      forward: forward.toArray(),
      up: up.toArray(),
      scale: 1,
    },
    width,
    height: width,
    reach: lip - end + 0.2 * length,
  };
}

type Shell = IStripMesh['shells'][number];

function inspect(source: IStripResult, detailed: boolean) {
  if (
    !source.warnings.includes(missing) ||
    source.removals.some((r) => r.location === arm)
  )
    return;
  const mesh = stripMesh(source.surfaces, G.Upper);
  const { height } = galleryBounds(source.surfaces);
  const parts = mesh.shells
    .filter(
      (s) =>
        s.lo[0] > 0.12 * height &&
        s.lo[1] > 0 &&
        s.lo[2] > 0.35 * height &&
        s.hi[2] < 0.59 * height &&
        span(s, 1) > 0.1 * height &&
        span(s, 1) > 2 * span(s, 0) &&
        span(s, 1) > 1.8 * span(s, 2),
    )
    .sort((a, b) => b.lo[0] - a.lo[0]);
  if (parts.length !== 2) return;
  const middle = (s: Shell) =>
    new Vector3(...s.lo).lerp(new Vector3(...s.hi), 0.5);
  const across = middle(parts[0]).sub(middle(parts[1]));
  const contacts = new ShellContacts(mesh);
  const [outer, inner] = parts.map((p) => contacts.neighbors(p.id));
  if (
    inner.length !== 2 ||
    outer.length > 3 ||
    inner.some((i) => !outer.includes(i))
  )
    return;
  const edits = new StripEdits(mesh),
    tails: IStripResult['surfaces'][number][] = [],
    roots: IRemoval[] = [];
  for (const part of parts) {
    const faces = barrelFaces(mesh, { kind: 'shell', shell: part.id }, 1);
    const axis = observe(faces, across, detailed);
    if (!axis) return;
    const { frame, width, height: h, reach } = axis;
    if (across.length() < width * 1.6 || across.length() > width * 2.1) return;
    const piece = new StripEdits(mesh);
    if (!piece.remove(part.triangles) || !edits.remove(part.triangles)) return;
    const sourcePiece = piece.removed(source.surfaces);
    const center = applyFrame(frame, [0, -reach, 0]);
    const cut = {
      section: S.RIGHT_FOREARM,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: center, normal: frame.forward },
    };
    const { surfaces, capTriangles, removedTriangles } = applyClipAndCapCut(
      sourcePiece,
      cut,
    );
    if (
      !capTriangles ||
      !removedTriangles ||
      countOpenSeams(sourcePiece, surfaces, [cut]) ||
      stripMesh(surfaces, G.Upper).shells.length !== 1
    )
      return;
    tails.push(...surfaces);
    roots.push({
      location: arm,
      kind: 'trim',
      rear: false,
      width,
      height: h,
      reach,
      center,
      axis,
      capTriangles,
      removedTriangles,
    });
  }
  const [a, b] = roots.map((r) => r.axis!);
  if (
    distance(a.frame.forward, b.frame.forward) > 0.01 ||
    distance(
      a.frame.origin,
      new Vector3(...b.frame.origin).add(across).toArray(),
    ) >
      0.05 * a.width ||
    Math.abs(a.width - b.width) > 0.02 * a.width
  )
    return;
  const surfaces = merge([...edits.apply(source.surfaces), ...tails]);
  const bare = stripMesh(surfaces, G.Upper);
  if (bare.shells.length !== mesh.shells.length) return;
  for (const [i, part] of parts.entries()) {
    const axis = roots[i].axis!;
    const depth = armBacking(surfaces, axis);
    if (!depth || Math.abs(depth - axis.reach) > 0.01 * axis.width) return;
    const retained = bare.shells.filter(
      (s) => s.lo[1] === part.lo[1] && s.hi[0] === part.hi[0],
    );
    const links: number[] = [];
    for (const id of contacts.neighbors(part.id)) {
      const original = witnessedShell(bare, shellWitness(mesh.shells[id]));
      if (!original) return;
      links.push(original.id);
    }
    if (retained.length !== 1 || !attachedOnlyTo(bare, retained[0], links))
      return;
  }
  const strip = {
    surfaces,
    removals: [...source.removals, ...roots],
    warnings: source.warnings.filter((w) => w !== missing),
  };
  return { strip, roots };
}

export function pairedWristOptics(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  const guns = status.weapons.filter((w) => w.location === arm);
  if (
    status.issues ||
    geometry.configuration !== C.BIPED ||
    geometry.rigid ||
    !geometry.sections.includes(S.RIGHT_FOREARM) ||
    !geometry.sections.includes(S.RIGHT_HAND) ||
    guns.length !== 2 ||
    guns.some((w) => w.style !== 'laser.er.s2' || w.isRearMounted !== false)
  )
    return;
  const a = inspect(high, true),
    b = a && inspect(low, false);
  if (!a || !b) return;
  for (const [i, r] of b.roots.entries())
    if (!pairedBarrel(r, a.roots[i])) return;
  return { high: a.strip, low: b.strip };
}
