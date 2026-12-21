/**
 * The hatchet shaft crosses the curled fingers, with a gap to the palm.
 * Require the entire hand chain and a shaft enclosed by that hand. This
 * must never waive the palm rule for the ordinary single-tool selector.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Ray, Vector3 } from 'three';

import {
  frameErrors,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';

import type { shieldArms } from './shieldArms';
import type { IStripMesh } from './stripMesh';

import { contactPoints, crosses, meshTree } from '../mounts/checks';
import { barrelFaces } from './barrelAxis';
import { coversCircle, firstHit, section } from './barrelSections';
import { turnFit } from './hatchetFit';
import { fragmentTree, shellTree } from './stripShellGeometry';
import { inToolHand } from './toolGrip';

type Hand = NonNullable<ReturnType<typeof shieldArms>>['left'];
type Mesh = Parameters<typeof shieldArms>[0];
const x = new Vector3(1, 0, 0),
  y = new Vector3(0, 1, 0),
  z = new Vector3(0, 0, 1);
export const gripDirections = 72;
export const shieldTurn = Math.PI / 12;

function contacts(mesh: IStripMesh, { hand }: Hand, tool: Mesh) {
  const tree = meshTree(tool);
  if (
    crosses(
      tree,
      fragmentTree(
        mesh,
        mesh.shells.filter((s) => !hand.includes(s)),
      ),
    )
  )
    return;
  const touching = hand.filter((s) => crosses(tree, shellTree(mesh, s.id)));
  const points = contactPoints(tree, fragmentTree(mesh, hand));
  if (!points.length) return;
  return { touching, points, band: new Box3().setFromPoints(points) };
}

/** Estimate the shaft from sections on both sides of the molding through
 * the fingers. A least-squares line through nine sections avoids using a
 * beveled ridge at the center as the direction of the whole handle. */
export function enclosedHatchet(
  mesh: IStripMesh,
  arm: Hand,
  tool: Mesh,
  original: IStripMesh,
  shell: number,
):
  | {
      readonly grip: IFrame;
      readonly gripDirections: number;
      readonly fingers: number;
    }
  | undefined {
  const measured = contacts(mesh, arm, tool);
  if (
    !measured ||
    measured.touching.length < 10 ||
    measured.touching.includes(arm.palm)
  )
    return;
  const { points, band } = measured;
  const faces = barrelFaces(original, { kind: 'shell', shell }, 1);
  const reach = band.max.z - band.min.z;
  const samples: Vector3[] = [];
  for (const t of [-0.4, -0.35, -0.3, -0.25, 0, 0.25, 0.3, 0.35, 0.4]) {
    const h = band.min.z + (0.5 + t) * reach;
    const cut = section(faces, z, h, x, y);
    if (!cut) return;
    samples.push(new Vector3(cut.x, cut.z, h));
  }
  const origin = samples
    .reduce((sum, p) => sum.add(p), new Vector3())
    .divideScalar(samples.length);
  const up = samples
    .reduce(
      (sum, p) => sum.addScaledVector(p.clone().sub(origin), p.z - origin.z),
      new Vector3(),
    )
    .normalize();
  const transverse = (p: Vector3) => {
    const d = p.clone().sub(origin);
    return d.addScaledVector(up, -d.dot(up));
  };
  if (up.z < 0.7 || samples.some((p) => transverse(p).length() > reach * 0.02))
    return;
  const blade = [...new Set(faces.flat())]
    .filter((p) => p.dot(up) > origin.dot(up))
    .map(transverse);
  const radius = Math.max(...blade.map((p) => p.length()));
  if (!(radius > reach)) return;
  const forward = blade
    .filter((p) => p.length() > 0.95 * radius)
    .reduce((sum, p) => sum.add(p), new Vector3())
    .normalize();
  const right = forward.clone().cross(up);
  const grip = {
    origin: origin.toArray(),
    forward: forward.toArray(),
    up: up.toArray(),
    scale: 1,
  };
  if (
    frameErrors(grip).length ||
    !coversCircle(
      points.map((p) => {
        const d = p.clone().sub(origin);
        return Math.atan2(d.dot(forward), d.dot(right));
      }),
      (2 * Math.PI) / 3,
    )
  )
    return;
  for (const shift of [-0.15, 0, 0.15]) {
    const cut = section(
      faces,
      up,
      up.dot(origin) + shift * reach,
      right,
      forward,
    );
    if (
      !cut ||
      cut.width < reach / 4 ||
      cut.width > reach * 0.6 ||
      Math.abs(cut.width - cut.height) > 0.15 * cut.width ||
      Math.hypot(cut.x - right.dot(origin), cut.z - forward.dot(origin)) >
        0.1 * cut.width
    )
      return;
  }
  // Finger joints leave small gaps in a single slice. Every direction must
  // find hand metal locally within the measured finger band.
  const hand = arm.hand.flatMap((s) =>
    barrelFaces(mesh, { kind: 'shell', shell: s.id }, 1),
  );
  for (let i = 0; i < gripDirections; i++) {
    const a = (i * 2 * Math.PI) / gripDirections;
    const direction = right
      .clone()
      .multiplyScalar(Math.cos(a))
      .addScaledVector(forward, Math.sin(a));
    if (
      ![0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45].some(
        (t) =>
          firstHit(
            new Ray(origin.clone().addScaledVector(up, t * reach), direction),
            hand,
          ) <
          reach / 2,
      )
    )
      return;
  }
  return { grip, gripDirections, fingers: measured.touching.length };
}

/** Straight pitch protects the knee but blocks the outer center laser.
 * Turn the shield out and up about its original hand contact. Check the
 * complete palm and all eleven finger shells again after the rigid turn. */
export function fittedShield(
  mesh: IStripMesh,
  arm: Hand,
  body: Mesh,
  tool: Mesh,
):
  | (NonNullable<ReturnType<typeof turnFit>> & { readonly contacts: number })
  | undefined {
  const start = contacts(mesh, arm, tool);
  if (!start || start.touching.length < 11) return;
  const pivot = {
    origin: start.band.getCenter(new Vector3()).toArray(),
    forward: [0.8, -0.6, 0] as const,
    up: [0, 0, 1] as const,
    scale: 1,
  };
  const fitted = turnFit({ body, tool, grip: pivot }, shieldTurn, pivot);
  if (!fitted || !inToolHand(mesh, arm, fitted.tool, fitted.grip)) return;
  const end = contacts(mesh, arm, fitted.tool);
  if (!end || end.touching.length !== arm.hand.length) return;
  return { ...fitted, contacts: end.touching.length };
}
