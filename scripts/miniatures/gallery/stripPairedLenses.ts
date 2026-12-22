/**
 * Paired recessed arm lasers can hide one another's retaining lips.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICandidate, IProtrusion } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import {
  barrelAxis,
  barrelFaces,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { frontFace, supported } from './stripCandidates';
import { nestedTubes } from './stripComposite';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

/** Each lens must touch just the housing. A third physical contact on
 * the housing must join it to the larger arm, independently of the pair. */
function stack(
  mesh: IStripMesh,
  contacts: ShellContacts,
  housing: IProtrusion,
  barrels: readonly IProtrusion[],
  height: number,
) {
  const outer = mesh.shells[housing.shell];
  const inside = barrels.filter(
    (p) =>
      p.kind === 'shell' &&
      p.insert === undefined &&
      p.lo.every((v, i) => v > housing.lo[i] && p.hi[i] < housing.hi[i]),
  );
  if (inside.length !== 2 || contacts.neighbors(outer.id).length !== 3) return;
  const arm = contacts
    .neighbors(outer.id)
    .find((id) => !inside.some((p) => p.shell === id));
  if (
    arm === undefined ||
    [0, 1, 2].some((i) => span(mesh.shells[arm], i) <= span(outer, i))
  )
    return;
  const pair: ICandidate[] = [];
  for (const p of inside) {
    const lens = supported(mesh, p, 1, height, true);
    if (
      !lens ||
      lens.support !== outer.id ||
      contacts.neighbors(p.shell).length !== 1 ||
      !contacts.neighbors(p.shell).includes(outer.id) ||
      nestedTubes(mesh, lens, 1).length
    )
      return;
    const {
      width: w,
      height: h,
      center: [x, , z],
    } = lens;
    const face = frontFace(mesh, undefined, x, z, 1);
    if (
      face.shell !== lens.shell ||
      face.depth <= lens.center[1] ||
      lens.reach > w * 0.25 ||
      lens.hi[1] - lens.lo[1] < 2.4 * Math.max(w, h) ||
      outer.hi[1] - p.hi[1] > w * 0.3 ||
      Math.abs(w - h) > w * 0.3
    )
      return;
    pair.push(lens);
  }
  const [a, b] = pair.sort((p, q) => p.center[2] - q.center[2]);
  const w = a.width;
  const gap = b.center[2] - a.center[2];
  if (
    gap < 0.9 * w ||
    gap > 1.2 * w ||
    Math.abs(a.center[0] - b.center[0]) > 0.2 * w ||
    Math.abs(a.center[1] - b.center[1]) > 0.15 * w ||
    Math.abs(a.width - b.width) > 0.08 * w ||
    Math.abs(a.height - b.height) > 0.08 * w
  )
    return;
  return pair;
}

/** One side must supply two independent muzzle measurements. Check every
 * shaft against them at three depths, including reduced meshes where a
 * worn lip no longer measures. Never copy the other arm's firing angle. */
export function matchesLensShaft(
  mesh: IStripMesh,
  lens: Pick<ICandidate, 'shell' | 'lo' | 'hi' | 'center'>,
  axis: IBarrelAxis,
): boolean {
  const faces = barrelFaces(mesh, { kind: 'shell', shell: lens.shell }, 1);
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, 1, 0),
    z = new Vector3(0, 0, 1);
  const [dx, dy, dz] = axis.frame.forward;
  const length = lens.hi[1] - lens.lo[1];
  const tolerance = axis.width * 0.12;
  for (const t of [0.2, 0.5, 0.8]) {
    const contour: [number, number][] = [];
    const cut = section(faces, y, lens.lo[1] + t * length, x, z, contour);
    const d = ((t - 0.5) * length) / dy;
    if (
      !cut ||
      Math.abs(cut.width - axis.width) > tolerance ||
      Math.abs(cut.height - axis.height) > tolerance ||
      Math.abs(cut.x - lens.center[0] - dx * d) > tolerance ||
      Math.abs(cut.z - lens.center[2] - dz * d) > tolerance
    )
      return false;
    // Simplification can leave a squared-off heel. The shaft and nose
    // must still have chamfered corners rather than a rectangular section.
    if (
      t >= 0.5 &&
      contour.some(
        ([u, v]) =>
          Math.abs(u - cut.x) > 0.48 * cut.width &&
          Math.abs(v - cut.z) > 0.48 * cut.height,
      )
    )
      return false;
  }
  return true;
}

/** Front-facing arm targets only. Keep unrelated candidates subject to
 * the ordinary ambiguity and connected-support checks in strip.ts. */
export function pairedArmLenses(
  mesh: IStripMesh,
  candidates: readonly ICandidate[],
  barrels: readonly IProtrusion[],
  height: number,
  loadout: readonly IMiniatureMount[],
  accepts: (p: IProtrusion) => boolean,
): ICandidate[] | undefined {
  const anchors = candidates.filter(
    (p) =>
      p.kind === 'shell' &&
      p.support !== undefined &&
      p.insert === undefined &&
      !p.fittings &&
      p.reach <= p.width * 0.25,
  );
  if (anchors.length !== 1) return;
  const [anchor] = anchors;
  const styles = [L.LEFT_ARM, L.RIGHT_ARM].map((arm) =>
    loadout
      .filter((m) => m.location === arm && !m.isRearMounted)
      .map(weaponModuleStyle)
      .filter((s) => !!s),
  );
  const count = styles[0].length;
  if (
    count < 2 ||
    styles[1].length !== count ||
    new Set(styles.flat()).size !== 1 ||
    parseStyle(styles[0][0]).family !== 'laser'
  )
    return;
  const housing = barrels.find(
    (p) => p.shell === anchor.support && p.insert === undefined,
  );
  if (!housing || !accepts(housing)) return;
  const w = anchor.width;
  const twins = barrels.filter(
    (p) =>
      p.insert === undefined &&
      Math.abs(p.lo[0] + housing.hi[0]) < 0.15 * w &&
      Math.abs(p.hi[0] + housing.lo[0]) < 0.15 * w &&
      Math.abs(p.lo[1] - housing.lo[1]) < 0.1 * w &&
      Math.abs(p.hi[1] - housing.hi[1]) < 0.1 * w &&
      Math.abs(p.lo[2] - housing.lo[2]) < 0.65 * w &&
      Math.abs(p.hi[2] - housing.hi[2]) < 0.65 * w,
  );
  if (twins.length !== 1 || twins[0].shell === housing.shell) return;
  const contacts = new ShellContacts(mesh);
  const local = stack(mesh, contacts, housing, barrels, height);
  if (
    !local ||
    !local.every(accepts) ||
    !local.some((p) => p.shell === anchor.shell)
  )
    return;
  const mirror = stack(mesh, contacts, twins[0], barrels, height);
  if (
    !mirror ||
    local.some(
      (p, i) =>
        Math.abs(p.center[0] + mirror[i].center[0]) > 0.15 * w ||
        Math.abs(p.hi[1] - mirror[i].hi[1]) > 0.1 * w ||
        Math.abs(p.lo[1] - mirror[i].lo[1]) > 0.1 * w ||
        Math.abs(p.center[2] - mirror[i].center[2]) > 0.65 * w,
    )
  )
    return;
  const axes = [local, mirror]
    .map((pair) => pair.map((p) => barrelAxis(mesh, p, 1)))
    .find((pair): pair is IBarrelAxis[] => pair.every((a) => !!a));
  if (
    !axes ||
    Math.hypot(
      ...axes[0].frame.forward.map((v, i) => v - axes[1].frame.forward[i]),
    ) > 0.04 ||
    ![...local, ...mirror].every((p, i) =>
      matchesLensShaft(mesh, p, axes[i % 2]),
    )
  )
    return;
  const others = candidates.filter(
    (p) => p !== anchor && p.shell !== housing.shell,
  );
  if (
    others.length + 2 > count ||
    candidates.some(
      (p) =>
        p.shell === housing.shell &&
        (p.kind !== 'shell' ||
          p.support !== anchor.shell ||
          p.insert !== undefined ||
          p.fittings ||
          barrelAxis(mesh, p, 1)),
    )
  )
    return;
  if (count === 3)
    return [
      ...others,
      ...local.map((p) => ({ ...p, stackedLens: true as const })),
    ];
  return [...others, ...local];
}
