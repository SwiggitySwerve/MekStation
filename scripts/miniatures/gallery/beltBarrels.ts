/**
 * The chest launchers on this casting sit just above two stepped pairs of
 * short laser inserts. Deep sections still show the full tube even when its
 * beveled nose has simplified to a few triangles.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICandidate } from './stripCandidates';
import type { IRemoval, IStripResult } from './types';

import {
  barrelAxis,
  barrelFaces,
  section,
  seatedBarrel,
  type IBarrelAxis,
} from './barrelAxis';
import { frontFace, supported } from './stripCandidates';
import { galleryBounds, stripMesh, type IStripMesh } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];

function laser(mesh: IStripMesh, c: ICandidate) {
  const faces = barrelFaces(mesh, c, 1);
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, 1, 0),
    z = new Vector3(0, 0, 1);
  const cuts = [];
  for (const t of [0.15, 0.45, 0.8]) {
    const depth = c.hi[1] - t * (c.hi[1] - c.lo[1]);
    const ring = section(faces, y, depth, x, z);
    if (
      !ring ||
      Math.hypot(ring.x - c.center[0], ring.z - c.center[2]) >
        c.height * 0.065 ||
      Math.max(
        Math.abs(ring.width - c.height),
        Math.abs(ring.height - c.height),
      ) >
        c.height * 0.17
    )
      return;
    cuts.push({ ...ring, center: new Vector3(ring.x, depth, ring.z) });
  }
  const [nose, inner, back] = cuts;
  const forward = nose.center.clone().sub(back.center).normalize();
  if (forward.y < 0.999) return;
  const up = z.projectOnPlane(forward).normalize();
  const tip = nose.center
    .clone()
    .addScaledVector(forward, (c.hi[1] - nose.center.y) / forward.y);
  return seatedBarrel(
    mesh,
    c,
    faces,
    {
      middle: inner.center,
      forward,
      up,
      right: forward.clone().cross(up),
      width: inner.width,
      height: inner.height,
    },
    tip,
  );
}

export interface IBeltTube {
  readonly shell: Shell;
  readonly root: IRemoval & { readonly axis: IBarrelAxis };
  readonly support: number;
}

/** Require a single center bore and two matching steps on either side.
 * The larger shell that made the generic search ambiguous is the backing
 * for BOTH inserts on its side. Keep it and the central trunk intact. */
export function beltTubes(
  body: IStripResult['surfaces'],
): readonly IBeltTube[] | undefined {
  const mesh = stripMesh(body, G.Upper);
  const { height, lower } = galleryBounds(body);
  const contacts = new ShellContacts(mesh);
  const tubes: IBeltTube[] = [];
  for (const shell of mesh.shells) {
    const { lo, hi, id, triangles } = shell;
    const h = span(shell, 2);
    if (
      lo[2] < lower.hi[2] ||
      hi[2] > lower.hi[2] + height * 0.16 ||
      h < height * 0.025 ||
      h > height * 0.04 ||
      Math.abs(span(shell, 0) - h) > h * 0.17 ||
      span(shell, 1) < 3 * h ||
      span(shell, 1) > 4 * h ||
      lo[1] <= 0
    )
      continue;
    const c = supported(
      mesh,
      { lo, hi, shell: id, kind: 'shell' },
      1,
      height,
      true,
    );
    if (
      c?.support === undefined ||
      c.reach > h ||
      c.reach < h * 0.3 ||
      triangles.some((t) => mesh.protectedFaces.has(t))
    )
      return;
    const [x, , z] = c.center;
    const location =
      lo[0] < 0 && hi[0] > 0
        ? L.CENTER_TORSO
        : x < 0
          ? L.LEFT_TORSO
          : L.RIGHT_TORSO;
    const front = frontFace(mesh, undefined, x, z, 1);
    if (
      front.shell !== id ||
      front.depth <= c.center[1] ||
      hi[1] - front.depth > h * 0.3
    )
      return;
    const axis =
      location === L.CENTER_TORSO ? barrelAxis(mesh, c, 1) : laser(mesh, c);
    if (!axis || !contacts.neighbors(id).includes(c.support)) return;
    tubes.push({
      shell,
      support: c.support,
      root: {
        location,
        rear: false,
        kind: 'shell',
        width: c.width,
        height: c.height,
        center: c.center,
        reach: c.reach,
        axis,
        removedTriangles: triangles.length,
        capTriangles: 0,
      },
    });
  }
  const [mid, ...rest] = tubes.sort(
    (a, b) =>
      b.root.center[2] - a.root.center[2] ||
      a.root.center[0] - b.root.center[0],
  );
  if (
    tubes.length !== 5 ||
    mid.root.location !== L.CENTER_TORSO ||
    contacts.neighbors(mid.shell.id).length !== 1
  )
    return;
  const size = mid.root.height;
  if (
    Math.abs(mid.root.center[0]) > size * 0.05 ||
    rest.some(
      (t) =>
        Math.abs(t.root.height - size) > size * 0.03 ||
        Math.abs(Math.abs(t.root.center[0]) - size * 3) > size * 0.07 ||
        !contacts.neighbors(t.shell.id).includes(mid.support),
    )
  )
    return;
  for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
    const pair = rest.filter((t) => t.root.location === location);
    const [top, bottom] = pair;
    if (
      pair.length !== 2 ||
      top.support === mid.support ||
      top.support !== bottom.support ||
      Math.abs(top.root.center[0] - bottom.root.center[0]) > size * 0.05 ||
      Math.abs(top.root.center[2] - bottom.root.center[2] - size * 1.25) >
        size * 0.055 ||
      Math.abs(top.root.center[1] - bottom.root.center[1] - size * 0.625) >
        size * 0.08
    )
      return;
  }
  return [mid, ...rest];
}
