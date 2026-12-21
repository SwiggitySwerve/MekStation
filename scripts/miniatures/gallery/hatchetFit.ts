/**
 * Rigid trial poses only. The detached donor is retained alongside the
 * fitted piece, and the hand contacts are verified after ranged removal.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  composeFrames,
  IDENTITY_FRAME,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';

import type { IHeldTool } from './heldTool';

import { galleryBounds } from './stripMesh';
import { continuousToolClearance } from './toolClearance';
import { clearsLegs } from './toolGrip';

type Pose = Pick<IHeldTool, 'body' | 'tool' | 'grip'>;
interface ITurned extends Pose {
  readonly originalTool: IHeldTool['tool'];
  readonly sourceToFit: IFrame;
  readonly adjustment: number;
}

/** Rotate about the pivot's forward axis. A standing pose alone cannot
 * exclude a handle crossing the knee between two stops. */
export function turnFit(
  held: IHeldTool,
  adjustment: number,
  pivot?: IFrame,
): (IHeldTool & ITurned) | undefined;
export function turnFit(
  held: Pose,
  adjustment: number,
  pivot?: IFrame,
): ITurned | undefined;
export function turnFit(
  held: Pose,
  adjustment: number,
  pivot: IFrame = { ...IDENTITY_FRAME, origin: held.grip.origin },
): ITurned | undefined {
  const turn = composeFrames(pivot, {
    ...IDENTITY_FRAME,
    up: [Math.sin(adjustment), 0, Math.cos(adjustment)],
  });
  const sourceToFit = composeFrames(turn, invertFrame(pivot));
  const tool = transformByFrame(held.tool, sourceToFit);
  if (
    continuousToolClearance(held.body, tool) <= 0 ||
    !clearsLegs(held.body, tool)
  )
    return;
  return {
    ...held,
    originalTool: held.tool,
    sourceToFit,
    adjustment,
    tool,
    grip: composeFrames(sourceToFit, held.grip),
  };
}

/** On a lowered axe, roll around the blade axis near the top finger to
 * tip the handle away from the leg. Both meshes use the same 12-degree
 * trial with a pivot 2% of body height above the grip along the shaft. */
export function fitLeftHatchet(held: IHeldTool): IHeldTool | undefined {
  if (continuousToolClearance(held.body, held.tool) > 0)
    return clearsLegs(held.body, held.tool) ? held : undefined;
  if (held.grip.up[1] <= held.grip.up[2]) return;
  const pivot = composeFrames(held.grip, {
    ...IDENTITY_FRAME,
    origin: [0, 0, galleryBounds(held.body).height * 0.02],
  });
  return turnFit(held, Math.PI / 15, pivot);
}
