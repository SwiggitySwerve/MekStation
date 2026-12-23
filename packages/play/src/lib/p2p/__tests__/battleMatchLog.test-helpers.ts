/**
 * Gives battles the browser match log, as the web app's `localBattleHost.ts`
 * does, without its error toast. Import it for its effect in a test that reads
 * what a battle saved.
 */
import { setInteractiveSessionHost } from '@/engine/InteractiveSession.host';
import { matchLogStorage } from '@/lib/p2p/matchLogStorage';

setInteractiveSessionHost({
  matchLog: matchLogStorage,
  showError: () => {},
});
