/**
 * Game Replay Page
 * Replay completed games with VCR-style controls.
 *
 * @spec openspec/specs/audit-timeline/spec.md
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 * @spec openspec/specs/quick-session/spec.md
 * @spec openspec/specs/combat-analytics/spec.md
 */

import Head from 'next/head';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  ReplayProjection,
  ReplayViewTab,
} from '@/components/audit/replay/GameReplayPage.sections';
import type { IBaseEvent } from '@/types/events';
import type { IGameEvent } from '@/types/gameplay';

import { useReplayKeyboardShortcuts } from '@/components/audit/replay';
import {
  ReplayFooter,
  ReplayHeader,
  ReplaySidebar,
  ReplayVisualization,
} from '@/components/audit/replay/GameReplayPage.sections';
import {
  ReplayError,
  ReplayKeyboardHelpModal,
  ReplayLoading,
} from '@/components/audit/replay/GameReplayPage.states';
import { useReplayBattleRules } from '@/components/audit/replay/replayBattleRules';
import { replayShotDescription } from '@/components/audit/replay/replayShotDescription';
import {
  PLAYBACK_SPEEDS,
  useHexMapStateFromEvents,
  useReplayMovementAnimations,
} from '@/hooks/replay';
import { BREAKPOINTS, useMediaQuery } from '@/utils/responsive';

import { useGameReplayProjection } from './useGameReplayProjection';
import { useGameReplaySource } from './useGameReplaySource';

const EMPTY_EVENTS: readonly IGameEvent[] = [];

interface IReplaySummary {
  readonly count: number;
  readonly minTurn: number | undefined;
  readonly maxTurn: number | undefined;
}

function useReplaySummary(events: readonly IGameEvent[]): IReplaySummary {
  return useMemo(() => summarizeEvents(events), [events]);
}

function summarizeEvents(events: readonly IGameEvent[]): IReplaySummary {
  if (events.length === 0) {
    return { count: 0, minTurn: undefined, maxTurn: undefined };
  }

  let minTurn = events[0].turn;
  let maxTurn = events[0].turn;
  for (const event of events) {
    if (event.turn < minTurn) minTurn = event.turn;
    if (event.turn > maxTurn) maxTurn = event.turn;
  }
  return { count: events.length, minTurn, maxTurn };
}

function useReplayKeyboardBindings({
  replay,
  enabled,
}: {
  readonly replay: ReplayProjection;
  readonly enabled: boolean;
}): void {
  useReplayKeyboardShortcuts({
    onPlay: replay.play,
    onPause: replay.pause,
    onStepForward: replay.stepForward,
    onStepBackward: replay.stepBackward,
    onSpeedUp: () => changeSpeed(replay, 1),
    onSpeedDown: () => changeSpeed(replay, -1),
    onGoToStart: replay.stop,
    onGoToEnd: () => jumpToReplayEnd(replay),
    playbackState: replay.playbackState,
    enabled,
  });
}

export function GameReplayScreen({
  gameId,
}: {
  readonly gameId: string;
}): React.ReactElement {
  const { recording, loading, retrying, error, retry, openFile, clear } =
    useGameReplaySource(gameId);
  const compact = useMediaQuery(`(max-width: ${BREAKPOINTS.lg - 1}px)`);
  const [detailsOpen, setDetailsOpen] = useState(false);
  useEffect(() => {
    if (!compact) setDetailsOpen(false);
  }, [compact]);
  const [showKeyboardHelp, setShowKeyboardHelp] = useState(false);
  const [activeTab, setActiveTab] = useState<ReplayViewTab>('timeline');
  const directEvents = recording?.events ?? EMPTY_EVENTS;
  const replaySourceLabel =
    recording?.source === 'upload'
      ? 'loaded from file'
      : recording?.source === 'demo'
        ? recording.name
        : recording?.source === 'match'
          ? 'loaded from match log'
          : null;
  const { replay, activeEvents } = useGameReplayProjection(
    gameId,
    directEvents,
  );
  const hexMapState = useHexMapStateFromEvents(
    directEvents,
    replay.currentSequence,
  );
  useReplayMovementAnimations(directEvents, replay.currentSequence, {
    mapId: 'replay',
  });
  const currentDescription = useMemo(
    () =>
      replayShotDescription(
        directEvents,
        replay.currentIndex,
        hexMapState.tokens,
      ),
    [directEvents, replay.currentIndex, hexMapState.tokens],
  );
  const uploadSummary = useReplaySummary(directEvents);
  const battleRules = useReplayBattleRules(recording?.events ?? null);
  useReplayKeyboardBindings({
    replay,
    enabled: directEvents.length > 0 && !showKeyboardHelp && !detailsOpen,
  });

  const openDetails = () => {
    if (replay.playbackState === 'playing') replay.pause();
    setDetailsOpen(true);
  };

  const { stop, jumpToEvent } = replay;
  const handleEventClick = useCallback(
    (event: IBaseEvent) => {
      jumpToEvent(event.id);
    },
    [jumpToEvent],
  );

  const handleEventsLoaded = useCallback(
    (events: readonly IGameEvent[], filename: string) => {
      stop();
      openFile(events, filename);
    },
    [stop, openFile],
  );
  const handleClearActiveReplay = useCallback(() => {
    stop();
    clear();
  }, [stop, clear]);

  if (loading) return <ReplayLoading />;

  const controlsOnMap =
    compact && replay.totalEvents > 0 && hexMapState.tokens.length > 0;
  const header = (
    <ReplayHeader
      gameId={gameId}
      replaySourceLabel={replaySourceLabel}
      replay={replay}
      showKeyboardHelp={showKeyboardHelp}
      onToggleKeyboardHelp={() => setShowKeyboardHelp(!showKeyboardHelp)}
      onOpenDetails={compact ? openDetails : undefined}
      detailsOpen={detailsOpen}
    />
  );
  const footer = <ReplayFooter replay={replay} events={directEvents} />;

  return (
    <>
      <Head>
        <title>Game Replay - MekStation</title>
      </Head>
      <div
        className="bg-surface-deep flex h-dvh min-h-0 min-w-0 flex-col overflow-hidden pt-[env(safe-area-inset-top)]"
        data-testid="replay-page"
      >
        {!controlsOnMap && header}
        {!recording && (retrying || error !== null) && (
          <ReplayError
            message={retrying ? 'Retrying replay...' : (error ?? '')}
            onRetry={retry}
            isRetrying={retrying}
          />
        )}
        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <ReplaySidebar
            compact={compact}
            detailsOpen={detailsOpen}
            onCloseDetails={() => setDetailsOpen(false)}
            battleRules={battleRules}
            activeTab={activeTab}
            activeEvents={activeEvents}
            currentDescription={currentDescription}
            source={recording?.source ?? null}
            replay={replay}
            uploadSummary={uploadSummary}
            uploadedFilename={recording?.name ?? null}
            onClearUpload={handleClearActiveReplay}
            onEventsLoaded={handleEventsLoaded}
            onEventClick={handleEventClick}
            onTabChange={setActiveTab}
          />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="bg-surface-base/30 flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden">
              <ReplayVisualization
                hexMapState={hexMapState}
                overlay={
                  controlsOnMap && (
                    <>
                      <div
                        data-map-fit-inset
                        className="absolute inset-x-0 top-0 z-40"
                      >
                        {header}
                      </div>
                      <div
                        data-map-fit-inset
                        className="absolute inset-x-0 bottom-0 z-30"
                      >
                        {footer}
                      </div>
                    </>
                  )
                }
                replay={replay}
                events={directEvents}
              />
            </div>
            {!controlsOnMap && footer}
          </div>
        </div>
        {showKeyboardHelp && (
          <ReplayKeyboardHelpModal onClose={() => setShowKeyboardHelp(false)} />
        )}
      </div>
    </>
  );
}

function jumpToReplayEnd(replay: ReplayProjection): void {
  if (replay.totalEvents > 0) {
    replay.jumpToIndex(replay.totalEvents - 1);
  }
}

function changeSpeed(replay: ReplayProjection, delta: 1 | -1): void {
  const currentIdx = PLAYBACK_SPEEDS.indexOf(replay.speed);
  const nextIdx = currentIdx + delta;
  if (nextIdx >= 0 && nextIdx < PLAYBACK_SPEEDS.length) {
    replay.setSpeed(PLAYBACK_SPEEDS[nextIdx]);
  }
}
