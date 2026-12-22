/**
 * Estimate a flamer preview from the protected rectangular extension
 * below an offset cockpit. Its visor paint always stays on the body.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeadOptic } from './retainedHeadOptic';
import type { galleryEyes, IStripMesh } from './stripMesh';

import { section, type Face } from './barrelSections';
import { supported } from './stripCandidates';
import { acrossVisor, visibleLens } from './stripChin';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Eye = ReturnType<typeof galleryEyes>['eye'];

export function retainedNozzle(
  mesh: IStripMesh,
  eye: Eye,
  bodyHeight: number,
): IHeadOptic | undefined {
  const { shells, indices, positions, materialByTriangle: paint } = mesh;
  const glass = shells.filter((s) =>
    s.triangles.some((t) => paint[t] === M.Eye),
  );
  if (glass.length !== 2) return;
  const candidates = glass.filter(
    (s) => s.hi[1] === eye.hi[1] && acrossVisor(eye, s.lo[0], s.hi[0]),
  );
  if (candidates.length !== 1) return;
  const [part] = candidates;
  const { id, lo, hi, triangles } = part;
  const width = span(part, 0);
  if (
    width < 0.015 * bodyHeight ||
    width > 0.06 * bodyHeight ||
    Math.abs(span(part, 2) - width) > 0.04 * width ||
    span(part, 1) < 4 * width ||
    triangles.some((f) => ![M.Eye, M.Helmet, M.Armor].includes(paint[f]))
  )
    return;
  const mount = supported(
    mesh,
    { shell: id, kind: 'shell', lo, hi },
    1,
    bodyHeight,
  );
  if (
    mount?.support === undefined ||
    !glass.includes(shells[mount.support]) ||
    mount.reach < 1.5 * width
  )
    return;
  const contacts = new ShellContacts(mesh).neighbors(id);
  const crest = contacts.find((n) => n !== mount.support);
  if (
    contacts.length !== 2 ||
    !contacts.includes(mount.support) ||
    crest === undefined ||
    shells[crest].lo[2] <= mount.center[2] ||
    !shells[crest].triangles.some((f) => paint[f] === M.Helmet)
  )
    return;

  // Read the assembled surfaces, including the paint seams. A front bevel
  // may disappear at board resolution. Locate both ends of the last full
  // width station and require matching sections extending back into it.
  const point = (i: number) =>
    new Vector3().fromArray(positions, indices[i] * 3);
  const faces: Face[] = triangles.map((f) => [
    point(3 * f),
    point(3 * f + 1),
    point(3 * f + 2),
  ]);
  const near = faces.flat().filter((p) => hi[1] - p.y < 0.12 * width);
  const box = new Box3().setFromPoints(near);
  const { x, z } = box.getCenter(new Vector3());
  const { x: w, z: h } = box.getSize(new Vector3());
  if (
    w < 0.6 * width ||
    w > width ||
    h < 0.5 * w ||
    h > 0.8 * w ||
    Math.hypot(x - mount.center[0], z - mount.center[2]) > 0.02 * width
  )
    return;
  const edge = (side: number) =>
    Math.max(
      ...near.filter((p) => Math.abs(p.x - side) < 0.001 * w).map((p) => p.y),
    );
  const y = edge(box.max.x);
  if (!Number.isFinite(y) || Math.abs(y - edge(box.min.x)) > 0.001 * w) return;
  const right = new Vector3(1, 0, 0),
    forward = new Vector3(0, 1, 0),
    up = new Vector3(0, 0, 1);
  for (const d of [0.1, 0.5, 1]) {
    const cut = section(faces, forward, y - d * w, right, up);
    if (
      !cut ||
      Math.hypot(cut.x - x, cut.z - z, cut.width - w, cut.height - h) > 0.06 * w
    )
      return;
  }
  if (
    !visibleLens(
      mesh,
      { ...mount, center: [x, y, z], width: w, height: h },
      undefined,
      [0.2, Math.SQRT1_2 / 2],
    )
  )
    return;
  // Constrain the estimated tip to half the lip height. Never duplicate
  // the full protected projection with a second barrel in front of it.
  return {
    group: mesh.group,
    frame: {
      origin: [x, y, z],
      forward: forward.toArray(),
      up: up.toArray(),
      scale: 1,
    },
    width: w,
    height: h,
    reach: h,
  };
}
