/**
 * A forearm sleeve can be cast in one piece with the elbow. Keep the brace
 * and seal the sleeve just ahead of it when detaching the forward shells.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { envelope } from './repairArm';
import { backs } from './stripCandidates';

type Shells = IStripMesh['shells'];

export function fusedSleeveCut(
  mesh: IStripMesh,
  wrist: ISectionCut,
  limb: Shells,
  distal: Shells,
  elbow: Shells,
  sockets: readonly IRemoval[],
  pad: number,
): ISectionCut | undefined {
  const [sleeve] = elbow;
  const [socket] = sockets;
  if (
    elbow.length !== 1 ||
    sockets.length !== 1 ||
    socket.rear ||
    socket.kind !== 'wells' ||
    !socket.axis ||
    socket.axis.frame.forward[1] < 0.99 ||
    !distal.some((s) => backs(mesh, s, socket))
  )
    return;

  // The socket carrier enters the sleeve from the front. Other elbow
  // parts must finish behind the rear edge of every removable shell.
  const shoulder = limb.filter((s) => s !== sleeve && !distal.includes(s));
  const heel = Math.min(...distal.map((s) => s.lo[1]));
  const brace = Math.max(...shoulder.map((s) => s.hi[1]));
  const y = brace + pad;
  if (sleeve.lo[1] >= 0 || sleeve.hi[1] <= heel || brace <= 0 || y >= heel)
    return;

  const moving = [sleeve, ...distal];
  const { lo, hi } = envelope(moving);
  const bounds = {
    lo: [lo[0] - pad, lo[1] - pad, lo[2] - pad],
    hi: [hi[0] + pad, hi[1] + pad, hi[2] + pad],
  } as const;
  // Reject even a partial overlap with an unrelated shell. A closed
  // cap alone cannot prove we left the neighboring armor untouched.
  if (
    mesh.shells.some(
      (s) =>
        !moving.includes(s) &&
        s.hi[1] >= y &&
        s.lo.every((v, i) => v <= bounds.hi[i] && s.hi[i] >= bounds.lo[i]),
    )
  )
    return;
  return {
    ...wrist,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point: [0, y, 0], normal: wrist.plane.normal },
    bounds,
    clipBounds: true,
  };
}
