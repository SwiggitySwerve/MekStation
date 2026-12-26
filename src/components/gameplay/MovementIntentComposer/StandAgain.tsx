/**
 * The next stand-up of a unit still down after a fall, as one of the plain
 * movement choices of the shared battle screen. Its other copy in the posture
 * list is hidden with that list while the plain choices show.
 */
import React from 'react';

import type { PostureActionType } from '@/types/gameplay';

import { resolveMovementBandMode } from '@/lib/battle-session/planning/movementBands';
import { hexEquals } from '@/utils/gameplay/hexMath';

import type {
  IMovementComposerContext,
  IPosturePaletteEntry,
} from './composer.types';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { PostureButton } from './PosturePalette';

export function StandAgain({
  context: { unit, reach },
  entries,
  onAddPosture,
}: {
  readonly context: IMovementComposerContext;
  readonly entries: readonly IPosturePaletteEntry[];
  readonly onAddPosture: (action: PostureActionType, mpCost: number) => void;
}): React.ReactElement | null {
  const surface = useBattleSurface();
  const entry = entries.find(
    ({ action, disabled }) => action === 'STAND_UP' && !disabled,
  );
  if (!surface || !unit?.prone || !unit.movingOnAfterFall || !entry) {
    return null;
  }
  // The map's own reading of the reach it draws.
  const staysPut =
    reach &&
    !reach.some(
      (cell) =>
        !hexEquals(cell.hex, unit.position) &&
        resolveMovementBandMode(cell) !== null,
    );
  return (
    <div className="pointer-events-auto flex items-center justify-center [&_button]:min-h-11 [&_button]:min-w-11 [&_button]:justify-center [&_button]:rounded-full [&_button]:px-3 [@container_battle_(orientation:portrait)]:w-11 [@container_battle_(orientation:portrait)]:justify-end">
      <PostureButton
        entry={entry}
        onAddPosture={onAddPosture}
        testId="stand-again"
      />
      {staysPut && (
        <p role="status" className="text-tactical-warning text-xs">
          Not enough MP left to move. You can still stand up or hold position.
        </p>
      )}
    </div>
  );
}
