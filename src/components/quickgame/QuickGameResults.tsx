/**
 * Quick Game Results Component
 * Displays game results with replay and play again options.
 * Features a tabbed interface for Summary, Units, Damage, and Timeline views.
 */

import { useRouter } from 'next/router';
import { useState, useMemo } from 'react';

import { Button, Card, LoadingState, Notice, Tabs } from '@/components/ui';
import { useKeyMoments } from '@/hooks/useKeyMoments';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { useQuickGameSelector } from '@/stores/useQuickGameStore';

import type { ResultsTab } from './quickGameResults.helpers';

import { deriveQuickGameResults } from './quickGameResults.derived';
import { RESULTS_TABS } from './quickGameResults.helpers';
import {
  NoGameResultsCard,
  PersistStatusFooter,
  ResultsActions,
} from './QuickGameResultsLayout';
import { RESULTS_TABS_ID, ResultsTabPanels } from './QuickGameResultsPanels';
import { ResultBanner } from './QuickGameResultsSections';
import { useQuickGameReplayPersist } from './useQuickGameReplayPersist';
import { useQuickGameSession } from './useQuickGameSession';

export function QuickGameResults(): React.ReactElement {
  const router = useRouter();
  const game = useQuickGameSelector((state) => state.game);
  const playAgain = useQuickGameSelector((state) => state.playAgain);
  const clearGame = useQuickGameSelector((state) => state.clearGame);
  const liveSession = useGameplaySelector((state) => state.session);
  const { session, isLoading, error, retry } = useQuickGameSession(
    game,
    liveSession,
  );
  const [activeTab, setActiveTab] = useState<ResultsTab>('summary');
  const persistStatus = useQuickGameReplayPersist(game);

  const viewModel = useMemo(
    () => deriveQuickGameResults(session, game),
    [session, game],
  );
  const keyMoments = useKeyMoments(
    session?.events ?? [],
    viewModel.battleState ?? { units: [] },
  );

  if (!game) {
    return (
      <NoGameResultsCard
        onStartNewGame={() => router.push('/gameplay/quick')}
      />
    );
  }

  return (
    <div className="mx-auto max-w-2xl p-4 py-8">
      {isLoading && (
        <LoadingState message="Loading recorded battle details..." />
      )}
      {error && (
        <Notice
          className="mb-4"
          action={
            game.activeTacticalSession && (
              <Button variant="secondary" onClick={retry}>
                Retry Loading Details
              </Button>
            )
          }
        >
          Detailed battle results are unavailable. {error}
        </Notice>
      )}
      <div className="mb-6">
        <ResultBanner
          winner={game.winner ?? 'draw'}
          reason={game.victoryReason}
          outcome={viewModel.outcome}
          turnLimit={session?.config.turnLimit ?? game.scenario?.turnLimit}
        />
      </div>

      <Card className="mb-6">
        <Tabs
          idBase={RESULTS_TABS_ID}
          label="Battle Results Tabs"
          tabs={RESULTS_TABS}
          active={activeTab}
          onChange={setActiveTab}
        />
        <ResultsTabPanels
          activeTab={activeTab}
          onCloseReplay={() => {
            setActiveTab('summary');
            document.getElementById(RESULTS_TABS_ID + '-tab-summary')?.focus();
          }}
          gameId={game.id}
          scenario={game.scenario}
          events={game.events}
          viewModel={viewModel}
          keyMoments={keyMoments}
        />
      </Card>

      <ResultsActions
        onPlayAgainSameUnits={() => playAgain(false)}
        onPlayAgainNewUnits={() => playAgain(true)}
        onExit={() => {
          clearGame();
          router.push('/gameplay/games');
        }}
      />

      <PersistStatusFooter
        status={persistStatus}
        onOpenReplayLibrary={() => router.push('/replay-library')}
      />
    </div>
  );
}
