/**
 * Measure a grip from a shaft passing through opposing palm and finger
 * contacts. The original print can be posed differently on every variant.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { frameErrors } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeldTool, IHeldToolInput } from './heldTool';

import { contactPoints, crosses, meshTree, sweptSeats } from '../mounts/checks';
import { barrelFaces } from './barrelAxis';
import { coversCircle, section } from './barrelSections';
import { distance } from './seats';
import { galleryBounds, type IStripMesh } from './stripMesh';
import { fragmentTree, shellTree } from './stripShellGeometry';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

/** A grip on a different print, variant or physical slot cannot establish
 * the matching hand. Compare the measured handle and blade directions too. */
export function pairedGrip(
  studio: IHeldTool | undefined,
  board: IHeldTool | undefined,
  height: number,
): Readonly<Record<MountLevel, IHeldTool>> | undefined {
  if (
    !studio ||
    !board ||
    studio.level !== MountLevel.Studio ||
    board.level !== MountLevel.Board ||
    studio.modelId !== board.modelId ||
    studio.sourceHash !== board.sourceHash ||
    studio.instanceId !== board.instanceId ||
    studio.equipmentId !== board.equipmentId ||
    studio.location !== board.location ||
    studio.owner !== board.owner ||
    !(height > 0) ||
    !Number.isFinite(height)
  )
    return;
  const { equipmentId } = studio;
  const within = (value: number, limit: number) =>
    equipmentId === 'hatchet' ? value <= limit : value < limit;
  const reach = height * (equipmentId === 'sword' ? 0.006 : 0.005);
  if (
    within(distance(studio.grip.origin, board.grip.origin), reach) &&
    within(distance(studio.grip.up, board.grip.up), 0.05) &&
    within(distance(studio.grip.forward, board.grip.forward), 0.1)
  )
    return { studio, board };
}

/** A tool is read only from the design's own print, studio level first. */
export function pairedOwnPrint(
  input: IHeldToolInput,
  instanceId: string,
  extract: (
    input: IHeldToolInput,
    level: MountLevel,
    instanceId: string,
  ) => IHeldTool | undefined,
): Readonly<Record<MountLevel, IHeldTool>> | undefined {
  if (input.asset.designId !== input.asset.id) return;
  const studio = extract(input, MountLevel.Studio, instanceId);
  const board = studio && extract(input, MountLevel.Board, instanceId);
  return pairedGrip(studio, board, galleryBounds(input.studio).height);
}

function opposedGrip(hits: readonly Vector3[], grip: IFrame): boolean {
  const forward = new Vector3(...grip.forward),
    up = new Vector3(...grip.up),
    right = new Vector3().crossVectors(forward, up),
    origin = new Vector3(...grip.origin);
  return coversCircle(
    hits.map((p) => {
      const v = p.clone().sub(origin);
      return Math.atan2(v.dot(forward), v.dot(right));
    }),
    Math.PI - 1e-6,
  );
}

/** Check every part of the assembled tool against the actual hand.
 * The shaft needs opposing contacts and may only touch that hand. */
export function inToolHand(
  mesh: IStripMesh,
  { hand, palm }: { readonly hand: readonly Shell[]; readonly palm: Shell },
  tool: Body,
  grip: IFrame,
): boolean {
  const tree = meshTree(tool);
  if (
    !hand.includes(palm) ||
    !crosses(tree, shellTree(mesh, palm.id)) ||
    crosses(
      tree,
      fragmentTree(
        mesh,
        mesh.shells.filter((s) => !hand.includes(s)),
      ),
    )
  )
    return false;
  return opposedGrip(contactPoints(tree, fragmentTree(mesh, hand)), grip);
}

/** The set of standing twists is closed under negation. Turn the legs
 * against the tool so the hand holding it never counts as an obstacle. */
export function clearsLegs(body: Body, tool: Body): boolean {
  const base = body
    .filter((s) => s.group === G.Lower)
    .map((s) => ({ ...s, group: G.Upper }));
  return (
    base.length > 0 &&
    !sweptSeats({ base }, [
      { seat: { id: 'held', parent: G.Lower }, mesh: tool },
    ]).length
  );
}

const xAxis = new Vector3(1, 0, 0),
  yAxis = new Vector3(0, 1, 0),
  zAxis = new Vector3(0, 0, 1);

/** Sections through the middle of the contact band give a
 * shaft axis independent of the blade. Confirm a round handle against
 * three more sections perpendicular to that measured axis. */
export function hatchetGrip(
  mesh: IStripMesh,
  shell: number,
  neighbors: readonly number[],
  axis: 'z' | 'y' = 'z',
): IFrame | undefined {
  const hits = contactPoints(
    shellTree(mesh, shell),
    fragmentTree(
      mesh,
      neighbors.map((id) => mesh.shells[id]),
    ),
  );
  if (!hits.length) return;
  const band = new Box3().setFromPoints(hits);
  const center = band.getCenter(new Vector3());
  const acrossAxis = axis === 'z' ? 'y' : 'z';
  const [normal, transverse] = axis === 'z' ? [zAxis, yAxis] : [yAxis, zAxis];
  const reach = band.max[axis] - band.min[axis];
  const faces = barrelFaces(mesh, { kind: 'shell', shell }, 1);
  const samples: Vector3[] = [];
  for (const fraction of [-0.2, -0.1, 0, 0.1, 0.2]) {
    const h = center[axis] + reach * fraction;
    const point = (x: number, t: number) =>
      axis === 'z' ? new Vector3(x, t, h) : new Vector3(x, h, t);
    const contour: [number, number][] = [];
    const slice = section(faces, normal, h, xAxis, transverse, contour);
    if (!slice) return;
    if (slice.height <= reach) {
      samples.push(point(slice.x, slice.z));
      continue;
    }
    // A tilted blade may share this height. Keep the loop through the
    // fingers only when there is a clear gap before the distant blade.
    const rim = new Box3();
    for (const [x, t] of contour) {
      const d = Math.hypot(x - center.x, t - center[acrossAxis]);
      if (d < reach * 0.55) rim.expandByPoint(point(x, t));
      else if (d < reach) return;
    }
    if (
      rim.isEmpty() ||
      rim.min.x === rim.max.x ||
      rim.min[acrossAxis] === rim.max[acrossAxis]
    )
      return;
    samples.push(rim.getCenter(new Vector3()));
  }
  const at = samples[2];
  const up = samples[4].clone().sub(samples[0]).normalize();
  const across = (v: Vector3) =>
    v
      .clone()
      .sub(at)
      .addScaledVector(up, -up.dot(v.clone().sub(at)));
  if (up[axis] < 0.7 || samples.some((p) => across(p).length() > reach * 0.02))
    return;
  const offsets = [...new Set(faces.flat())]
    .filter((p) => up.dot(p) > up.dot(at))
    .map(across);
  const radius = offsets.reduce((n, v) => Math.max(n, v.length()), 0);
  if (radius <= reach) return;
  const forward = offsets
    .filter((v) => v.length() > 0.95 * radius)
    .reduce((sum, v) => sum.add(v), new Vector3())
    .normalize();
  const right = new Vector3().crossVectors(forward, up);
  const frame = {
    origin: at.toArray(),
    up: up.toArray(),
    forward: forward.toArray(),
    scale: 1,
  };
  if (frameErrors(frame).length) return;
  for (const shift of [-0.15, 0, 0.15]) {
    const s = section(faces, up, up.dot(at) + shift * reach, right, forward);
    if (
      !s ||
      Math.abs(s.width - s.height) > 0.15 * s.width ||
      s.width < reach / 4 ||
      s.width > reach * 0.6 ||
      Math.hypot(s.x - right.dot(at), s.z - forward.dot(at)) > s.width * 0.1
    )
      return;
  }
  if (opposedGrip(hits, frame)) return frame;
}
