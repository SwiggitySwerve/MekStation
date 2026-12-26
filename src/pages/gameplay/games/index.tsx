/**
 * Games List Page
 * Go back to a battle, or look at a completed one.
 */
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useId, useState } from 'react';

import { guidedBattleLink } from '@/components/common/gameplayNavItems';
import { battleEndKind } from '@/components/gameplay/post-battle/battleResultBanner';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import {
  PageLayout,
  Card,
  Button,
  buttonClasses,
  EmptyState,
  Badge,
  Input,
  LoadingCards,
  Notice,
  Disclosure,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';
import { KindSign } from '@/components/ui/LogKind';
import { isModeDisabled } from '@/lib/multiplayer/modeAvailability';
import { normalizeRoomCode } from '@/lib/p2p/roomCodes';
import { useSyncRoomSelector } from '@/lib/p2p/useSyncRoomStore';
import {
  NEWEST,
  UnfinishedBattleList,
} from '@/pages-modules/gameplay/games/UnfinishedBattleList';
import {
  useMatchHistory,
  type GameSummary,
} from '@/pages-modules/gameplay/games/useMatchHistory';
import { useUnfinishedBattles } from '@/pages-modules/gameplay/games/useUnfinishedBattles';

const GRID_COLUMNS = 'md:grid-cols-2 lg:grid-cols-3';

// =============================================================================
// Sub-Components
// =============================================================================

/**
 * One finished match. The title's link covers the whole card; Report and Replay
 * lie above it, because a link may not hold other links.
 */
function GameCard({
  game,
}: {
  readonly game: GameSummary;
}): React.ReactElement {
  const id = encodeURIComponent(game.id);
  return (
    <Card
      variant="interactive"
      className="relative flex flex-col"
      data-testid={`game-card-${game.id}`}
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <h2 className="text-text-theme-primary text-lg font-semibold">
          <Link
            prefetch={false}
            href={`/gameplay/games/${id}`}
            className="after:absolute after:inset-0 after:rounded-xl"
          >
            {game.name}
          </Link>
          {game.id.startsWith('p2p-') && (
            <ModeAvailabilityNotice mode="p2p" compact />
          )}
        </h2>
        <Badge variant="info" size="sm">
          <LogSign icon="check-circle" word="Completed" title="Completed" />
        </Badge>
      </div>
      <p className="text-text-theme-secondary mb-4 flex flex-wrap items-center gap-x-4 text-sm">
        <span>
          <KindSign kind="turns" word="Turn:" /> {game.turn}
        </span>{' '}
        <span>
          <span className="sr-only">Result:</span>{' '}
          <KindSign kind={game.result ?? 'draw'} word={game.resultLabel} />
        </span>{' '}
        <span>
          <span className="sr-only">Reason:</span>{' '}
          <KindSign
            kind={battleEndKind(
              game.reasonLabel,
              game.reason,
              game.result ?? 'draw',
            )}
            word=""
          />
          <span className="ml-1.5">{game.reasonLabel}</span>
        </span>
      </p>
      <div
        className="border-border-theme-subtle relative z-10 mt-auto flex flex-wrap gap-2 self-start border-t pt-3"
        data-testid={`game-actions-${game.id}`}
      >
        <Link
          prefetch={false}
          href={`/gameplay/matches/${id}`}
          className={buttonClasses()}
          data-testid={`game-report-${game.id}`}
        >
          Report
        </Link>
        <Link
          prefetch={false}
          href={`/gameplay/games/${id}/replay`}
          className={buttonClasses()}
          data-testid={`game-replay-${game.id}`}
        >
          Replay
        </Link>
      </div>
    </Card>
  );
}

// =============================================================================
// Main Page Component
// =============================================================================

export default function GamesListPage(): React.ReactElement {
  const router = useRouter();
  const history = useMatchHistory();
  const [all, setAll] = useState(false);
  // One more than is shown tells whether there are more.
  const unfinished = useUnfinishedBattles({
    limit: all ? undefined : NEWEST + 1,
  });
  const availabilityReasonId = useId();
  const p2pDisabled = isModeDisabled('p2p');
  const [joinCode, setJoinCode] = useState('');
  const [networkError, setNetworkError] = useState<string | null>(null);
  const createRoom = useSyncRoomSelector((state) => state.createRoom);
  const joinRoom = useSyncRoomSelector((state) => state.joinRoom);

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
      subtitle="Your battles and their replays"
      maxWidth="wide"
      headerContent={
        <div className="flex flex-wrap gap-2">
          {[
            guidedBattleLink,
            { href: '/gameplay/games/demo/replay', label: 'Watch Demo Replay' },
          ].map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              prefetch={false}
              className={buttonClasses()}
            >
              {label}
            </Link>
          ))}
          <Button
            // A battle to continue comes first.
            variant={unfinished.battles?.length ? 'secondary' : 'primary'}
            onClick={handleNewGame}
            data-testid="new-game-btn"
          >
            New Game (Demo)
          </Button>
        </div>
      }
    >
      <UnfinishedBattleList
        {...unfinished}
        all={all}
        onShowAll={() => setAll(true)}
      />

      {/* Games Grid */}
      {history.status === 'loading' ? (
        <LoadingCards count={3} className={GRID_COLUMNS} />
      ) : history.status === 'error' ? (
        <Notice>{history.message}</Notice>
      ) : history.games.length === 0 ? (
        <EmptyState
          data-testid="games-empty-state"
          icon={<AppIcon name="play" size="feature" />}
          title="No Finished Games Yet"
          message="A battle played to its end is kept here with its replay"
        />
      ) : (
        <div className={`grid grid-cols-1 gap-4 ${GRID_COLUMNS}`}>
          {history.games.map((game) => (
            <GameCard key={game.id} game={game} />
          ))}
        </div>
      )}

      <Disclosure
        title="Networked 1v1"
        className="border-border-theme-subtle bg-surface-deep mt-8 rounded-lg border"
      >
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <ModeAvailabilityNotice
              mode="p2p"
              sentenceId={availabilityReasonId}
            />
            <p className="text-text-theme-secondary mt-1 text-sm">
              Create or join a peer-to-peer lobby.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button
              onClick={handleCreateNetworked}
              disabled={p2pDisabled}
              aria-describedby={p2pDisabled ? availabilityReasonId : undefined}
            >
              Create Lobby
            </Button>
            <div className="flex items-center gap-2">
              <div className="w-48 min-w-0">
                <Input
                  aria-label="Networked 1v1 Room Code"
                  value={joinCode}
                  onChange={(event) => setJoinCode(event.target.value)}
                  placeholder="Room Code"
                  className="uppercase"
                />
              </div>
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
        <Notice className="mt-3">{networkError}</Notice>
      </Disclosure>

      {/* Navigation links */}
      <div className="border-border-theme-subtle mt-8 flex flex-wrap gap-2 border-t pt-6">
        <Link
          prefetch={false}
          href="/gameplay/forces"
          className={buttonClasses('ghost')}
        >
          <AppIcon name="force" size="inline" />
          Manage Forces
        </Link>
        <Link
          prefetch={false}
          href="/gameplay/pilots"
          className={buttonClasses('ghost')}
        >
          <AppIcon name="pilot" size="inline" />
          Manage Pilots
        </Link>
      </div>
    </PageLayout>
  );
}
