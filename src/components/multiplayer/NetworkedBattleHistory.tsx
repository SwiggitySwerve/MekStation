import React, { useMemo } from 'react';

import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { EventLogDisplay } from '@/components/gameplay/EventLogDisplay';
import { displayMovementRejections } from '@/components/gameplay/GameplayLayout.fogEvents';
import { buildEventActorLookup } from '@/components/gameplay/GameplayLayout.viewModel';
import { revealedWeaponNames } from '@/components/gameplay/turnSequence/shotSummary';

export interface INetworkedBattleHistoryProps {
  /** The mirrored session; read only for unit names and the fog setting. */
  readonly session: IGameSession;
  /**
   * The events the server delivered to this viewer. The log shows these
   * only, never `session.events`.
   */
  readonly events: readonly IGameEvent[];
}

/**
 * The networked battle's history: the shared floating event log as an
 * uncontrolled icon drawer. The server already redacted the delivered
 * events; under fog, movement rejections that could name a hidden
 * occupant's hex are shown as the same safe display copy the local battle
 * page uses, so neither rows nor search hint at the occupant.
 *
 * @spec openspec/specs/fog-of-war/spec.md
 */
export function NetworkedBattleHistory({
  session,
  events,
}: INetworkedBattleHistoryProps): React.ReactElement {
  const fogOfWar = session.config.fogOfWar === true;
  const shown = useMemo(
    () => (fogOfWar ? displayMovementRejections(events) : events),
    [events, fogOfWar],
  );
  const weaponLookup = useMemo(() => revealedWeaponNames(shown), [shown]);
  const actorLookup = useMemo(
    () => buildEventActorLookup(session.units),
    [session.units],
  );
  return (
    <EventLogDisplay
      events={shown}
      actorLookup={actorLookup}
      weaponLookup={weaponLookup}
      floating
      collapsed
    />
  );
}
