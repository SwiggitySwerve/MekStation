/**
 * Why a unit still down after a fall cannot move on, on the shared battle
 * screen. The Stand Up order itself is one of the postures beside it.
 */
import React from 'react';

import { resolveMovementBandMode } from '@/lib/battle-session/planning/movementBands';
import { hexEquals } from '@/utils/gameplay/hexMath';

import type {
  IMovementComposerContext,
  IPosturePaletteEntry,
} from './composer.types';

import { useBattleSurface } from '../compactBattle/BattleSurface';

export function StandAgain({
  context: { unit, reach },
  entries,
}: {
  readonly context: IMovementComposerContext;
  readonly entries: readonly IPosturePaletteEntry[];
}): React.ReactElement | null {
  const surface = useBattleSurface();
  const canStand = entries.some(
    ({ action, disabled }) => action === 'STAND_UP' && !disabled,
  );
  if (!surface || !unit?.prone || !unit.movingOnAfterFall || !canStand) {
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
  return staysPut ? (
    <p role="status" className="text-tactical-warning text-xs">
      Not enough MP left to move. You can still stand up or hold position.
    </p>
  ) : null;
}
