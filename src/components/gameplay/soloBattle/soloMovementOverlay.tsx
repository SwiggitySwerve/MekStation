/**
 * Map overlays for the active local mover on Solo Operations. Bands and
 * contours come from the shared turn-sequence model; this module only picks
 * which unit and which reachable sets feed it.
 */
import React, { useMemo } from 'react';

import type {
  IGameEvent,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IUnitToken,
} from '@/types/gameplay';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';

import {
  buildMovementBands,
  type IMovementBandCell,
} from '@/lib/battle-session/planning/movementBands';
import { GameSide, MovementType } from '@/types/gameplay';

import { MovementBands } from '../turnSequence/MovementBandsLayer';
import {
  previewBackwardLegs,
  visibleMovementTraces,
} from '../turnSequence/movementTraceModel';
import { MovementTraces } from '../turnSequence/MovementTraces';
import { reachableDestinations } from './soloBattleBoard.model';

/** Walk and run reach drawn together, whichever mode the player picked. */
export function soloMovementBands(
  session: IGameSession,
  capabilities: ReadonlyMap<string, IMovementCapability>,
  unitId: string,
  grid: IHexGrid,
): readonly IMovementBandCell[] {
  const unit = session.currentState.units[unitId];
  if (!unit || !capabilities.has(unitId)) return [];
  const range = ([MovementType.Walk, MovementType.Run] as const).flatMap(
    (type) => reachableDestinations(session, capabilities, unitId, type, grid),
  );
  return buildMovementBands(range, unit.position);
}

/** Route previews belong to the active mover, not the inspected token. */
function tokensSelectingMover(
  tokens: readonly IUnitToken[],
  moverId: string | null,
): readonly IUnitToken[] {
  return tokens.map((token) => ({
    ...token,
    isSelected: token.unitId === moverId,
  }));
}

export interface ISoloMovementOverlayProps {
  readonly session: IGameSession;
  readonly capabilities: ReadonlyMap<string, IMovementCapability>;
  readonly grid: IHexGrid;
  /** The player's events as this viewer may see them. */
  readonly events: readonly IGameEvent[];
  readonly tokens: readonly IUnitToken[];
  /** The active local mover while its orders are open, else null. */
  readonly moverId: string | null;
  readonly previewPath?: readonly IHexCoordinate[];
  readonly previewMode: MovementType;
  /** The previewed move is walked backwards. */
  readonly previewBackward?: boolean;
}

/** Bands for the active mover under every visible route, pending or locked. */
export function SoloMovementOverlay({
  session,
  capabilities,
  grid,
  events,
  tokens,
  moverId,
  previewPath,
  previewMode,
  previewBackward,
}: ISoloMovementOverlayProps): React.ReactElement {
  const bands = useMemo(
    () =>
      moverId ? soloMovementBands(session, capabilities, moverId, grid) : [],
    [moverId, session, capabilities, grid],
  );
  return (
    <>
      <MovementBands cells={bands} />
      <MovementTraces
        traces={visibleMovementTraces(
          session.currentState,
          events,
          tokensSelectingMover(tokens, moverId),
          GameSide.Player,
          moverId ? previewPath : undefined,
          previewMode,
          undefined,
          previewBackwardLegs([], previewPath ?? [], previewBackward === true),
        )}
      />
    </>
  );
}
