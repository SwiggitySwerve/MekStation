import { useMemo } from 'react';

import type { GameSide, IGameEvent, IGameSession } from '@/types/gameplay';

import { KnowledgeTrail } from '@/lib/battle-session/fogView/knowledgeTrail';
import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';

/**
 * The events for a battle log, with what `side` found out for itself. A view
 * brings that along. After the battle the whole record is shown, which does not
 * have it, so it is told again.
 */
export function useFindRows(
  { config, events: record }: Pick<IGameSession, 'config' | 'events'>,
  shown: readonly IGameEvent[],
  side: GameSide | null,
): readonly IGameEvent[] {
  const again =
    config.fogOfWar === true && side !== null && hasCommittedGameEnded(record);
  return useMemo(
    () => (again ? new KnowledgeTrail().withFinds(shown, record, side) : shown),
    [again, record, shown, side],
  );
}
