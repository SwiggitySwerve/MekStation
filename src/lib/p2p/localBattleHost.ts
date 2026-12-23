/**
 * Gives local battles the browser's match log and error toast. `_app.tsx`
 * imports this file for its effect, so it runs before any page does; a test
 * that reads what a battle saved imports it too.
 */
import { toast } from '@/components/shared/Toast';
import { setInteractiveSessionHost } from '@/engine/InteractiveSession.host';
import { matchLogStorage } from '@/lib/p2p/matchLogStorage';

setInteractiveSessionHost({
  matchLog: matchLogStorage,
  showError: (message) => toast({ message, variant: 'error' }),
});
