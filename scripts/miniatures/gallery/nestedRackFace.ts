/**
 * A recessed launcher may be modeled twice, once in a separate tube bank
 * and again in the surrounding casting. Both layers must lose their wells.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Ray, Vector3 } from 'three';

import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';

import type { IStripMesh, StripEdits } from './stripMesh';
import type { IRemoval } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError } from '../mounts/trimTypes';
import { barrelFaces, firstHit } from './barrelAxis';
import { launcherOutline, type ILauncherOutline } from './launcherOutline';
import { plateRoll } from './pods';
import { distance } from './seats';
import { launcherPositions } from './stripLaunchers';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];
interface ILayer {
  shell: Shell;
  lip: ILauncherOutline;
}
interface IBank {
  inner: ILayer;
  outer: ILayer;
  face: ILauncherOutline;
  diameter: number;
}

function agrees(a: ILauncherOutline, b: ILauncherOutline) {
  const tolerance = Math.min(a.width, a.height) * 0.01;
  return (
    distance(a.frame.origin, b.frame.origin) < tolerance &&
    distance(a.frame.forward, b.frame.forward) < 0.01 &&
    distance(a.frame.up, b.frame.up) < 0.01 &&
    Math.abs(a.width - b.width) < tolerance &&
    Math.abs(a.height - b.height) < tolerance
  );
}

/** Cast along the printed incline. A blank board cap, or a matching
 * rectangle with different wells, cannot corroborate the studio pattern. */
function recessed(mesh: IStripMesh, layer: ILayer, face: ILauncherOutline) {
  const { frame } = layer.lip;
  const forward = new Vector3(...frame.forward);
  const depth = forward.dot(new Vector3(...frame.origin));
  const ray = new Ray(new Vector3(), forward.clone().negate());
  const faces = barrelFaces(mesh, { kind: 'shell', shell: layer.shell.id }, 1);
  return face.wells!.every(({ x, z, radius }) => {
    ray.origin.fromArray(applyFrame(face.frame, [x, 0, z]));
    ray.origin.addScaledVector(
      forward,
      depth - forward.dot(ray.origin) + radius,
    );
    const recess = firstHit(ray, faces) - radius;
    return recess > radius * 0.05 && recess < radius * 1.3;
  });
}

/** A tab over the center of the lip sits between the printed wells.
 * Measure it in the inclined face plane, including its rear foot. The
 * backing must overlap that foot by at least the inset of the inner bank. */
function retainingTab(
  mesh: IStripMesh,
  neighbors: readonly number[],
  face: ILauncherOutline,
  inset: number,
) {
  const [x, , z] = face.frame.origin;
  const tabs = neighbors
    .map((id) => mesh.shells[id])
    .filter((s) => s.lo[0] < x && s.hi[0] > x && s.lo[2] > z);
  if (!tabs.length) return {};
  if (tabs.length !== 1) return;
  const local = invertFrame(face.frame);
  const roll = plateRoll(face.outline);
  const height = (u: number, v: number) =>
    v * Math.cos(roll) - u * Math.sin(roll);
  const points = launcherPositions(mesh, tabs[0].id);
  const box = new Box3();
  const p = new Vector3();
  for (let i = 0; i < points.length; i += 3) {
    const [u, y, v] = applyFrame(local, [
      points[i],
      points[i + 1],
      points[i + 2],
    ]);
    box.expandByPoint(p.set(u, y, height(u, v)));
  }
  const { min, max } = box;
  const top = Math.max(...face.outline.map(([u, v]) => height(u, v)));
  if (min.y >= inset || max.y <= 0 || min.z >= top || max.z <= top) return;
  return {
    replacementTopInset: top - min.z,
    shieldClearance: inset - min.y,
  };
}

export function measureNestedBank(
  mesh: IStripMesh,
  arm: IRemoval,
  eye: number,
  count: number,
  studio?: IBank,
): IBank | undefined {
  const sign = Math.sign(arm.center[0]);
  const housings = mesh.shells.filter(
    (s) =>
      [s.lo[0], s.hi[0]].every((x) => sign * x > (sign * arm.center[0]) / 2) &&
      s.lo[2] < eye &&
      s.hi[2] > eye &&
      s.lo[2] > eye - span(s, 0) / 2 &&
      span(s, 0) > arm.width,
  );
  if (housings.length !== 2) return;
  const [a, b] = housings.sort((x, y) => span(x, 0) - span(y, 0));
  const neighbors = new ShellContacts(mesh).neighbors(b.id);
  if (
    ![0, 2].every((k) => a.lo[k] > b.lo[k] && a.hi[k] < b.hi[k]) ||
    !neighbors.includes(a.id)
  )
    return;
  const inset = launcherOutline(mesh, a.id, 1, count);
  const casing = launcherOutline(mesh, b.id, 1, count);
  if (
    !inset ||
    !casing ||
    inset.ramp ||
    casing.ramp ||
    inset.projected ||
    casing.projected ||
    inset.width >= casing.width ||
    inset.height >= casing.height ||
    distance(inset.frame.forward, casing.frame.forward) > 0.01
  )
    return;
  const inner = { shell: a, lip: inset },
    outer = { shell: b, lip: casing };
  const local = invertFrame(casing.frame);
  const [dx, dy, dz] = applyFrame(local, inset.frame.origin);
  if (
    dy >= 0 ||
    -dy > casing.width * 0.05 ||
    2 * Math.abs(dx) + inset.width >= casing.width ||
    2 * Math.abs(dz) + inset.height >= casing.height
  )
    return;
  let face;
  if (studio) {
    if (!agrees(studio.inner.lip, inset) || !agrees(studio.outer.lip, casing))
      return;
    face = studio.face;
  } else {
    if (inset.wells?.length !== count || !isPodProfile(inset)) return;
    const wells = inset.wells.map((w) => {
      const [x, , z] = applyFrame(
        local,
        applyFrame(inset.frame, [w.x, 0, w.z]),
      );
      return { ...w, x, z };
    });
    face = { ...casing, wells };
  }
  const tab = retainingTab(mesh, neighbors, face, dy);
  if (!tab) return;
  if (studio) {
    // The shared studio limit must also clear the simplified tab.
    for (const key of ['replacementTopInset', 'shieldClearance'] as const)
      if (Math.abs((tab[key] ?? 0) - (studio.face[key] ?? 0)) > 1e-5) return;
  } else {
    face = { ...face, ...tab };
  }
  if (
    !isPodProfile(face) ||
    !recessed(mesh, outer, face) ||
    !recessed(mesh, inner, face)
  )
    return;
  return {
    inner,
    outer,
    face,
    diameter: 2 * Math.min(...face.wells!.map((w) => w.radius)),
  };
}

/** Keep the rear casing and cap both shells separately. Use the smaller
 * common bore diameter so mirrored banks retain equal thickness. */
export function trimNestedBank(
  mesh: IStripMesh,
  edits: StripEdits,
  location: MechLocation,
  bank: IBank,
  reach: number,
): IRemoval | undefined {
  const { face, inner, outer } = bank;
  let removedTriangles = 0,
    capTriangles = 0;
  for (const { shell, lip } of [inner, outer]) {
    const plane = {
      normal: lip.frame.forward,
      point: applyFrame(lip.frame, [0, -reach, 0]),
    };
    try {
      const cut = trimProtrusion(mesh, { shell: shell.id, plane, box: shell });
      if (
        cut.caps.length !== 1 ||
        cut.caps[0].loops !== 1 ||
        cut.pieces.length !== 1 ||
        !cut.removed.length ||
        !edits.trim(cut)
      )
        return;
      removedTriangles += cut.removed.length + cut.clipped.length;
      capTriangles += cut.capTriangles;
    } catch (error) {
      if (!isTrimError(error)) throw error;
      return;
    }
  }
  return {
    location,
    rear: false,
    kind: 'trim',
    center: applyFrame(outer.lip.frame, [0, -reach, 0]),
    width: face.width,
    height: face.height,
    reach,
    openings: face.wells!.length,
    face,
    removedTriangles,
    capTriangles,
  };
}
