/**
 * Planner capabilities for a hosted lobby match: the seat this identity
 * occupies names the side (several for a shared computer), and a lobby match records no campaign
 * assignments, so built-ins adapt as the host adapts them.
 */
import { useMemo } from 'react';

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import {
  NO_ASSIGNED_CATALOG_UNITS,
  type IHostedBattleRoster,
} from '@/lib/multiplayer/hostedMovementCapabilities';
import { localSidesFromSeats } from '@/lib/multiplayer/turnOwnership';

import { useHostedBattleRoster } from './useHostedMovementCapabilities';

export function useLobbyBattleRoster(
  session: IGameSession | null,
  seats: readonly IMatchSeat[] | undefined,
  playerId: string | undefined,
): IHostedBattleRoster | undefined {
  const viewer = useMemo(
    () => localSidesFromSeats(seats ?? [], playerId),
    [seats, playerId],
  );
  return useHostedBattleRoster({
    session,
    viewer,
    assigned: NO_ASSIGNED_CATALOG_UNITS,
  });
}
