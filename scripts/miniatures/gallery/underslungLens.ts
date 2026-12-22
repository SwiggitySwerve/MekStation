/**
 * A short optical insert can sit below a cannon on a projecting brace.
 * The low-detail mesh can expose that brace as a false independent gun.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { supportedArmRoots, type IArmStrips } from './armBatteryProof';
import {
  barrelFaces,
  boreProbe,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { pairedBarrel } from './barrels';
import { trimLaserSleeve } from './forearmLaser';
import { pairedRemovals } from './registration';
import { frontFace, removalShortfall } from './stripCandidates';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import { shellWitness, span, witnessedShell } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];
const arm = L.LEFT_ARM;
const warning = removalShortfall({ location: arm, rear: false }, 1, 2);

/** Replay only the paired removals. First reproduce the whole coarse
 * edit and identify the unpaired shell by its own shape and tip. */
function restoreBrace(
  original: IStripResult['surfaces'],
  strip: IStripResult,
  extra: IRemoval,
) {
  if (
    extra.location !== arm ||
    extra.rear ||
    extra.kind !== 'shell' ||
    extra.axis ||
    extra.openings ||
    !extra.reach
  )
    return;
  const source = stripMesh(original, G.Upper),
    bare = stripMesh(strip.surfaces, G.Upper);
  const lost = source.shells.filter(
    (s) => !witnessedShell(bare, shellWitness(s)),
  );
  if (lost.length !== strip.removals.length) return;
  const [x, y, z] = extra.center;
  const matches = lost.filter(
    (s) =>
      s.triangles.length === extra.removedTriangles &&
      Math.hypot(
        (s.hi[0] + s.lo[0]) / 2 - x,
        (s.hi[2] + s.lo[2]) / 2 - z,
        span(s, 0) - extra.width,
        span(s, 2) - extra.height,
        s.hi[1] - y - extra.reach!,
      ) <
        extra.width * 0.001,
  );
  if (matches.length !== 1) return;
  const [brace] = matches;
  const edits = new StripEdits(source);
  if (
    !edits.remove(lost.filter((s) => s !== brace).flatMap((s) => s.triangles))
  )
    return;
  const surfaces = edits.apply(original);
  if (
    !edits.remove(brace.triangles) ||
    surfaceDigest(edits.apply(original)) !== surfaceDigest(strip.surfaces)
  )
    return;
  return { surfaces, brace };
}

/** Require a coaxial shaft and the raised center, annular groove and
 * outer rim of a lens on every side. A flat plate fails this test. */
function optic(mesh: IStripMesh, s: Shell, cannon: IRemoval) {
  const width = span(s, 0),
    height = span(s, 2);
  const x = (s.lo[0] + s.hi[0]) / 2,
    z = (s.lo[2] + s.hi[2]) / 2,
    tip = s.hi[1];
  const [cx, cy, cz] = cannon.center;
  if (
    !(
      width > 0 &&
      width < cannon.width * 0.65 &&
      Math.abs(width - height) < width * 0.005 &&
      span(s, 1) > width * 3 &&
      span(s, 1) < width * 5 &&
      Math.abs(cx - x) < 0.2 * width &&
      cz - z > 2 * width &&
      cz - z < 3 * width &&
      cy - tip > 2 * width &&
      cy - tip < 4 * width
    )
  )
    return;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: s.id }, 1);
  const right = new Vector3(1, 0, 0),
    forward = new Vector3(0, 1, 0),
    up = new Vector3(0, 0, 1);
  for (const d of [0.4, 1, 2]) {
    const ring = section(faces, forward, tip - d * width, right, up);
    if (
      !ring ||
      Math.hypot(
        ring.x - x,
        ring.z - z,
        ring.width - width,
        ring.height - height,
      ) >
        0.06 * width
    )
      return;
  }
  const origin = new Vector3(x, tip, z);
  const probe = boreProbe(faces, { width, height, right, forward, up }, origin);
  const center = probe(0, 0);
  if (
    Math.abs(center) > 0.05 * width ||
    frontFace(mesh, undefined, x, z, 1).shell !== s.id
  )
    return;
  for (const [u, v] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ]) {
    const groove = probe(0.27 * u, 0.27 * v),
      rim = probe(0.4 * u, 0.4 * v);
    if (
      !(
        groove > center + 0.04 * width &&
        groove > rim + 0.05 * width &&
        groove < 0.2 * width &&
        Math.abs(rim) < 0.025 * width
      )
    )
      return;
  }
  const contacts = new ShellContacts(mesh);
  const neighbors = contacts.neighbors(s.id).map((id) => mesh.shells[id]);
  if (neighbors.length !== 2) return;
  const brace = neighbors.find(
    (b) =>
      b.lo[0] < s.lo[0] &&
      b.hi[0] > s.hi[0] &&
      b.lo[2] > z &&
      b.hi[2] > s.hi[2] &&
      b.lo[1] > s.lo[1] &&
      tip - b.hi[1] > 0.1 * width &&
      tip - b.hi[1] < 0.3 * width,
  );
  const housing = neighbors.find((b) => b.hi[1] >= cy && b.lo[1] < s.lo[1]);
  if (!brace || !housing || !contacts.neighbors(brace.id).includes(housing.id))
    return;
  // Seat just behind the brace lip, inside the closed shaft and before
  // the optical recess. Only the exposed tip and bevel are trimmed.
  const axis: IBarrelAxis = {
    width,
    height,
    reach: tip - brace.hi[1] + width / 16,
    frame: {
      origin: origin.toArray(),
      forward: forward.toArray(),
      up: up.toArray(),
      scale: 1,
    },
  };
  return { s, axis, brace };
}

function observe(
  surfaces: IStripResult['surfaces'],
  removals: readonly IRemoval[],
  restored?: Shell,
) {
  const guns = removals.filter((r) => r.location === arm);
  const [cannon] = guns;
  if (
    guns.length !== 1 ||
    !cannon.axis ||
    cannon.rear ||
    cannon.kind !== 'shell'
  )
    return;
  const mesh = stripMesh(surfaces, G.Upper);
  const found = mesh.shells.flatMap((s) => {
    const fit = optic(mesh, s, cannon);
    return fit ? [fit] : [];
  });
  if (found.length !== 1) return;
  const [{ s, axis, brace }] = found;
  if (restored && witnessedShell(mesh, shellWitness(restored)) !== brace)
    return;
  const fit = trimLaserSleeve(mesh, surfaces, arm, s, axis);
  if (!fit) return;
  const result = {
    surfaces: fit.body,
    removals: [...removals, fit.root],
    warnings: [],
  };
  if (supportedArmRoots(result, [2, 2])) return { result, root: fit.root };
}

export function pairedUnderslungLens(
  { high, low }: IArmStrips,
  board: IStripResult['surfaces'],
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  if (
    geometry.configuration !== C.BIPED ||
    geometry.rigid ||
    status.issues ||
    status.requested !== 4 ||
    high.warnings.length !== 1 ||
    high.warnings[0] !== warning ||
    low.warnings.length ||
    high.removals.length !== 3 ||
    low.removals.length !== 4
  )
    return;
  const guns = status.weapons.filter((w) => w.location === arm);
  if (
    guns.length !== 2 ||
    guns[0].style !== 'autocannon.lb-x.s3.r20' ||
    guns[1].style !== 'laser.er.s2' ||
    status.weapons.some(
      (w) =>
        w.isRearMounted !== false ||
        (w.location !== arm && w.location !== L.RIGHT_ARM),
    )
  )
    return;
  const pairs = pairedRemovals(high.removals, low.removals);
  if (pairs.size !== 3) return;
  const extra = low.removals.find((r) => !pairs.has(r))!;
  const studio = observe(high.surfaces, high.removals);
  const restored = studio && restoreBrace(board, low, extra);
  if (!studio || !restored) return;
  const coarse = observe(
    restored.surfaces,
    low.removals.filter((r) => r !== extra),
    restored.brace,
  );
  if (coarse && pairedBarrel(coarse.root, studio.root))
    return { high: studio.result, low: coarse.result };
}
