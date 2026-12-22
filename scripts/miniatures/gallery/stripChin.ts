/**
 * Separate head weapons from nearby torso hardware using the cockpit shell.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICandidate, IProtrusion } from './stripCandidates';
import type { galleryEyes, IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { crosses } from '../mounts/checks';
import { barrelAxis } from './barrelAxis';
import {
  barrelInsert,
  barrelShape,
  frontFace,
  supported,
} from './stripCandidates';
import { housedBarrels } from './stripCluster';
import { nestedTubes } from './stripComposite';
import { attachedOnlyTo, shellTree, span } from './stripShellGeometry';

type Eye = ReturnType<typeof galleryEyes>['eye'];

export function acrossVisor(eye: Eye, left: number, right: number): boolean {
  const middle = (eye.lo[0] + eye.hi[0]) / 2;
  return (
    eye.has &&
    left >= eye.lo[0] &&
    right <= eye.hi[0] &&
    left < middle &&
    right > middle
  );
}

/** Only extend the nose directly below the measured glass. */
export function underVisor(
  eye: Eye,
  height: number,
  left: number,
  right: number,
  z: number,
): boolean {
  return (
    acrossVisor(eye, left, right) &&
    z < eye.lo[2] &&
    eye.lo[2] - z <= height * 0.15
  );
}

/** Use the extended region only for a single front head gun with no
 * competing chest weapon. The visor-bearing shell must support both
 * parts of the same measured bore. This rules out separate torso details. */
export function chinBarrel(
  mesh: IStripMesh,
  eye: Eye,
  height: number,
): ICandidate | undefined {
  if (!eye.has) return;
  let result: ICandidate | undefined;
  for (const sleeve of mesh.shells) {
    const { id, lo, hi } = sleeve;
    const piece: IProtrusion = { kind: 'shell', shell: id, lo, hi };
    if (
      !underVisor(eye, height, lo[0], hi[0], (lo[2] + hi[2]) / 2) ||
      hi[2] >= eye.lo[2] ||
      hi[1] <= eye.hi[1] ||
      !barrelShape(piece, height)
    )
      continue;
    // A convex lens can protrude through the retaining lip by a fraction
    // of a percent after simplification. Keep the other five bounds exact.
    const allowance = Math.min(span(sleeve, 0), span(sleeve, 2)) * 0.001;
    const insert = barrelInsert(mesh, piece, 1, allowance);
    if (insert === undefined) continue;
    const gun = supported(mesh, { ...piece, insert }, 1, height);
    if (gun?.support === undefined || gun.center[1] <= eye.lo[1]) continue;
    const backing = mesh.shells[gun.support];
    if (!backing.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye))
      continue;
    const liner = mesh.shells[insert];
    if (
      result ||
      liner.triangles.some((t) => mesh.protectedFaces.has(t)) ||
      !barrelAxis(mesh, gun, 1) ||
      !attachedOnlyTo(mesh, sleeve, [insert, backing.id]) ||
      !attachedOnlyTo(mesh, liner, [id, backing.id])
    )
      return;
    result = gun;
  }
  return result;
}

/** A long chest gun can project into the head search while a flush
 * forehead lens sits in sloped armor above it. Only recover the lens
 * after the same lower gun was actually removed from the chest. */
export function foreheadLens(
  mesh: IStripMesh,
  eye: Eye,
  height: number,
  claimed: ICandidate,
  barrels: readonly IProtrusion[],
  removals: readonly IRemoval[],
): ICandidate | undefined {
  const chest = removals.filter(
    (r) => !r.rear && r.location === L.CENTER_TORSO,
  );
  if (
    chest.length !== 1 ||
    !chest[0].axis ||
    chest[0].kind !== 'shell' ||
    claimed.kind !== 'shell' ||
    claimed.support === undefined ||
    !claimed.center.every((v, i) => v === chest[0].center[i]) ||
    claimed.hi[2] >= eye.lo[2] ||
    !underVisor(eye, height, claimed.lo[0], claimed.hi[0], claimed.center[2]) ||
    claimed.reach < 2 * Math.max(claimed.width, claimed.height)
  )
    return;
  const backing = mesh.shells[claimed.support];
  if (!backing.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye))
    return;
  const other = barrels.filter((p) => p.shell !== claimed.shell);
  if (other.length !== 1) return;
  const [piece] = other;
  const { lo, hi } = piece;
  if (
    piece.kind !== 'shell' ||
    piece.insert !== undefined ||
    lo[0] < eye.lo[0] ||
    hi[0] > eye.hi[0] ||
    lo[2] <= eye.hi[2] ||
    hi[1] < eye.lo[1] ||
    hi[1] > eye.hi[1]
  )
    return;
  // A sloped surface changes depth around the lip. Require the complete
  // support ring and a visible aperture instead of a flat support plane.
  const lens = supported(mesh, piece, 1, height, true);
  if (!lens || lens.support !== backing.id) return;
  const { width: w, height: h } = lens;
  const size = Math.max(w, h);
  if (
    Math.min(w, h) < size * 0.9 ||
    size > height * 0.06 ||
    hi[1] - lo[1] < size * 2.5 ||
    lens.reach >= size * 0.5 ||
    !barrelAxis(mesh, lens, 1) ||
    nestedTubes(mesh, lens, 1).length ||
    !visibleLens(mesh, lens, backing.id)
  )
    return;
  return lens;
}

/** Check the whole aperture from the front. A lone lens must also
 * establish its rim. Touching pairs establish the housing by contact. */
export function visibleLens(
  mesh: IStripMesh,
  lens: ICandidate,
  rimShell?: number,
  radii: readonly number[] = [0.2],
  rimRadius = 0.65,
): boolean {
  const {
    width: w,
    height: h,
    center: [x, y, z],
  } = lens;
  const size = Math.max(w, h);
  if (frontFace(mesh, undefined, x, z, 1).shell !== lens.shell) return false;
  for (let i = 0; i < 8; i++) {
    const dx = w * Math.cos((i * Math.PI) / 4),
      dz = h * Math.sin((i * Math.PI) / 4);
    for (const radius of radii) {
      const face = frontFace(
        mesh,
        undefined,
        x + dx * radius,
        z + dz * radius,
        1,
      );
      if (
        face.shell !== lens.shell ||
        lens.hi[1] - face.depth > size * (rimShell === undefined ? 0.2 : 0.15)
      )
        return false;
    }
    if (rimShell !== undefined) {
      const rim = frontFace(
        mesh,
        undefined,
        x + dx * rimRadius,
        z + dz * rimRadius,
        1,
      );
      if (rim.shell !== rimShell || Math.abs(rim.depth - y) > size * 0.8)
        return false;
    }
  }
  return true;
}

/** A chin gun and the armor plate under it can occupy both projected
 * chest slots. Only displace this apparent pair if the lower piece wraps
 * the measured muzzle and has no bore of its own. Leave the gun to the
 * head search and the plate on the body, even if the true pair is hidden. */
export function overheadPair(
  mesh: IStripMesh,
  eye: Eye,
  height: number,
  candidates: readonly ICandidate[],
  barrels: readonly IProtrusion[],
  loadout: readonly IMiniatureMount[],
): ICandidate[] | undefined {
  if (
    !eye.has ||
    candidates.length !== 2 ||
    candidates.some((c) => c.kind !== 'shell' || c.insert !== undefined)
  )
    return;
  const [plate, gun] = [...candidates].sort(
    (a, b) => a.center[2] - b.center[2],
  );
  if (
    plate.support === undefined ||
    gun.hi[2] >= eye.lo[2] ||
    gun.center[1] <= eye.hi[1] ||
    !underVisor(eye, height, gun.lo[0], gun.hi[0], gun.center[2]) ||
    plate.lo[0] >= gun.lo[0] ||
    plate.hi[0] <= gun.hi[0] ||
    plate.hi[2] <= gun.lo[2] ||
    plate.hi[2] >= gun.center[2] ||
    plate.hi[1] <= gun.center[1] ||
    plate.hi[1] >= gun.hi[1] ||
    !mesh.shells[plate.support].triangles.some(
      (t) => mesh.materialByTriangle[t] === M.Eye,
    ) ||
    !barrelAxis(mesh, gun, 1) ||
    barrelAxis(mesh, plate, 1) ||
    !crosses(shellTree(mesh, plate.shell), shellTree(mesh, gun.shell))
  )
    return;
  const styles = loadout
    .filter((m) => m.location === L.CENTER_TORSO && !m.isRearMounted)
    .map(weaponModuleStyle)
    .filter(Boolean);
  if (styles.length !== 2 || styles[0] !== styles[1]) return [];

  // The housing sits behind the glass, but its apertures face forward.
  // Require a single housing, exactly two mutually attached, parallel
  // bores and a clear line of sight to the center of each aperture.
  const above = (p: Pick<IProtrusion, 'lo' | 'hi'>) =>
    p.lo[2] > eye.hi[2] &&
    p.hi[1] < eye.lo[1] &&
    p.lo[0] >= eye.lo[0] &&
    p.hi[0] <= eye.hi[0];
  const housings = mesh.shells.filter(
    (s) =>
      above(s) &&
      span(s, 0) > 1.5 * span(s, 2) &&
      s.lo[0] < gun.center[0] &&
      s.hi[0] > gun.center[0] &&
      !s.triangles.some((t) => mesh.protectedFaces.has(t)),
  );
  if (housings.length !== 1) return [];
  const shell = housings[0].id;
  const alternatives = barrels.filter((p) => p.shell !== shell && above(p));
  if (alternatives.length !== 2) return [];
  const pair = housedBarrels(
    mesh,
    { shell, support: plate.support },
    alternatives,
    2,
    1,
    height,
  );
  if (!pair) return [];
  const [a, b] = pair;
  const tolerance = 0.05 * Math.min(a.width, b.width);
  if (
    Math.abs(a.width - b.width) > tolerance ||
    Math.abs(a.height - b.height) > tolerance ||
    Math.abs(a.hi[1] - b.hi[1]) > tolerance ||
    Math.abs(a.center[2] - b.center[2]) > tolerance ||
    pair.some((tube) => !visibleLens(mesh, tube))
  )
    return [];
  return pair;
}
