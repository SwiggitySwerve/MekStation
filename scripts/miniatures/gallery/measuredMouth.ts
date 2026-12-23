/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

/** One tube or bore opening as the artist printed it. */
export interface IMeasuredMouth {
  readonly origin: FrameVec3;
  readonly direction: FrameVec3;
  readonly radius: number;
}
