/**
 * Who commands whose units of a shared battle, for the screen. The order
 * controls close while a teammate's unit is the active one. The server
 * refuses such an order anyway; this keeps the player from finding out.
 */
import { useMemo, type ReactElement } from 'react';

import type {
  GameSide,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IAwayState } from '@/types/multiplayer/Protocol';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  commandsAnyUnit,
  mayCommandUnit,
  seatUnitOwners,
  concessionVotes,
  playersWhoFight,
  unitCommander,
  type UnitOwners,
} from '@/lib/multiplayer/unitCommand';
import {
  COMMAND_RETURNS_REASON,
  commanderName,
  teammateActiveReason,
  unitControlMessages,
} from '@/lib/multiplayer/unitControlNotice';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSession';
import { battleUnits } from '@/utils/gameplay/gameState/reinforcementState';

import type { IConcession } from './NetworkedGameSurface.concede';

import { BattleMessage } from '../gameplay/compactBattle/BattleWindow';
import { isHere, isReconnecting } from './NetworkedGameSurface.away';

interface ICrewCommandInput {
  readonly session: IGameSession | null;
  /** Recorded owners of a hosted co-op mission; absent, the seats say it. */
  readonly missionOwners: UnitOwners | undefined;
  readonly seats: readonly IMatchSeat[];
  readonly localSide: GameSide | null;
  readonly playerId: string;
  readonly hostPlayerId: string | null | undefined;
  readonly gate: CommandAvailability;
  /** A background refresh must not displace an existing teammate explanation. */
  readonly backgroundRecovery: boolean;
  readonly away?: IAwayState | undefined;
  /** Seats whose player has no connection. */
  readonly disconnectedSlots?: readonly string[] | undefined;
}

export interface ICrewCommand {
  readonly owners: UnitOwners;
  /** Whether this player may give the unit orders, as far as the crew goes. */
  readonly commands: (unitId: string) => boolean;
  /** Who commands a unit of this side that is not this player's to order. */
  readonly commandedBy: (unitId: string) => string | undefined;
  /** Who the battle waits for while a teammate's unit is the active one. */
  readonly waitingFor: string | undefined;
  /** The incoming gate, closed as well while this player has nothing to order. */
  readonly gate: CommandAvailability;
  /** The unit control notice already gives the reason for the closed gate. */
  readonly explained: boolean;
  /** How this player gives up for the side, alone or with teammates. */
  readonly concession: IConcession;
  /** In a mission only the host has a concede control. */
  readonly hidesConcede: boolean;
  /** The host of a mission, who concedes it for everyone, units or none. */
  readonly leadsMission: boolean;
  /**
   * The connection lets nothing be sent. A teammate's or a rival's active
   * unit does not close it, so it is the gate for conceding.
   */
  readonly offline: boolean;
}

/** A null side is a spectator: they read who commands what, and order nothing. */
export function useCrewCommand({
  session,
  missionOwners,
  seats,
  localSide,
  playerId,
  hostPlayerId,
  gate,
  backgroundRecovery,
  away,
  disconnectedSlots,
}: ICrewCommandInput): ICrewCommand {
  return useMemo(() => {
    const owners = missionOwners ?? seatUnitOwners(seats, session?.units ?? []);
    const units = session ? battleUnits(session.currentState) : {};
    const commands = (unitId: string): boolean =>
      mayCommandUnit(owners, units, unitId, playerId) !== false;
    const commandedBy = (unitId: string): string | undefined => {
      const commander = unitCommander(owners, units, unitId);
      return commander === undefined ||
        commander === playerId ||
        units[unitId]?.side !== localSide
        ? undefined
        : commanderName(seats, commander, hostPlayerId);
    };
    const active = session?.currentState.sequencedTurns
      ? getActivePhaseUnitId(session)
      : null;
    const waitingFor = active === null ? undefined : commandedBy(active);
    const awaitsReturn =
      Array.from(owners.values()).includes(playerId) &&
      !commandsAnyUnit(owners, units, playerId);
    const refusal =
      (waitingFor && owners.get(active ?? '') === playerId) ||
      (active === null && awaitsReturn)
        ? COMMAND_RETURNS_REASON
        : waitingFor && teammateActiveReason(waitingFor);
    return {
      owners,
      commands,
      commandedBy,
      waitingFor,
      explained: refusal === COMMAND_RETURNS_REASON,
      gate:
        (gate.available || backgroundRecovery) && refusal && localSide !== null
          ? { available: false, reason: refusal }
          : gate,
      // A mission has its own rule: only the host gives up, for everyone.
      hidesConcede: !!missionOwners && playerId !== hostPlayerId,
      leadsMission: !!missionOwners && playerId === hostPlayerId,
      offline: !gate.available,
      concession:
        missionOwners || localSide === null
          ? { kind: 'alone' }
          : together(localSide),
    };

    function together(side: GameSide): IConcession {
      const fighting = playersWhoFight(
        owners,
        units,
        side,
        isHere({ seats, away, disconnectedSlots }),
      );
      const votes = concessionVotes(away?.votes ?? [], seats, side);
      const agreed = votes.map(({ by }) => by);
      const others = fighting.filter((id) => id !== playerId);
      const open = others.filter((id) => !agreed.includes(id));
      if (agreed.length === 0)
        return others.length === 0 ? { kind: 'alone' } : { kind: 'propose' };
      const names = (ids: readonly string[]) =>
        ids.map((id) => commanderName(seats, id, hostPlayerId));
      return {
        kind: 'open',
        proposalNumber: votes[0]?.proposalNumber ?? 1,
        agreed: agreed.includes(playerId),
        answers: fighting.includes(playerId) || agreed.includes(playerId),
        by: names(agreed.filter((id) => id !== playerId)),
        open: names(open),
        reconnecting: names(
          open.filter((id) =>
            isReconnecting({ seats, away, disconnectedSlots }, id),
          ),
        ),
      };
    }
  }, [
    session,
    missionOwners,
    seats,
    localSide,
    playerId,
    hostPlayerId,
    gate,
    backgroundRecovery,
    away,
    disconnectedSlots,
  ]);
}

export function UnitControlNotice({
  session,
  owners,
  seats,
  playerId,
  hostPlayerId,
  unitName,
  away,
}: {
  readonly session: IGameSession;
  readonly owners: UnitOwners;
  readonly seats: readonly IMatchSeat[];
  readonly playerId: string;
  readonly hostPlayerId: string | null | undefined;
  readonly unitName: (unitId: string) => string;
  readonly away?: IAwayState | undefined;
}): ReactElement {
  const notices = unitControlMessages({
    session,
    owners,
    seats,
    playerId,
    hostPlayerId,
    unitName,
    markedAway: away?.marked.includes(playerId),
  });
  return (
    <>
      {/* Keep the live region mounted before a handover and outside the
          folded list. Only this region announces changes to the crew. */}
      <span
        role="status"
        className="sr-only"
        data-testid="unit-control-announcement"
      >
        {notices.map(({ text }) => text).join(' ')}
      </span>
      {notices.map(({ text, restored }) => (
        <BattleMessage
          priority={restored ? 'news' : 'waiting'}
          key={text}
          aria-live="off"
          data-testid="unit-control-notice"
        >
          <span className="flex items-start gap-2">
            <AppIcon
              name={restored ? 'check-circle' : 'players'}
              size="inline"
              className={restored ? 'text-emerald-300' : 'text-amber-300'}
            />
            {text}
          </span>
        </BattleMessage>
      ))}
    </>
  );
}
