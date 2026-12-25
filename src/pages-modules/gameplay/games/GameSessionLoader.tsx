/**
 * The battle screen for its own page and for Quick Game. It holds the map and
 * the rules, so the page fetches it on demand: a route change waits only for a
 * page's own code, and one that takes several seconds becomes a full page load
 * (`_app.tsx`), which starts the battle's screen over.
 */
import dynamic from 'next/dynamic';

import { QuickGameScreenLoading } from '@/components/quickgame/QuickGameScreenLoading';

export const loadGameSession = () => import('./GameSessionPage');

export const GameSession = dynamic(loadGameSession, {
  loading: ({ error, retry }) => (
    <QuickGameScreenLoading
      fullPage
      message="Loading game session..."
      error={error}
      retry={retry}
    />
  ),
});
