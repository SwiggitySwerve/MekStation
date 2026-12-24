import { Button, Card } from '@/components/ui';

import type { QuickGamePersistStatus } from './useQuickGameReplayPersist';

export function NoGameResultsCard({
  onStartNewGame,
}: {
  readonly onStartNewGame: () => void;
}): React.ReactElement {
  return (
    <div className="bg-surface-deep flex min-h-screen items-center justify-center">
      <Card className="p-8 text-center">
        <p className="text-text-theme-muted">No game results to display.</p>
        <Button variant="primary" onClick={onStartNewGame} className="mt-4">
          Start New Game
        </Button>
      </Card>
    </div>
  );
}

export function ResultsActions({
  onPlayAgainSameUnits,
  onPlayAgainNewUnits,
  onExit,
}: {
  readonly onPlayAgainSameUnits: () => void;
  readonly onPlayAgainNewUnits: () => void;
  readonly onExit: () => void;
}): React.ReactElement {
  return (
    <div className="space-y-3">
      <Button
        variant="primary"
        className="w-full"
        onClick={onPlayAgainSameUnits}
        data-testid="play-again-same-btn"
      >
        Play Again (Same Units)
      </Button>

      <Button
        variant="secondary"
        className="w-full"
        onClick={onPlayAgainNewUnits}
        data-testid="play-again-new-btn"
      >
        Play Again (New Force)
      </Button>

      <Button
        variant="secondary"
        className="w-full"
        onClick={onExit}
        data-testid="exit-btn"
      >
        Exit to Games
      </Button>
    </div>
  );
}

export function PersistStatusFooter({
  status,
  onOpenReplayLibrary,
}: {
  readonly status: QuickGamePersistStatus;
  readonly onOpenReplayLibrary: () => void;
}): React.ReactElement {
  return (
    <p
      className="text-text-theme-muted mt-6 text-center text-xs"
      data-testid="quick-game-persist-status"
    >
      {status === 'saved' && (
        <>
          Saved to{' '}
          <button
            type="button"
            onClick={onOpenReplayLibrary}
            className="text-cyan-400 underline-offset-2 hover:underline"
          >
            Replay Library
          </button>
          .
        </>
      )}
      {status === 'saving' && 'Saving replay...'}
      {status === 'failed' && 'Replay save failed (game state intact).'}
      {status === 'idle' && 'This was a quick game session.'}
    </p>
  );
}
