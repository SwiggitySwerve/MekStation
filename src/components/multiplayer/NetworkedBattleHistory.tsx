import React, { useMemo } from 'react';

import type { GameSide, IGameEvent, IGameSession } from '@/types/gameplay';
import type { IWentBackTo } from '@/types/multiplayer/Protocol';

import { useFindRows } from '@/components/gameplay/battleLog/useFindRows';
import { EventLogDisplay } from '@/components/gameplay/EventLogDisplay';
import {
  displayMovementRejections,
  withoutOthersRefusedMoves,
} from '@/components/gameplay/GameplayLayout.fogEvents';
import { buildEventActorLookup } from '@/lib/battle-session/gameplayTokens';

export interface INetworkedBattleHistoryProps {
  /** While the drawer is visible the board can omit duplicate notices. */
  readonly collapsed?: boolean;
  readonly onCollapsedChange?: (collapsed: boolean) => void;
  /** The mirrored session; read only for unit names and the fog setting. */
  readonly session: IGameSession;
  /**
   * The events the server delivered to this viewer. The log shows these
   * only, never `session.events`.
   */
  readonly events: readonly IGameEvent[];
  /** The viewer's side; null for a watcher. */
  readonly side?: GameSide | null;
  /** Whether the viewer orders this unit; a spectator orders none. */
  readonly commands?: (unitId: string) => boolean;
  /** Where the game master last went back to. */
  readonly wentBackTo?: IWentBackTo | null;
}

const ordersNone = () => false;

/**
 * The networked battle's history: the shared floating event log as an
 * icon drawer. The server already redacted the delivered
 * events; under fog, movement rejections that could name a hidden
 * occupant's hex are shown as the same safe display copy the local battle
 * page uses, so neither rows nor search hint at the occupant.
 */
export function NetworkedBattleHistory({
  collapsed = true,
  onCollapsedChange,
  session,
  events,
  side = null,
  commands = ordersNone,
  wentBackTo,
}: INetworkedBattleHistoryProps): React.ReactElement {
  // A pause removes the drawer. Resume with the board and its notices visible.
  React.useEffect(() => () => onCollapsedChange?.(true), [onCollapsedChange]);
  const fogOfWar = session.config.fogOfWar === true;
  const shown = useMemo(() => {
    const own = withoutOthersRefusedMoves(events, commands);
    return fogOfWar ? displayMovementRejections(own) : own;
  }, [commands, events, fogOfWar]);
  const actorLookup = useMemo(
    () => buildEventActorLookup(session.units),
    [session.units],
  );
  return (
    <EventLogDisplay
      events={useFindRows(session, shown, side)}
      actorLookup={actorLookup}
      wentBackTo={wentBackTo}
      floating
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
    />
  );
}
