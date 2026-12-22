/**
 * Measure a four-flanged head and round shaft from the artist triangles.
 * The handle can project forward or cross back over a raised wrist.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import { frameErrors } from '@/components/gameplay/miniatureHierarchy/frames';

import type { IStripMesh } from './stripMesh';

import { contactPoints } from '../mounts/checks';
import { barrelFaces, section } from './barrelAxis';
import { fragmentTree, shellTree, span } from './stripShellGeometry';

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1);

export function maceGrip(
  mesh: IStripMesh,
  shell: number,
  neighbors: readonly number[],
): IFrame | undefined {
  const hits = contactPoints(
    shellTree(mesh, shell),
    fragmentTree(
      mesh,
      neighbors.map((i) => mesh.shells[i]),
    ),
  );
  if (!hits.length) return;
  const tool = mesh.shells[shell],
    faces = barrelFaces(mesh, { kind: 'shell', shell }, 1);
  const axis = span(tool, 1) > span(tool, 2) ? 1 : 2;
  const start = new Box3()
    .setFromPoints(hits)
    .getCenter(new Vector3())
    .getComponent(axis);
  const point = (fraction: number) => {
    const d = start + fraction * (tool.hi[axis] - start);
    const s = section(faces, axis === 1 ? Y : Z, d, X, axis === 1 ? Z : Y);
    if (s)
      return axis === 1 ? new Vector3(s.x, d, s.z) : new Vector3(s.x, s.z, d);
  };
  const origin = point(0),
    shaft = point(0.4);
  if (!origin || !shaft) return;
  const up = shaft.sub(origin).normalize();
  const right = X.clone().projectOnPlane(up).normalize(),
    forward = up.clone().cross(right);
  const offsets = [...new Set(faces.flat())].map((p) => p.clone().sub(origin));
  const reach = offsets.reduce((n, v) => Math.max(n, v.dot(up)), 0);
  // A broad blade or a tapered spike cannot substitute for the handle.
  for (const fraction of [0, 0.25, 0.55]) {
    const s = section(
      faces,
      up,
      up.dot(origin) + reach * fraction,
      right,
      forward,
    );
    if (
      !s ||
      s.width < reach * 0.06 ||
      s.width > reach * 0.1 ||
      Math.abs(s.width - s.height) > s.width * 0.12 ||
      Math.hypot(s.x - right.dot(origin), s.z - forward.dot(origin)) >
        s.width * 0.08
    )
      return;
  }
  // Four evenly spaced tips determine the roll. Center the chosen flange
  // between its extreme rays so mesh simplification cannot bias the axis.
  const head = offsets
    .filter((v) => v.dot(up) > reach * 0.6)
    .map((v) => v.projectOnPlane(up));
  const radius = head.reduce((n, v) => Math.max(n, v.length()), 0);
  if (radius < reach * 0.14) return;
  const tips = head
    .filter((v) => v.length() > radius * 0.93)
    .map((v) => Math.atan2(v.dot(forward), v.dot(right)));
  let roll = 0;
  for (const quadrant of [-2, -1, 0, 1]) {
    const angles = tips.filter(
      (a) => Math.floor(a / (Math.PI / 2)) === quadrant,
    );
    if (
      !angles.length ||
      angles.some(
        (a) => Math.abs(a - ((quadrant + 0.5) * Math.PI) / 2) > Math.PI / 12,
      )
    )
      return;
    if (quadrant === 0) roll = (Math.min(...angles) + Math.max(...angles)) / 2;
  }
  const frame = {
    origin: origin.toArray(),
    up: up.toArray(),
    forward: right.applyAxisAngle(up, roll).toArray(),
    scale: 1,
  };
  if (!frameErrors(frame).length) return frame;
}
