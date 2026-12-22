/**
 * A defensive pod is a shallow, closed disc. Measure its buried back
 * plane and solid face independently of the host shin's world pose.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Ray, Triangle, Vector3 } from 'three';

import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import type { IStripMesh } from './stripMesh';

import { barrelFaces, firstHit } from './barrelAxis';
import { winding } from './shellWinding';
import { attachedOnlyTo, span } from './stripShellGeometry';

type Shell = IStripMesh['shells'][number];

function measure(mesh: IStripMesh, shell: Shell, detailed: boolean) {
  if (
    !winding(mesh, shell).reference ||
    shell.triangles.some(
      (t) =>
        mesh.materialByTriangle[t] !== M.Frame &&
        mesh.materialByTriangle[t] !== M.Armor,
    )
  )
    return;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: shell.id }, 1);
  // The largest rearward triangle lies on the broad attachment plane.
  const back = faces
    .map((f) => new Triangle(...f))
    .filter((t) => t.getNormal(new Vector3()).y < -0.7)
    .sort((a, b) => b.getArea() - a.getArea())[0];
  if (!back) return;
  const forward = back.getNormal(new Vector3()).negate();
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  const local = (v: Vector3) =>
    new Vector3(v.dot(right), v.dot(forward), v.dot(up));
  const box = new Box3().setFromPoints(faces.flat().map(local));
  const { x: width, y: thickness, z: height } = box.getSize(new Vector3());
  const d = forward.dot(back.a);
  const area = width * height;
  if (
    !(width > 0) ||
    Math.abs(width - height) > width * 0.04 ||
    thickness < width * 0.3 ||
    thickness > width * 0.4 ||
    d - box.min.y > width * 0.001
  )
    return;
  const flat = faces.filter((face) =>
    face.every((v) => Math.abs(v.dot(forward) - d) < width * 0.0001),
  );
  const coverage =
    flat.reduce((sum, f) => sum + new Triangle(...f).getArea(), 0) / area;
  // A detailed back fills a circle. The coarse print keeps a simpler
  // polygon. Reject rectangular tabs, sleeves and hollow annular backs.
  if (flat.length < 6 || coverage < (detailed ? 0.75 : 0.52) || coverage > 0.81)
    return;
  if (detailed) {
    const inset = faces.filter((face) =>
      face.every((p) => {
        const t = (p.dot(forward) - d) / thickness;
        return t > 0.83 && t < 0.86;
      }),
    );
    const exposed = inset.reduce((n, f) => n + new Triangle(...f).getArea(), 0);
    if (exposed < 0.4 * area || exposed > 0.5 * area) return;
  }
  const supports = mesh.shells.filter(
    (s) =>
      s !== shell &&
      s.lo[0] < shell.lo[0] &&
      s.hi[0] > shell.hi[0] &&
      s.lo[2] < shell.lo[2] - height &&
      s.hi[2] > shell.hi[2] + height &&
      attachedOnlyTo(mesh, shell, [s.id]),
  );
  if (supports.length !== 1) return;
  const mid = box.getCenter(new Vector3());
  const base = forward
    .clone()
    .multiplyScalar(d)
    .addScaledVector(right, mid.x)
    .addScaledVector(up, mid.z);
  const ray = new Ray(
    base.clone().addScaledVector(forward, width),
    forward.clone().negate(),
  );
  const depth = firstHit(
    ray,
    barrelFaces(mesh, { kind: 'shell', shell: supports[0].id }, 1),
  );
  const embedded = width - depth;
  if (!(embedded > thickness * 0.25 && embedded < thickness * 0.65)) return;
  const center = ray.at(depth, new Vector3()).toArray();
  return {
    shell,
    width,
    height,
    center,
    forward: forward.toArray(),
    reach: thickness - embedded,
    base,
  };
}

type Disc = NonNullable<ReturnType<typeof measure>>;
export interface IShinDiscs {
  readonly left: Disc;
  readonly right: Disc;
}

/** Both shins carry the same size shell, at different joint angles.
 * No single button, circular cap or anonymous housing establishes a pair. */
export function shinDiscs(
  mesh: IStripMesh,
  detailed: boolean,
): IShinDiscs | undefined {
  const top = Math.max(...mesh.shells.map((s) => s.hi[2]));
  const candidates = mesh.shells.flatMap((s) => {
    if (
      s.lo[2] < top * 0.2 ||
      s.hi[2] > top * 0.6 ||
      span(s, 0) < top * 0.04 ||
      span(s, 0) > top * 0.1
    )
      return [];
    const disc = measure(mesh, s, detailed);
    return disc ? [disc] : [];
  });
  if (candidates.length !== 2) return;
  const [left, right] = candidates.sort((a, b) => a.center[0] - b.center[0]);
  if (
    left.shell.hi[0] >= 0 ||
    right.shell.lo[0] <= 0 ||
    Math.abs(left.width - right.width) > left.width * 0.04 ||
    Math.abs(left.height - right.height) > left.height * 0.04
  )
    return;
  return { left, right };
}

export function sameShinDiscs(high: IShinDiscs, low: IShinDiscs): boolean {
  return (['left', 'right'] as const).every((side) => {
    const a = high[side],
      b = low[side];
    return (
      a.base.distanceTo(b.base) < a.width * 0.03 &&
      new Vector3(...a.forward).distanceTo(new Vector3(...b.forward)) <
        0.00001 &&
      Math.abs(a.width - b.width) < a.width * 0.04 &&
      Math.abs(a.height - b.height) < a.height * 0.04
    );
  });
}
