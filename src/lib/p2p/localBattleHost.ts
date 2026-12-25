/**
 * Gives local battles the browser's match log and error toast. `_app.tsx`
 * imports this file for its effect, so it runs before any page does; a test
 * that reads what a battle saved imports it too.
 *
 * The match log checks events against the schemas of every battle event. Every
 * page would carry those, so the log is fetched when a battle first uses it.
 */
import type { IInteractiveMatchLog } from '@/engine/InteractiveSession.host';

import { toast } from '@/components/shared/Toast';
import { setInteractiveSessionHost } from '@/engine/InteractiveSession.host';

let fetched: Promise<IInteractiveMatchLog> | undefined;

/**
 * One promise for all callers, so calls reach the log in the order they were
 * made. A failed fetch rejects the calls that waited for it, which the battle
 * reports as a failed save, and the next call fetches again.
 */
function matchLog(): Promise<IInteractiveMatchLog> {
  fetched ??= import('@/lib/p2p/matchLogStorage').then(
    (module) => module.matchLogStorage,
    (error: unknown) => {
      fetched = undefined;
      throw error;
    },
  );
  return fetched;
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
    acknowledgeOutcomePublication: async (...args) =>
      (await matchLog()).acknowledgeOutcomePublication(...args),
  },
  showError: (message) => toast({ message, variant: 'error' }),
});
