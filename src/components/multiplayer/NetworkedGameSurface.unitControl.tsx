/**
 * Co-op mission: says who commands whose units, and closes the order
 * controls while a teammate's unit is the active one. The server refuses
 * such an order anyway; this keeps the player from having to find out.
 *
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */
import { useMemo, type ReactElement } from 'react';

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';

import {
  unitCommander,
  type UnitOwners,
} from '@/lib/multiplayer/coopUnitControl';
import {
  TEAMMATE_ACTIVE_REASON,
  unitControlNotices,
} from '@/lib/multiplayer/unitControlNotice';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSession';

interface ICrewCommandInput {
  readonly session: IGameSession | null;
  /** Absent for every match but a hosted co-op mission. */
  readonly owners: UnitOwners | undefined;
  readonly playerId: string;
  readonly gate: CommandAvailability;
}

export interface ICrewCommand {
  /** Whether this player may give the unit orders, as far as the crew goes. */
  readonly commands: (unitId: string) => boolean;
  /** The incoming gate, closed as well while a teammate's unit is active. */
  readonly gate: CommandAvailability;
}

export function useCrewCommand({
  session,
  owners,
  playerId,
  gate,
}: ICrewCommandInput): ICrewCommand {
  return useMemo(() => {
    const commands = (unitId: string): boolean => {
      const commander =
        session && owners
          ? unitCommander(owners, session.currentState.units, unitId)
          : undefined;
      return commander === undefined || commander === playerId;
    };
    const active =
      session && owners && session.currentState.sequencedTurns
        ? getActivePhaseUnitId(session)
        : null;
    return {
      commands,
      gate:
        gate.available && active !== null && !commands(active)
          ? { available: false, reason: TEAMMATE_ACTIVE_REASON }
          : gate,
    };
  }, [session, owners, playerId, gate]);
}

export function UnitControlNotice({
  session,
  owners,
  playerId,
  hostPlayerId,
  unitName,
}: {
  readonly session: IGameSession;
  readonly owners: UnitOwners | undefined;
  readonly playerId: string;
  readonly hostPlayerId: string | null | undefined;
  readonly unitName: (unitId: string) => string;
}): ReactElement {
  const notices = owners
    ? unitControlNotices({ session, owners, playerId, hostPlayerId, unitName })
    : [];
  // The live region stays mounted, so a sentence that arrives is announced.
  return (
    <div
      data-testid="unit-control-notice"
      role="status"
      className="flex flex-col gap-1"
    >
      {notices.map((notice) => (
        <p
          key={notice}
          className="rounded-md border border-amber-700/60 bg-amber-950/90 px-3 py-2 text-sm text-amber-100"
        >
          {notice}
        </p>
      ))}
    </div>
  );
}
