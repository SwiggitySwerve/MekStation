/**
 * Gives local battles the browser's match log and error toast. `_app.tsx`
 * imports this file for its effect, so it runs before any page does; a test
 * that reads what a battle saved imports it too.
 *
 * The match log checks events against the schemas of every battle event. Every
 * page would carry those, so the log is fetched when a battle first uses it.
 */
import type { MatchLogStorage } from '@/lib/p2p/matchLogStorage';
import type { IGameCreatedPayload } from '@/types/gameplay';

import { toast } from '@/components/shared/Toast';
import { setInteractiveSessionHost } from '@/engine/InteractiveSession.host';

let fetched: Promise<MatchLogStorage> | undefined;

/**
 * One promise for all callers, so calls reach the log in the order they were
 * made. A failed fetch rejects the calls that waited for it, which the battle
 * reports as a failed save, and the next call fetches again.
 */
function matchLog(): Promise<MatchLogStorage> {
  fetched ??= import('@/lib/p2p/matchLogStorage').then(
    (module) => module.matchLogStorage,
    (error: unknown) => {
      fetched = undefined;
      throw error;
    },
  );
  return fetched;
}

/**
 * A subscriber took the result. For a battle of a campaign that is half of it:
 * the owner of its receipt closes that once the server completed the encounter.
 */
async function acknowledge(
  matchId: string,
  terminalEventId: string,
): Promise<void> {
  const log = await matchLog();
  await log.flushPendingWrites();
  const ends = await log.getFirstAndLastEvent(matchId);
  const opening = ends?.[0].payload as IGameCreatedPayload | undefined;
  if (!opening?.config?.campaignId)
    return log.acknowledgeOutcomePublication(matchId, terminalEventId);
  const { closeTakenBattle } =
    await import('@/stores/campaign/campaignKeptBattles');
  await closeTakenBattle(matchId, terminalEventId);
}

setInteractiveSessionHost({
  matchLog: {
    appendEvent: async (...args) => (await matchLog()).appendEvent(...args),
    flushPendingWrites: async () => (await matchLog()).flushPendingWrites(),
    getEventsForMatch: async (...args) =>
      (await matchLog()).getEventsForMatch(...args),
    getLastSequence: async (...args) =>
      (await matchLog()).getLastSequence(...args),
    getMatchMetadata: async (...args) =>
      (await matchLog()).getMatchMetadata(...args),
    upsertMatchMetadata: async (...args) =>
      (await matchLog()).upsertMatchMetadata(...args),
    markMatchCompleted: async (...args) =>
      (await matchLog()).markMatchCompleted(...args),
    getOutcomePublication: async (...args) =>
      (await matchLog()).getOutcomePublication(...args),
    acknowledgeOutcomePublication: acknowledge,
  },
  showError: (message) => toast({ message, variant: 'error' }),
});
