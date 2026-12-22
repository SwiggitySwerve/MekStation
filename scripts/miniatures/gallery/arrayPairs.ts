/**
 * Eight four-tube receivers share a muzzle plane but sit on the actual
 * breastplate at each detail level. Preserve each measured contact when
 * binding the artist pieces and replaying the worker's evidence.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IPairedBattery } from './torsoBattery';
import type { IRemoval } from './types';

function receiver(root: IRemoval) {
  const { axis, stockPiece } = root;
  if (
    !axis ||
    root.rear ||
    root.kind !== 'shell' ||
    root.sleeveWells !== 4 ||
    root.width !== axis.width ||
    root.height !== axis.height ||
    root.reach !== axis.reach ||
    !isDeepStrictEqual(
      root.center,
      applyFrame(axis.frame, [0, -axis.reach, 0]),
    ) ||
    stockPiece?.style !== 'machine-gun.s1' ||
    !('shells' in stockPiece) ||
    stockPiece.shells.length !== 5 ||
    stockPiece.casingCuts?.length !== 2
  )
    return;
  return { axis, cuts: stockPiece.casingCuts };
}

export function pairedDiamondReceivers(
  pairs: ReadonlyMap<IRemoval, IRemoval>,
): IPairedBattery['fitted'] | undefined {
  const rows = Array.from(pairs).filter(([, root]) => root.sleeveWells === 4);
  if (
    rows.length !== 8 ||
    ![L.LEFT_TORSO, L.RIGHT_TORSO].every(
      (side) => rows.filter(([, root]) => root.location === side).length === 4,
    )
  )
    return;
  const fitted = new Map<IRemoval, { studio: IRemoval; board: IRemoval }>();
  for (const [board, studio] of rows) {
    const a = receiver(studio),
      b = receiver(board);
    if (
      !a ||
      !b ||
      a.axis.width !== b.axis.width ||
      a.axis.height !== b.axis.height ||
      !isDeepStrictEqual(a.axis.frame, b.axis.frame) ||
      !isDeepStrictEqual(a.cuts, b.cuts) ||
      Math.abs(a.axis.reach - b.axis.reach) > a.axis.width / 6
    )
      return;
    fitted.set(board, { studio, board });
  }
  return fitted;
}
