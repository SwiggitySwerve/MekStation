/**
 * Saves a finished co-op mission to the Replay Library from the match's stored
 * events. A mission that hid anything from its players is not saved: who may
 * see that after the battle is not decided.
 */
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { IGameCreatedPayload } from '@/types/gameplay';

import { hiddenInformation } from '@/lib/multiplayer/server/matchRecordOpenness';
import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
import { publishServerReplay } from '@/lib/replay-library/publishServerReplay';
import { buildEncounterMeta } from '@/services/encounter/encounterToGameSession';
import {
  readHostedEncounterRow,
  readLinkedEncounterId,
} from '@/services/encounter/hostedEncounterCompletion';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { deriveState } from '@/utils/gameplay/gameState';
import { itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

/**
 * The library entry is named after the encounter linked to the match, so an
 * unlinked match is not saved. Never throws: the match is already closed, and a
 * failure is only logged.
 */
export async function publishCoopReplay(
  store: IMatchStore,
  meta: IMatchMeta,
): Promise<void> {
  const { matchId } = meta;
  try {
    // Loaded on demand: `matchCompletion` imports this module the same way.
    const { readEffectiveCommittedEvents } = await import('./matchCompletion');
    const events = await readEffectiveCommittedEvents(store, matchId);
    if (!events || !hasCommittedGameEnded(events)) return;
    const state = deriveState(matchId, events);
    const entries = events.map((event) => ({
      sequence: event.sequence,
      event,
    }));
    if (meta.config.fogOfWar || hiddenInformation(entries, state)) return;
    const db = getSQLiteService().getDatabase();
    const encounterId = readLinkedEncounterId(db, matchId);
    const encounter = encounterId
      ? readHostedEncounterRow(db, encounterId)
      : null;
    if (!encounter) {
      logger.warn(`[coop-replay] match ${matchId} has no linked encounter`);
      return;
    }
    const { units } = itemAt(events, 0).payload as IGameCreatedPayload;
    await publishServerReplay(
      events,
      state,
      buildEncounterMeta(encounter, units),
    );
  } catch (error) {
    logger.error(`[coop-replay] match ${matchId} was not saved`, error);
  }
}
