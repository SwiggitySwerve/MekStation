/**
 * Quick Game Page
 * Entry point for quick session mode - standalone games without campaign persistence.
 */

import dynamic from 'next/dynamic';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { QuickGameScreenLoading } from '@/components/quickgame/QuickGameScreenLoading';
import { QuickGameWelcome } from '@/components/quickgame/QuickGameWelcome';
import {
  loadScreens,
  preloadQuickGame,
} from '@/pages-modules/gameplay/quick/quickGameLoaders';
import { QUICK_GAME_STORAGE_KEY } from '@/types/quickgame';

// The start screen is text and a button. Everything behind it is larger than
// the rest of the app's first load together, so it is fetched once this works.
const QuickGameScreens = dynamic(
  () => loadScreens().then((module) => module.QuickGameScreens),
  {
    loading: ({ error, retry }) => (
      <QuickGameScreenLoading
        fullPage
        message="Loading Quick Game..."
        error={error}
        retry={retry}
      />
    ),
  },
);

const EMPTY_STORE = '{"state":{"game":null}';

/**
 * Whether this tab's storage holds a game, without loading the store that
 * reads it. Anything unexpected counts as a game: the store then decides.
 */
function hasStoredGame(): boolean {
  try {
    const stored = window.sessionStorage.getItem(QUICK_GAME_STORAGE_KEY);
    return stored !== null && !stored.startsWith(EMPTY_STORE);
  } catch {
    return false;
  }
}

const neverChanges = () => () => undefined;

export default function QuickGamePage(): React.ReactElement {
  // The prerendered page always shows the start screen.
  const stored = useSyncExternalStore(neverChanges, hasStoredGame, () => false);
  const [opened, setOpened] = useState<'start' | 'resume' | null>(null);

  useEffect(() => {
    const leave = new AbortController();
    void preloadQuickGame(leave.signal);
    loadScreens().then(
      // A game the browser refused to store is only in the store.
      (screens) =>
        screens.hasQuickGame() && setOpened((now) => now ?? 'resume'),
      () => undefined,
    );
    return () => leave.abort();
  }, []);

  if (opened || stored) {
    return <QuickGameScreens startNow={opened === 'start'} />;
  }
  return <QuickGameWelcome onStart={() => setOpened('start')} />;
}
