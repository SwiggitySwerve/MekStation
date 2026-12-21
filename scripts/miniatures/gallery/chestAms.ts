/**
 * A domed laser sits in a four-pronged cage on a sloping chest. The
 * backing post, not the curved face or the flag behind it, fixes the aim.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IArmStrips } from './armBatteryProof';
import type { rosterStatus } from './rosters';
import type { IRemoval, IStripResult } from './types';

import { armBacking, armWall } from './armShaft';
import { barrelFaces, roundRing, section } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { frontFace, removalShortfall } from './stripCandidates';
import { galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

const location = L.RIGHT_TORSO;
const warning = removalShortfall({ location, rear: false }, 0, 1);

function optic(source: IStripResult) {
  if (!source.warnings.includes(warning)) return;
  const mesh = stripMesh(source.surfaces, G.Upper);
  const { eye } = galleryEyes(source.surfaces, G.Upper);
  const contacts = new ShellContacts(mesh);
  if (!eye.has) return;
  const lenses = mesh.shells.filter((s) => {
    const size = span(s, 0);
    return (
      s.lo[0] > eye.hi[0] &&
      s.hi[0] < eye.hi[0] + 2 * (eye.hi[0] - eye.lo[0]) &&
      s.lo[1] > eye.hi[1] &&
      s.hi[2] < eye.lo[2] &&
      s.lo[2] > eye.lo[2] - 4 * size &&
      Math.abs(span(s, 1) - size) < size * 0.15 &&
      Math.abs(span(s, 2) - size) < size * 0.15 &&
      contacts.neighbors(s.id).length === 1
    );
  });
  if (lenses.length !== 1) return;
  const [lens] = lenses;
  const cage = mesh.shells[contacts.neighbors(lens.id)[0]];
  const links = contacts
    .neighbors(cage.id)
    .filter((k) => k !== lens.id)
    .map((k) => mesh.shells[k]);
  const foot = links.find((s) => s.lo[0] > 0);
  const body = links.find((s) => s.lo[0] < 0 && s.hi[0] > 0);
  if (
    links.length !== 2 ||
    !foot ||
    !body ||
    contacts.neighbors(foot.id).length !== 2 ||
    !contacts.neighbors(foot.id).includes(body.id) ||
    lens.lo[0] <= cage.lo[0] ||
    lens.hi[0] >= cage.hi[0] ||
    lens.lo[1] <= cage.lo[1] ||
    lens.lo[2] <= cage.lo[2] ||
    foot.hi[1] >= cage.hi[1] ||
    foot.lo[1] >= cage.lo[1]
  )
    return;
  const faces = (shell: number) =>
    barrelFaces(mesh, { kind: 'shell', shell }, 1);
  const post = faces(foot.id);
  const forward = armWall(post, (v, n) => v.y > 0.6 * n);
  if (
    !forward ||
    forward.z < 0.3 ||
    forward.z > 0.65 ||
    Math.abs(forward.x) > 0.02
  )
    return;
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  const measure = (shell: number) => {
    const ps = [...new Set(faces(shell).flat())];
    const ds = ps.map((p) => p.dot(forward));
    const end = Math.max(...ds);
    return { ps, end, length: end - Math.min(...ds) };
  };
  const holder = measure(cage.id);
  const glass = measure(lens.id);
  const width = span(cage, 0);
  const rim = roundRing(
    holder.ps
      .filter((p) => holder.end - p.dot(forward) < width * 0.001)
      .map((p) => new Vector3(right.dot(p), 0, up.dot(p))),
    Math.PI * 0.8,
  );
  if (
    !rim ||
    rim.radius < width * 0.18 ||
    rim.radius > width * 0.25 ||
    glass.end <= holder.end ||
    glass.end - holder.end > rim.radius / 3 ||
    glass.length < width * 0.65 ||
    glass.length > width * 0.9
  )
    return;
  const base = measure(foot.id);
  for (const t of [0.35, 0.6]) {
    const slice = section(post, forward, base.end - base.length * t, right, up);
    if (
      !slice ||
      Math.hypot(slice.x - rim.x, slice.z - rim.z) > width * 0.01 ||
      Math.abs(slice.width - slice.height) > width * 0.01 ||
      Math.abs(slice.width - glass.length) > width * 0.05
    )
      return;
  }
  const center = right.clone().multiplyScalar(rim.x).addScaledVector(up, rim.z);
  const origin = center.addScaledVector(forward, glass.end).toArray();
  const tip = frontFace(mesh, undefined, origin[0], origin[2], 1);
  if (tip.shell !== lens.id || Math.abs(tip.depth - origin[1]) > width * 0.1)
    return;
  const frame = {
    origin,
    forward: forward.toArray(),
    up: up.toArray(),
    scale: 1,
  };
  const edits = new StripEdits(mesh);
  const triangles = [...lens.triangles, ...cage.triangles];
  if (!edits.remove(triangles)) return;
  const surfaces = edits.apply(source.surfaces);
  const reach = armBacking(surfaces, {
    frame,
    width: span(foot, 0),
    height: span(foot, 0),
  });
  if (!reach || Math.abs(reach - glass.length) > width * 0.07) return;
  const root: IRemoval = {
    location,
    rear: false,
    kind: 'shell',
    center: applyFrame(frame, [0, -reach, 0]),
    width,
    height: width,
    reach,
    removedTriangles: triangles.length,
    capTriangles: 0,
    axis: { frame, width, height: width, reach },
  };
  const strip = {
    surfaces,
    removals: [...source.removals, root],
    warnings: source.warnings.filter((w) => w !== warning),
  };
  return { strip, root };
}

export function pairedChestAms(
  wrist: IArmStrips,
  stock: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  const weapons = stock.weapons.filter((w) => w.location === location);
  if (
    stock.issues ||
    stock.requested !== 4 ||
    weapons.length !== 1 ||
    weapons[0].style !== 'laser.ams.s1' ||
    weapons[0].isRearMounted !== false ||
    [wrist.high, wrist.low].some(
      (data) =>
        data.removals.length !== 3 ||
        !data.removals.some(
          (r) => r.location === L.LEFT_ARM && r.openings === 15,
        ) ||
        data.removals.filter((r) => r.location === L.RIGHT_ARM && r.axis)
          .length !== 2,
    )
  )
    return;
  const high = optic(wrist.high),
    low = high && optic(wrist.low);
  if (high && low && pairedBarrel(low.root, high.root))
    return { high: high.strip, low: low.strip };
}
