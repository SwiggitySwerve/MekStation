import type { GameSide, IMovementRangeHex, IUnitToken } from '@/types/gameplay';

import { resolveMovementBandMode } from '@/lib/battle-session/planning/movementBands';
import { TokenUnitType } from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';

import { isTokenVisibleToViewer } from '../fogVisibility';
import {
  CameraFitRole,
  type ICameraFitHex,
} from './useMapInteraction.focusPlacement';

/** `side` is null for a watcher, whose camera may follow either side. */
export function isFocusableAlly(
  token: IUnitToken,
  side: GameSide | null,
): boolean {
  return (
    isTokenVisibleToViewer(token) &&
    (side === null || token.side === side) &&
    !token.isDestroyed &&
    !(token.unitType === TokenUnitType.BattleArmor && token.mountedOn)
  );
}

/** A camera target has no command authority. Never frame a teammate using
 * the acting unit's moves, or use a live position for a hidden contact.
 * The acting unit's adjacent visible teammates are marked clear-only: the
 * fit keeps them out from under corner controls without framing them. */
export function unitFocusHexes(
  tokens: readonly IUnitToken[],
  id: string | null,
  movementActor: string | null,
  range: readonly IMovementRangeHex[],
  side: GameSide | null,
): readonly ICameraFitHex[] {
  if (!id) return [];
  const token = tokens.find((t) => t.unitId === id);
  if (!token || !isFocusableAlly(token, side)) return [];
  const origin = token.position;
  if (id !== movementActor) return [origin];
  const neighbours = tokens
    .filter(
      (t) =>
        t.unitId !== id &&
        isFocusableAlly(t, side) &&
        hexDistance(t.position, origin) === 1,
    )
    .map(
      (t): ICameraFitHex => ({ ...t.position, fitRole: CameraFitRole.Clear }),
    );
  return [
    origin,
    ...range.filter((h) => resolveMovementBandMode(h)).map((h) => h.hex),
    ...neighbours,
  ];
}
