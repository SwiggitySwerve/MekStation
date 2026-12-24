import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback } from 'react';

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import { CompletedVolley } from '@/components/gameplay/turnSequence/LocalTurnBar';
import { Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { GameSide } from '@/types/gameplay';
import {
  battleResultForSide,
  BATTLE_RESULT_LABEL,
} from '@/types/gameplay/BattleResult';

export function GameLoading(): React.ReactElement {
  return (
    <div
      className="bg-surface-deep flex h-screen items-center justify-center"
      data-testid="game-loading"
    >
      <div className="text-center">
        <div className="border-accent mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-4 border-t-transparent" />
        <p className="text-text-theme-secondary">Loading game session...</p>
      </div>
    </div>
  );
}

interface CompletedGameProps {
  gameId: string;
  winner: GameSide | 'draw';
  reason: string;
  campaignId?: string;
  missionId?: string;
  session?: IGameSession;
}

const winnerColors = {
  draw: 'text-amber-400',
  victory: 'text-emerald-400',
  defeat: 'text-red-400',
};

export function CompletedGame({
  gameId,
  winner,
  reason,
  campaignId,
  missionId,
  session,
}: CompletedGameProps): React.ReactElement {
  const router = useRouter();
  const rosterStore = useCampaignRosterStore;

  const result = battleResultForSide(winner);
  const winnerText = BATTLE_RESULT_LABEL[result];
  const winnerColor = winnerColors[result];

  const handleReturnToCampaign = useCallback(() => {
    if (!campaignId || !missionId) {
      return;
    }

    rosterStore.getState().completeMission(missionId, result, gameId);

    void router.push(`/gameplay/campaigns/${campaignId}`);
  }, [campaignId, missionId, result, rosterStore, gameId, router]);

  return (
    <div
      className="bg-surface-deep flex h-screen items-center justify-center"
      data-testid="game-completed"
    >
      <div className="max-w-lg text-center">
        <div className={`mb-4 text-6xl font-bold ${winnerColor}`}>
          {winnerText}
        </div>
        <p className="text-text-theme-secondary mb-8 text-lg capitalize">
          {reason.replace('_', ' ')}
        </p>

        {session?.currentState.sequencedTurns && (
          <div className="mb-4">
            <CompletedVolley session={session} />
          </div>
        )}
        <div className="flex flex-col items-center gap-4">
          {campaignId && missionId && (
            <Button
              variant="primary"
              size="lg"
              onClick={handleReturnToCampaign}
              data-testid="return-to-campaign-btn"
            >
              Return to Campaign
            </Button>
          )}

          <div className="flex items-center justify-center gap-4">
            <Link href={`/gameplay/games/${gameId}/replay`}>
              <Button
                variant={campaignId ? 'secondary' : 'primary'}
                size="lg"
                data-testid="replay-game-btn"
              >
                Replay Game
              </Button>
            </Link>
            <Link href="/gameplay/games">
              <Button
                variant="secondary"
                size="lg"
                data-testid="back-to-games-btn"
              >
                Back to Games
              </Button>
            </Link>
          </div>
        </div>

        <div className="border-border-theme mt-8 border-t pt-8">
          <Link
            href={`/audit/timeline?gameId=${gameId}`}
            className="flex items-center justify-center gap-2 text-sm text-cyan-400 transition-colors hover:text-cyan-300"
          >
            View Full Event Timeline
          </Link>
        </div>
      </div>
    </div>
  );
}

interface GameErrorProps {
  message: string;
  onRetry: () => void;
}

export function GameError({
  message,
  onRetry,
}: GameErrorProps): React.ReactElement {
  return (
    <div
      className="bg-surface-deep flex h-screen items-center justify-center"
      data-testid="game-error"
    >
      <div className="max-w-md text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-900/20">
          <AppIcon name="warning" size="feature" className="text-red-500" />
        </div>
        <h2 className="text-text-theme-primary mb-2 text-xl font-bold">
          Failed to Load Game
        </h2>
        <p className="text-text-theme-secondary mb-4">{message}</p>
        <div className="flex items-center justify-center gap-3">
          <Button
            variant="primary"
            onClick={onRetry}
            data-testid="game-retry-btn"
          >
            Try Again
          </Button>
          <Link href="/gameplay/games">
            <Button variant="secondary" data-testid="back-to-games-btn">
              Back to Games
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
