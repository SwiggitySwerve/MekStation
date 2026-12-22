/**
 * A paired autocannon can straddle the arm's projected search boundary.
 * Each gun has a rectangular key, two mouths, and its own collar and tab.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';

import type { ICandidate, IProtrusion } from './stripCandidates';
import type { IStripMesh, StripEdits } from './stripMesh';
import type { IRemoval } from './types';

import { barrelFaces, boreProbe, seatedBarrel, section } from './barrelAxis';
import { edgeInRegion, frontFace, supported } from './stripCandidates';
import { nestedTubes } from './stripComposite';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

/** The internal web retains its four farthest corners on both levels.
 * Its plane gives us aim, its vertical edges give roll. A projected box
 * around an inclined double tube would overstate the width of each gun. */
function key(points: readonly Vector3[], c: ICandidate) {
  const web = points.filter(
    (p) =>
      p.y > c.center[1] + c.reach * 0.5 && p.y < c.center[1] + c.reach * 0.7,
  );
  if (web.length < 4) return;
  const pivot = new Box3().setFromPoints(web).getCenter(new Vector3());
  const radius = web.reduce((r, p) => Math.max(r, p.distanceTo(pivot)), 0);
  const corners = web
    .filter((p) => p.distanceTo(pivot) > 0.9 * radius)
    .sort((a, b) => a.z - b.z);
  if (corners.length !== 4) return;
  const byX = (a: Vector3, b: Vector3) => a.x - b.x;
  const [bl, br] = corners.slice(0, 2).sort(byX),
    [tl, tr] = corners.slice(2).sort(byX);
  const middle = tl.clone().add(tr).add(bl).add(br).multiplyScalar(0.25);
  const up = tl.clone().sub(bl).add(tr).sub(br).normalize();
  const across = tr.clone().sub(tl).add(br).sub(bl).normalize();
  const forward = up.clone().cross(across).normalize();
  const sides = [
    tl.distanceTo(tr),
    bl.distanceTo(br),
    tl.distanceTo(bl),
    tr.distanceTo(br),
  ];
  if (
    forward.y < 0.95 ||
    Math.abs(up.dot(across)) > 0.005 ||
    Math.min(...sides) < 0.95 * Math.max(...sides) ||
    web.some(
      (p) => Math.abs(p.clone().sub(middle).dot(forward)) > radius * 0.001,
    )
  )
    return;
  return { middle, forward, up, right: forward.clone().cross(up) };
}

/** A sparse pair of tips can confirm a studio measurement only. A full
 * pair requires two recessed, flat floors and raised lips all around. */
function measure(mesh: IStripMesh, c: ICandidate) {
  const faces = barrelFaces(mesh, c, 1);
  const points = [...new Set(faces.flat())];
  const frame = key(points, c);
  if (!frame) return;
  const { middle, forward, up, right } = frame;
  const end = points.reduce((d, p) => Math.max(d, p.dot(forward)), -Infinity);
  const base = points.reduce((d, p) => Math.min(d, p.dot(forward)), Infinity);
  const tip = middle
    .clone()
    .addScaledVector(forward, end - middle.dot(forward));
  const cut = (t: number) =>
    section(faces, forward, end - t * (end - base), right, up);
  const front = cut(0.1);
  if (!front) return;
  const { width, height } = front;
  if (
    height < 1.9 * width ||
    height > 2.2 * width ||
    c.reach < 4 * height ||
    frontFace(mesh, undefined, tip.x, tip.z, 1).shell !== c.shell
  )
    return;
  for (const sample of [front, cut(0.3), cut(0.8)]) {
    if (
      !sample ||
      Math.hypot(sample.x - tip.dot(right), sample.z - tip.dot(up)) >
        width * 0.1 ||
      Math.abs(sample.width - width) > width * 0.15 ||
      Math.abs(sample.height - height) > height * 0.1
    )
      return;
  }
  const lip = points.filter((p) => end - p.dot(forward) < width * 0.002);
  if (
    lip.length < 4 ||
    points.filter((p) => p.dot(forward) - base < width * 0.002).length < 4
  )
    return;
  const shape = { ...frame, width, height };
  const probe = boreProbe(faces, shape, tip);
  let full = true;
  for (const side of [-1, 1]) {
    const z = side * 0.25;
    const d = probe(0, z);
    if (
      !(d > width * 0.08 && d < width * 0.4) ||
      !lip.some((p) => side * p.clone().sub(tip).dot(up) > height * 0.1)
    )
      return;
    for (let i = 0; i < 8; i++) {
      const angle = (Math.PI * i) / 4;
      const hit = (r: number) =>
        probe(
          r * Math.cos(angle),
          z + ((r * width) / height) * Math.sin(angle),
        );
      const floor = hit(0.2);
      if (floor > width * 0.4) return;
      if (Math.abs(floor - d) > width * 0.002 || hit(0.38) > width * 0.01)
        full = false;
    }
  }
  const axis = seatedBarrel(mesh, c, faces, shape, tip);
  if (axis) return { axis, full };
}

/** A tab runs partway down the barrel from its collar. It must have
 * exactly those two contacts. The collar and sleeve remain on the arm. */
function assembly(mesh: IStripMesh, contacts: ShellContacts, c: ICandidate) {
  const { shell, support } = c;
  if (
    c.kind !== 'shell' ||
    support === undefined ||
    c.insert !== undefined ||
    nestedTubes(mesh, c, 1).length
  )
    return;
  const links = contacts.neighbors(shell);
  const tab = links.find((id) => id !== support);
  if (links.length !== 2 || tab === undefined || !links.includes(support))
    return;
  const part = mesh.shells[tab],
    joins = contacts.neighbors(tab);
  if (
    joins.length !== 2 ||
    !joins.includes(support) ||
    part.hi[1] < c.center[1] + 0.15 * c.reach ||
    part.hi[1] > c.center[1] + 0.35 * c.reach ||
    part.lo[1] < c.lo[1] ||
    [0, 2].some((i) => part.lo[i] < c.lo[i] || part.hi[i] > c.hi[i])
  )
    return;
  const collars = contacts.neighbors(support);
  const sleeve = collars.find((id) => id !== shell && id !== tab);
  if (collars.length !== 3 || sleeve === undefined) return;
  const mounts = contacts.neighbors(sleeve);
  const arm = mounts.find((id) => id !== support);
  if (
    mounts.length !== 2 ||
    arm === undefined ||
    mesh.shells[sleeve].hi[1] >= c.center[1] ||
    [0, 2].some(
      (i) => span(mesh.shells[arm], i) <= span(mesh.shells[sleeve], i),
    )
  )
    return;
  const measurement = measure(mesh, c);
  if (measurement)
    return {
      ...measurement,
      c,
      arm,
      triangles: [...mesh.shells[shell].triangles, ...part.triangles],
    };
}

export function twinCannons(
  mesh: IStripMesh,
  edits: StripEdits,
  anchor: ICandidate,
  barrels: readonly IProtrusion[],
  height: number,
  loadout: readonly IMiniatureMount[],
  location: MechLocation,
  accepts: (p: IProtrusion) => boolean,
): IRemoval[] | undefined {
  const styles = loadout
    .filter((m) => m.location === location && m.isRearMounted === false)
    .map(weaponModuleStyle)
    .filter((s) => !!s);
  if (
    styles.length !== 2 ||
    !styles.every((s) => s === 'autocannon.ultra.s2.r10')
  )
    return;
  const other = barrels.filter(
    (p) =>
      Math.abs(p.hi[1] - anchor.hi[1]) < anchor.width &&
      edgeInRegion(p, accepts, anchor.center[0]),
  );
  if (other.length !== 1) return;
  const inner = supported(mesh, other[0], 1, height);
  if (!inner) return;
  const contacts = new ShellContacts(mesh);
  const a = assembly(mesh, contacts, anchor),
    b = assembly(mesh, contacts, inner);
  if (!a || !b || a.arm !== b.arm || a.full !== b.full) return;
  const { frame, width, height: h, reach } = a.axis;
  const [x, y, z] = applyFrame(invertFrame(frame), b.axis.frame.origin);
  if (
    Math.abs(x) < width * 2 ||
    Math.abs(x) > width * 4.1 ||
    Math.hypot(y, z) > width * 0.05 ||
    Math.abs(b.axis.width - width) > width * 0.05 ||
    Math.abs(b.axis.height - h) > h * 0.05 ||
    Math.abs(b.axis.reach - reach) > width * 0.05 ||
    (['forward', 'up'] as const).some(
      (k) =>
        Math.hypot(...frame[k].map((n, i) => n - b.axis.frame[k][i])) > 0.01,
    )
  )
    return;
  if (!edits.remove([...a.triangles, ...b.triangles])) return;
  return [a, b].map(({ c, axis, full, triangles }) => ({
    location,
    rear: false,
    kind: 'shell',
    center: c.center,
    width: c.width,
    height: c.height,
    reach: c.reach,
    ...(full ? { axis } : { supportAxis: axis }),
    removedTriangles: triangles.length,
    capTriangles: 0,
  }));
}
