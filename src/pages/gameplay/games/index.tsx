import type { GetServerSideProps } from 'next';
/**
 * Games List Page
 * Browse active and completed game sessions.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type { MouseEvent } from 'react';

import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useId, useState } from 'react';

import type { MatchLogSummary } from '@/services/matchLog/MatchLogService';

import { guidedBattleLink } from '@/components/common/gameplayNavItems';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { PageLayout, Card, Button, EmptyState, Badge } from '@/components/ui';
import { SvgIcon } from '@/components/ui/SvgIcon';
import { isModeDisabled } from '@/lib/multiplayer/modeAvailability';
import { normalizeRoomCode } from '@/lib/p2p/roomCodes';
import { useSyncRoomSelector } from '@/lib/p2p/useSyncRoomStore';
import {
  victoryReasonLabel,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';

// =============================================================================
// Types
// =============================================================================

export interface GameSummary {
  id: string;
  name: string;
  status: 'active' | 'completed' | 'abandoned';
  turn: number;
  /** Legacy force summaries; absent for match-log rows. */
  playerForce?: string;
  opponentForce?: string;
  /** Match-log result, e.g. "Opponent victory". */
  resultLabel?: string;
  /** Match-log end reason, e.g. "Last side standing". */
  reasonLabel?: string;
  createdAt: string;
  updatedAt: string;
}

interface GamesListPageProps {
  readonly games: readonly GameSummary[];
}

function winnerLabel(winner: string | null | undefined): string {
  switch (winner) {
    case 'player':
      return 'Player victory';
    case 'opponent':
      return 'Opponent victory';
    case 'draw':
      return 'Draw';
    default:
      return 'No winner';
  }
}

function endReasonLabel(reason: string | undefined): string {
  if (!reason) return 'Battle logged';
  return victoryReasonLabel(reason as IPostBattleReport['reason']);
}

function mapMatchLogToGame(summary: MatchLogSummary): GameSummary {
  const createdAt = new Date(summary.createdAt).toISOString();
  return {
    id: summary.id,
    name: `Match ${summary.id}`,
    status: 'completed',
    turn: summary.turnCount,
    resultLabel: winnerLabel(summary.winner),
    reasonLabel: endReasonLabel(summary.reason),
    createdAt,
    updatedAt: createdAt,
  };
}

export const getServerSideProps: GetServerSideProps<
  GamesListPageProps
> = async () => {
  const { listMatchLogs } = await import('@/services/matchLog/MatchLogService');
  return {
    props: {
      games: listMatchLogs(50).map(mapMatchLogToGame),
    },
  };
};

// =============================================================================
// Sub-Components
// =============================================================================

interface GameCardProps {
  game: GameSummary;
  onClick: () => void;
}

function stopCardNavigation(event: MouseEvent<HTMLElement>): void {
  event.stopPropagation();
}

function GameCard({ game, onClick }: GameCardProps): React.ReactElement {
  const statusVariant = {
    active: 'success',
    completed: 'info',
    abandoned: 'muted',
  } as const;

  return (
    <Card
      className="hover:ring-accent/50 cursor-pointer transition-all hover:ring-2"
      onClick={onClick}
      data-testid={`game-card-${game.id}`}
    >
      <div className="mb-3 flex items-start justify-between">
        <h3 className="text-text-theme-primary text-lg font-bold">
          {game.name}
          {game.id.startsWith('p2p-') && (
            <ModeAvailabilityNotice mode="p2p" compact />
          )}
        </h3>
        <Badge variant={statusVariant[game.status]} size="sm">
          {game.status}
        </Badge>
      </div>
      <div className="text-text-theme-secondary space-y-1 text-sm">
        <p>
          <span className="text-text-theme-primary font-medium">Turn:</span>{' '}
          {game.turn}
        </p>
        {game.resultLabel !== undefined && (
          <p>
            <span className="text-text-theme-primary font-medium">Result:</span>{' '}
            {game.resultLabel}
          </p>
        )}
        {game.reasonLabel !== undefined && (
          <p>
            <span className="text-text-theme-primary font-medium">Reason:</span>{' '}
            {game.reasonLabel}
          </p>
        )}
        {game.playerForce !== undefined && (
          <p>
            <span className="text-text-theme-primary font-medium">Player:</span>{' '}
            {game.playerForce}
          </p>
        )}
        {game.opponentForce !== undefined && (
          <p>
            <span className="text-text-theme-primary font-medium">
              Opponent:
            </span>{' '}
            {game.opponentForce}
          </p>
        )}
      </div>
      <div className="border-border-theme-subtle text-text-theme-muted mt-4 border-t pt-3 text-xs">
        Last played: {new Date(game.updatedAt).toLocaleDateString()}
      </div>
      {game.status === 'completed' && (
        <div
          className="border-border-theme-subtle mt-4 flex flex-wrap gap-2 border-t pt-3"
          data-testid={`game-actions-${game.id}`}
        >
          <Link
            href={`/gameplay/matches/${encodeURIComponent(game.id)}`}
            onClick={stopCardNavigation}
            className="border-border-theme text-text-theme-primary hover:border-border-theme hover:bg-surface-base inline-flex min-h-[36px] items-center rounded-md border px-3 text-xs font-medium"
            data-testid={`game-report-${game.id}`}
          >
            Report
          </Link>
          <Link
            href={`/gameplay/games/${encodeURIComponent(game.id)}/replay`}
            onClick={stopCardNavigation}
            className="inline-flex min-h-[36px] items-center rounded-md border border-cyan-700 px-3 text-xs font-medium text-cyan-100 hover:border-cyan-500 hover:bg-cyan-950"
            data-testid={`game-replay-${game.id}`}
          >
            Replay
          </Link>
        </div>
      )}
    </Card>
  );
}

// =============================================================================
// Main Page Component
// =============================================================================

export default function GamesListPage({
  games,
}: GamesListPageProps): React.ReactElement {
  const router = useRouter();
  const availabilityReasonId = useId();
  const p2pDisabled = isModeDisabled('p2p');
  const [joinCode, setJoinCode] = useState('');
  const [networkError, setNetworkError] = useState<string | null>(null);
  const createRoom = useSyncRoomSelector((state) => state.createRoom);
  const joinRoom = useSyncRoomSelector((state) => state.joinRoom);

  // Handle game click
  const handleGameClick = useCallback(
    (game: GameSummary) => {
      router.push(`/gameplay/games/${game.id}`);
    },
    [router],
  );

  // Handle new game
  const handleNewGame = useCallback(() => {
    router.push('/gameplay/games/demo');
  }, [router]);

  const handleCreateNetworked = useCallback(async () => {
    if (isModeDisabled('p2p')) return;
    setNetworkError(null);
    try {
      const code = await createRoom();
      await router.push(`/gameplay/lobby/${encodeURIComponent(code)}?host=1`);
    } catch (error) {
      setNetworkError(
        error instanceof Error ? error.message : 'Failed to create lobby',
      );
    }
  }, [createRoom, router]);

  const handleJoinNetworked = useCallback(async () => {
    if (isModeDisabled('p2p')) return;
    const code = normalizeRoomCode(joinCode);
    if (!code) return;
    setNetworkError(null);
    try {
      await joinRoom(code);
      await router.push(`/gameplay/lobby/${encodeURIComponent(code)}`);
    } catch (error) {
      setNetworkError(
        error instanceof Error ? error.message : 'Failed to join lobby',
      );
    }
  }, [joinCode, joinRoom, router]);

  return (
    <PageLayout
      title="Games"
      subtitle="Active and completed game sessions"
      maxWidth="wide"
      headerContent={
        <div className="flex flex-wrap gap-2">
          {[
            guidedBattleLink,
            { href: '/gameplay/games/demo/replay', label: 'Watch demo replay' },
          ].map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              prefetch={false}
              className="border-border-theme text-text-theme-primary hover:border-accent focus-visible:ring-accent inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-medium focus-visible:ring-2"
            >
              {label}
            </Link>
          ))}
          <Button
            variant="primary"
            onClick={handleNewGame}
            data-testid="new-game-btn"
          >
            New Game (Demo)
          </Button>
        </div>
      }
    >
      <section className="border-border-theme-subtle bg-surface-deep mb-6 rounded-lg border p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="text-text-theme-primary text-lg font-semibold">
              Networked 1v1
            </h2>
            <ModeAvailabilityNotice
              mode="p2p"
              sentenceId={availabilityReasonId}
            />
            <p className="text-text-theme-secondary mt-1 text-sm">
              Create or join a peer-to-peer lobby.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="primary"
              onClick={handleCreateNetworked}
              disabled={p2pDisabled}
              aria-describedby={p2pDisabled ? availabilityReasonId : undefined}
            >
              Create Lobby
            </Button>
            <div className="flex gap-2">
              <input
                aria-label="Networked 1v1 room code"
                value={joinCode}
                onChange={(event) => setJoinCode(event.target.value)}
                placeholder="Room code"
                className="border-border-theme bg-surface-deep text-text-theme-primary min-h-[44px] rounded-lg border px-3 text-sm uppercase"
              />
              <Button
                variant="secondary"
                onClick={handleJoinNetworked}
                disabled={
                  p2pDisabled || normalizeRoomCode(joinCode).length === 0
                }
                aria-describedby={
                  p2pDisabled ? availabilityReasonId : undefined
                }
              >
                Join
              </Button>
            </div>
          </div>
        </div>
        {networkError && (
          <p className="mt-3 text-sm text-rose-300" role="alert">
            {networkError}
          </p>
        )}
      </section>

      {/* Games Grid */}
      {games.length === 0 ? (
        <EmptyState
          data-testid="games-empty-state"
          icon={
            <div className="bg-surface-raised/50 mx-auto flex h-16 w-16 items-center justify-center rounded-full">
              <SvgIcon
                size="feature"
                className="text-text-theme-muted h-8 w-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </SvgIcon>
            </div>
          }
          title="No games yet"
          message="Start a new game or complete a match to build your history"
          action={
            <Button variant="primary" onClick={handleNewGame}>
              Start Demo Game
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {games.map((game) => (
            <GameCard
              key={game.id}
              game={game}
              onClick={() => handleGameClick(game)}
            />
          ))}
        </div>
      )}

      {/* Navigation links */}
      <div className="border-border-theme-subtle mt-8 flex gap-6 border-t pt-6">
        <Link
          href="/gameplay/forces"
          className="text-accent hover:text-accent/80 inline-flex items-center gap-2 transition-colors"
        >
          <SvgIcon
            size="inline"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
            />
          </SvgIcon>
          Manage Forces
        </Link>
        <Link
          href="/gameplay/pilots"
          className="text-accent hover:text-accent/80 inline-flex items-center gap-2 transition-colors"
        >
          <SvgIcon
            size="inline"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
            />
          </SvgIcon>
          Manage Pilots
        </Link>
      </div>
    </PageLayout>
  );
}
