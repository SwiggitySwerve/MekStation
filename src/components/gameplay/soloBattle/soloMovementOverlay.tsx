/**
 * Map overlays for the active local mover on Solo Operations. Bands and
 * contours come from the shared turn-sequence model; this module only picks
 * which unit and which reachable sets feed it.
 */
import React, { useMemo } from 'react';

import type { IGameSession, IHexGrid } from '@/types/gameplay';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';

import {
  buildMovementBands,
  type IMovementBandCell,
} from '@/lib/battle-session/planning/movementBands';
import { MovementType } from '@/types/gameplay';

import { MovementBands } from '../turnSequence/MovementBandsLayer';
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

export interface ISoloMovementOverlayProps {
  readonly session: IGameSession;
  readonly capabilities: ReadonlyMap<string, IMovementCapability>;
  readonly grid: IHexGrid;
  /** The active local mover while its orders are open, else null. */
  readonly moverId: string | null;
}

/** Bands for the active mover. */
export function SoloMovementOverlay({
  session,
  capabilities,
  grid,
  moverId,
}: ISoloMovementOverlayProps): React.ReactElement {
  const bands = useMemo(
    () =>
      moverId ? soloMovementBands(session, capabilities, moverId, grid) : [],
    [moverId, session, capabilities, grid],
  );
  return <MovementBands cells={bands} />;
}
