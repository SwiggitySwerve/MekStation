/** Keep body facing in world space until the view applies its own camera.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IMechToken } from '@/types/gameplay';

import { MechPosture, type IMechPose } from '../tabletop/mechMeshGround';

export function miniaturePose(
  token: IMechToken,
  posture: MechPosture,
): IMechPose {
  const headingSteps = Number(token.facing);
  const turn =
    posture === MechPosture.Standing && token.secondaryFacing !== undefined
      ? (((token.secondaryFacing - headingSteps) % 6) + 6) % 6
      : 0;
  return { headingSteps, twistSteps: turn > 3 ? turn - 6 : turn, posture };
}
