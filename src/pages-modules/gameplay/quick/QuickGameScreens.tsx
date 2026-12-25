/**
 * Every Quick Game screen behind the start screen, with the game store. It
 * holds the equipment catalog and the battle engine, so the page fetches it
 * once its start screen works.
 */

import dynamic from 'next/dynamic';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { useEffect, useLayoutEffect } from 'react';

import { QuickGameReview } from '@/components/quickgame/QuickGameReview';
import { QuickGameScreenLoading } from '@/components/quickgame/QuickGameScreenLoading';
import { QuickGameSetup } from '@/components/quickgame/QuickGameSetup';
import { QuickGameWelcome } from '@/components/quickgame/QuickGameWelcome';
import { StepIndicator } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { useBattleWorkerEarly } from '@/hooks/useBattleWorkerEarly';
import {
  useQuickGameSelector,
  useQuickGameStore,
} from '@/stores/useQuickGameStore';
import { QuickGameStep } from '@/types/quickgame';

import { loadPlay, loadResults, preloadQuickGame } from './quickGameLoaders';

/** Whether a battle is being resolved without the player, straight to its results. */
function isAutoResolving(): boolean {
  const { game } = useQuickGameStore.getState();
  return game?.step === QuickGameStep.Playing && !game.activeTacticalSession;
}

/** Tries the battle's screen again, and the battle itself if that failed too. */
function retryPlay(retry?: () => void): void {
  const { error, startBattle } = useQuickGameStore.getState();
  if (error && isAutoResolving()) void startBattle();
  retry?.();
}

const QuickGamePlay = dynamic(
  () => loadPlay().then((module) => module.QuickGamePlay),
  {
    loading: ({ error, retry }) => (
      <QuickGameScreenLoading
        fullPage
        message="Loading battle..."
        error={error}
        retry={() => retryPlay(retry)}
      />
    ),
  },
);
const QuickGameResults = dynamic(
  () => loadResults().then((module) => module.QuickGameResults),
  {
    loading: ({ error, retry }) => (
      <QuickGameScreenLoading
        message="Loading results..."
        error={error}
        retry={retry}
      />
    ),
  },
);

/** Whether this tab holds a game, also where the browser refuses storage. */
export function hasQuickGame(): boolean {
  return useQuickGameStore.getState().game !== null;
}

const SETUP_STEPS = [
  { step: QuickGameStep.SelectUnits, label: 'Select Units' },
  { step: QuickGameStep.ConfigureScenario, label: 'Configure' },
  { step: QuickGameStep.Review, label: 'Review' },
];

function QuickGameHead(): React.ReactElement {
  return (
    <Head>
      <title>Quick Game | MekStation</title>
    </Head>
  );
}

interface QuickGameScreensProps {
  /** Start was pressed on the page's own start screen. */
  startNow: boolean;
}

/** Shows the screen of the current step, or the start screen without a game. */
export function QuickGameScreens({
  startNow,
}: QuickGameScreensProps): React.ReactElement {
  const router = useRouter();
  const game = useQuickGameSelector((state) => state.game);
  const startNewGame = useQuickGameSelector((state) => state.startNewGame);
  const setSeedOverride = useQuickGameSelector(
    (state) => state.setSeedOverride,
  );
  const error = useQuickGameSelector((state) => state.error);
  const clearError = useQuickGameSelector((state) => state.clearError);

  // Before the first paint, so the start screen does not show a second time.
  useLayoutEffect(() => {
    if (startNow && !hasQuickGame()) startNewGame();
  }, [startNow, startNewGame]);

  useEffect(() => {
    // Again, for what the page's own request did not get.
    void preloadQuickGame();
  }, []);

  // Until the battle has taken the worker, which is after the step changes.
  useBattleWorkerEarly(
    game?.step === QuickGameStep.Review || isAutoResolving(),
  );

  // Its result must not replace a battle opened elsewhere in the meantime.
  useEffect(() => () => useQuickGameStore.getState().stopBattle(), []);

  // Parse an optional `?seed=N` debug override from the query string once
  // the router has hydrated (design D5). Mirrors the MP WS upgrade
  // handler's seed parse (`multiplayerHttpServer.js`): first value when the query
  // key repeats, base-10 integer parse, finite-number guard - garbage input
  // is silently dropped (never throws, never NaN-seeds) so the three start
  // actions fall back to `Date.now()` via `createEngineForQuickGame`.
  useEffect(() => {
    if (!router.isReady) return;

    const rawSeed = router.query.seed;
    const seedString = Array.isArray(rawSeed) ? rawSeed[0] : rawSeed;
    if (typeof seedString === 'string' && seedString.length > 0) {
      const seedValue = Number.parseInt(seedString, 10);
      if (Number.isFinite(seedValue)) {
        setSeedOverride(seedValue);
        return;
      }
    }
    setSeedOverride(null);
  }, [router.isReady, router.query.seed, setSeedOverride]);

  // Handle starting a new game
  const handleStart = () => {
    startNewGame();
  };

  // Show welcome screen if no game
  if (!game) {
    return <QuickGameWelcome onStart={handleStart} />;
  }

  if (game.step === QuickGameStep.Playing) {
    return (
      <>
        <QuickGameHead />
        <QuickGamePlay />
      </>
    );
  }

  // Route to appropriate view based on step
  const renderContent = () => {
    switch (game.step) {
      case QuickGameStep.SelectUnits:
      case QuickGameStep.ConfigureScenario:
        return <QuickGameSetup />;

      case QuickGameStep.Review:
        return <QuickGameReview />;

      case QuickGameStep.Results:
        return <QuickGameResults />;

      default:
        return <QuickGameSetup />;
    }
  };

  return (
    <>
      <QuickGameHead />

      <div className="bg-surface-deep min-h-screen">
        {/* Header */}
        <header className="border-border-theme bg-surface-base border-b px-4 py-3">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-y-2">
            <div className="flex items-center gap-3">
              <button
                onClick={() => router.push('/gameplay/games')}
                className="text-text-theme-secondary transition-colors hover:text-white"
                aria-label="Back to games"
              >
                <AppIcon name="arrow-left" />
              </button>
              <h1 className="text-lg font-semibold text-white">Quick Game</h1>
            </div>
            {game.step !== QuickGameStep.Results && (
              <div className="order-last w-full min-w-0 sm:order-none sm:w-auto">
                <StepIndicator
                  steps={SETUP_STEPS.map((entry) => entry.label)}
                  current={SETUP_STEPS.findIndex(
                    (entry) => entry.step === game.step,
                  )}
                />
              </div>
            )}
            <div className="w-20" /> {/* Spacer for centering */}
          </div>
        </header>

        {/* Error banner */}
        {error && (
          <div className="border-b border-red-700 bg-red-900/50 px-4 py-2">
            <div className="mx-auto flex max-w-6xl items-center justify-between">
              <p className="text-sm text-red-300">{error}</p>
              <button
                onClick={clearError}
                className="text-red-400 hover:text-red-300"
                aria-label="Dismiss error"
              >
                <AppIcon name="close" size="inline" />
              </button>
            </div>
          </div>
        )}

        {/* Main content */}
        <main>{renderContent()}</main>
      </div>
    </>
  );
}
