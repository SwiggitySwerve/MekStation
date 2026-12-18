/**
 * Planner capabilities for a hosted lobby match: the seat this identity
 * occupies names the side, and a lobby match records no campaign
 * assignments, so built-ins adapt as the host adapts them.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-movement-intent/spec.md
 */
import { useMemo } from 'react';

import type { NetworkedMovementCapabilities } from '@/components/multiplayer/NetworkedGameSurface.movementPlan';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { localSideFromSeats } from '@/lib/multiplayer/turnOwnership';

import {
  NO_ASSIGNED_CATALOG_UNITS,
  type IHostedBattleRoster,
} from './hostedMovementCapabilities';
import { useHostedBattleRoster } from './useHostedMovementCapabilities';

export function useLobbyBattleRoster(
  session: IGameSession | null,
  seats: readonly IMatchSeat[] | undefined,
  playerId: string | undefined,
): IHostedBattleRoster | undefined {
  const viewer = useMemo(
    () => (seats ? localSideFromSeats(seats, playerId) : null),
    [seats, playerId],
  );
  return useHostedBattleRoster({
    session,
    viewer,
    assigned: NO_ASSIGNED_CATALOG_UNITS,
  });
}

export function useLobbyMovementCapabilities(
  ...args: Parameters<typeof useLobbyBattleRoster>
): NetworkedMovementCapabilities | undefined {
  return useLobbyBattleRoster(...args)?.capabilities;
}
