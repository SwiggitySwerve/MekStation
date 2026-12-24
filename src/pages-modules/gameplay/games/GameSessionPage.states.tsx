import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback } from 'react';

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import { CompletedVolley } from '@/components/gameplay/turnSequence/LocalTurnBar';
import { Button, buttonClasses, LoadingState, Notice } from '@/components/ui';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { GameSide } from '@/types/gameplay';
import {
  battleResultForSide,
  BATTLE_RESULT_LABEL,
} from '@/types/gameplay/BattleResult';
import {
  type IPostBattleReport,
  victoryReasonLabel,
} from '@/utils/gameplay/postBattleReport';

export function GameLoading(): React.ReactElement {
  return (
    <LoadingState
      fullPage
      message="Loading game session..."
      data-testid="game-loading"
    />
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
      <div className="max-w-lg px-4 text-center">
        <div className={`mb-4 text-6xl font-bold ${winnerColor}`}>
          {winnerText}
        </div>
        <p className="text-text-theme-secondary mb-8 text-lg">
          {victoryReasonLabel(
            reason as IPostBattleReport['reason'],
            result === 'defeat' ? 'loser' : 'winner',
          )}
        </p>

        {session?.currentState.sequencedTurns && (
          <div className="mb-4 text-left">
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
            <Link
              prefetch={false}
              href={`/gameplay/games/${gameId}/replay`}
              className={buttonClasses(campaignId ? 'secondary' : 'primary')}
              data-testid="replay-game-btn"
            >
              Replay Game
            </Link>
            <Link
              prefetch={false}
              href="/gameplay/games"
              className={buttonClasses()}
              data-testid="back-to-games-btn"
            >
              Back to Games
            </Link>
          </div>
        </div>

        <div className="border-border-theme mt-8 border-t pt-8">
          <Link
            prefetch={false}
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
      className="bg-surface-deep flex h-screen items-center justify-center p-8"
      data-testid="game-error"
    >
      <Notice
        title="Failed to Load Game"
        asPageHeading
        className="max-w-md"
        action={
          <>
            <Button
              variant="primary"
              onClick={onRetry}
              data-testid="game-retry-btn"
            >
              Try Again
            </Button>
            <Link
              prefetch={false}
              href="/gameplay/games"
              className={buttonClasses()}
              data-testid="back-to-games-btn"
            >
              Back to Games
            </Link>
          </>
        }
      >
        {message}
      </Notice>
    </div>
  );
}
