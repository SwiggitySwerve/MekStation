import type { GameSide, IMovementRangeHex, IUnitToken } from '@/types/gameplay';

import { resolveMovementBandMode } from '@/lib/battle-session/planning/movementBands';
import { TokenUnitType } from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';

import type { IBattleSurface } from '../compactBattle/BattleSurface';

import {
  isTokenVisibleToViewer,
  viewerKnownTokenHexes,
} from '../fogVisibility';
import {
  CameraFitRole,
  type ICameraFitHex,
} from './useMapInteraction.focusPlacement';

/** The camera and labels protect the same movement choices on small and shared boards. */
export function overviewMoverId(surface: IBattleSurface | null): string | null {
  return (surface?.phone || surface?.serverMode === 'hosted') &&
    !surface.finished
    ? surface.movementActor
    : null;
}

/** Only the viewer's contacts and reachable choices may affect framing.
 * The standalone rail frames destinations along with units. On a phone or shared
 * board they extend the initial view only where needed. */
export function overviewHexes(
  tokens: readonly IUnitToken[],
  range: readonly IMovementRangeHex[],
  edgeControls: boolean,
  overviewMover: string | null,
  command?: {
    readonly side: GameSide;
    readonly commandedBy: IBattleSurface['commandedBy'];
  },
): readonly ICameraFitHex[] {
  // An opponent across the map and another player's deployment should
  // not set the opening scale for a phone. Watching still fits both sides.
  const own =
    command &&
    tokens.filter(
      (t) =>
        isFocusableAlly(t, command.side) && !command.commandedBy?.(t.unitId),
    );
  const positions = viewerKnownTokenHexes(own?.length ? own : tokens);
  const mover = own?.find((t) => t.unitId === overviewMover);

  if ((!edgeControls && !overviewMover) || !positions.length) return positions;
  const destinations = range
    // On shared boards a fast unit can reach nearly every tile. Start with
    // three rings around the mover. Explicit Focus still fits the full range.
    .filter(
      (cell) =>
        cell.reachable &&
        (!mover || hexDistance(cell.hex, mover.position) <= 3),
    )
    .map(({ hex }) =>
      overviewMover ? { ...hex, fitRole: CameraFitRole.Destination } : hex,
    );
  return positions.concat(destinations);
}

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
