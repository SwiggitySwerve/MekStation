/**
 * A claw can extend beyond a gun, or fold its thumb back across the palm.
 * Require all three articulated digits, including those outside the set of
 * candidate barrels. A gun must have its own separate forearm attachment.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Triangle, Vector3 } from 'three';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import { barrelFaces } from './barrelAxis';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

/** Measure in each digit's own pose. Areas and distances from the surface
 * centroid do not depend on which finger is pointing toward the camera. */
function digit(mesh: IStripMesh, joint: number, end: number) {
  const faces = barrelFaces(mesh, { shell: end, kind: 'shell' }, 1);
  const center = new Vector3(),
    point = new Vector3();
  let area = 0;
  for (const [a, b, c] of faces) {
    const tri = new Triangle(a, b, c);
    const weight = tri.getArea();
    center.addScaledVector(tri.getMidpoint(point), weight);
    area += weight;
  }
  if (!(area > 0)) return;
  center.divideScalar(area);
  const points = [...new Set(faces.flat())].map((p) => p.clone().sub(center));
  const apex = points.reduce((a, b) => (a.lengthSq() > b.lengthSq() ? a : b));
  const radius = apex.length();
  if (!(radius > 0)) return;
  const axis = apex.clone().normalize();
  const { lo, hi } = mesh.shells[joint];
  const hinge = new Vector3(...lo).lerp(new Vector3(...hi), 0.5);
  const bend = center.sub(hinge).normalize().dot(axis);
  // The long end must be a narrow, bent point. A straight, capped shaft
  // or a symmetric piston does not establish the presence of a claw.
  if (
    bend <= 0 ||
    bend >= 0.8 ||
    points.some((p) => {
      const d = p.dot(axis);
      return (
        d < -radius * 0.7 ||
        (d > radius * 0.9 && p.clone().cross(axis).length() > radius * 0.15)
      );
    })
  )
    return;
  return { radius, area };
}

export function fingersAtPalm(
  contacts: ShellContacts,
  palm: number,
  arm: number,
): ReadonlyMap<number, number> | undefined {
  const links = contacts.neighbors(palm).filter((id) => id !== arm);
  if (links.length !== 3 && links.length !== 6) return;
  const fingers = new Map<number, number>();
  for (const joint of links) {
    const other = contacts.neighbors(joint).filter((id) => id !== palm);
    const outer = other.filter((id) => !links.includes(id));
    // A separate hinge pin may contact only its own knuckle and the palm.
    if (!outer.length) {
      if (other.length !== 1) return;
      continue;
    }
    if (outer.length !== 1 || other.length !== links.length / 3) return;
    fingers.set(joint, outer[0]);
  }
  const ends = [...fingers.values()];
  if (fingers.size !== 3 || new Set(ends).size !== 3) return;
  for (const [joint, end] of fingers) {
    if (contacts.neighbors(joint).some((id) => fingers.has(id))) return;
    // Two curled fingertips can meet. Any other attachment is ambiguous.
    if (
      contacts.neighbors(end).some((id) => id !== joint && !ends.includes(id))
    )
      return;
  }
  return fingers;
}

/** Invoked after rejecting other measured or closed-end barrel candidates. */
export function articulatedClaw(
  mesh: IStripMesh,
  gun: ICandidate,
  others: readonly ICandidate[],
): boolean {
  const housing = gun.support;
  if (
    housing === undefined ||
    !others.length ||
    others.length > 3 ||
    new Set(others.map((c) => c.shell)).size !== others.length ||
    gun.reach < 2 * Math.max(gun.width, gun.height)
  )
    return false;
  const casing = mesh.shells[housing];
  if (
    ![0, 2].every((i) => casing.lo[i] < gun.lo[i] && casing.hi[i] > gun.hi[i])
  )
    return false;
  const contacts = new ShellContacts(mesh);
  const supports = contacts.neighbors(gun.shell);
  if (supports.length !== 1 || supports[0] !== housing) return false;
  const parents = contacts.neighbors(housing).filter((id) => id !== gun.shell);
  if (parents.length !== 1) return false;
  const arm = parents[0],
    forearm = mesh.shells[arm];
  if ([0, 1, 2].some((i) => span(forearm, i) <= span(casing, i))) return false;
  // The wrist is on the same forearm as the gun, beyond the casing.
  const palms = contacts
    .neighbors(arm)
    .filter(
      (id) =>
        id !== housing &&
        mesh.shells[id].hi[1] > forearm.hi[1] &&
        others.every(
          (c) =>
            c.support !== undefined &&
            contacts.neighbors(id).includes(c.support),
        ),
    );
  if (palms.length !== 1) return false;
  const hand = fingersAtPalm(contacts, palms[0], arm);
  if (!hand || others.some((c) => hand.get(c.support!) !== c.shell))
    return false;
  const shapes: NonNullable<ReturnType<typeof digit>>[] = [];
  for (const [joint, end] of hand) {
    const shape = digit(mesh, joint, end);
    if (!shape) return false;
    shapes.push(shape);
  }
  return (['radius', 'area'] as const).every((k) => {
    const values = shapes.map((s) => s[k]);
    return Math.min(...values) >= 0.96 * Math.max(...values);
  });
}
