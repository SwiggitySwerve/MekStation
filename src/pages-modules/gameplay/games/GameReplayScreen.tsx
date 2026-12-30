/**
 * Game Replay Page
 * Replay completed games with VCR-style controls.
 */

import Head from 'next/head';
import { useCallback, useMemo, useRef, useState } from 'react';

import type {
  ReplayProjection,
  ReplayViewTab,
} from '@/components/audit/replay/GameReplayPage.sections';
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
import { useReplayCurrentLine } from '@/components/audit/replay/useReplayCurrentLine';
import {
  useNamedReplayMap,
  useReplayDesignNames,
} from '@/components/audit/replay/useReplayDesignNames';
import { BattleControlHint } from '@/components/gameplay/compactBattle/BattleControlHint';
import { BattleNotifications } from '@/components/gameplay/compactBattle/BattleWindow';
import { BREAKPOINTS } from '@/constants/layout';
import {
  PLAYBACK_SPEEDS,
  useReplayMovementAnimations,
  useSharedReplayPlayer,
} from '@/hooks/replay';
import { useMediaQuery } from '@/utils/responsive';

import { useGameReplaySource } from './useGameReplaySource';

const EMPTY_EVENTS: readonly IGameEvent[] = [];

interface IReplaySummary {
  readonly minTurn: number | undefined;
  readonly maxTurn: number | undefined;
}

function summarizeEvents(events: readonly IGameEvent[]): IReplaySummary {
  if (events.length === 0) {
    return { minTurn: undefined, maxTurn: undefined };
  }

  let minTurn = events[0].turn;
  let maxTurn = events[0].turn;
  for (const event of events) {
    if (event.turn < minTurn) minTurn = event.turn;
    if (event.turn > maxTurn) maxTurn = event.turn;
  }
  return { minTurn, maxTurn };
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
  const compact = useMediaQuery(`(max-width: ${BREAKPOINTS.LG - 1}px)`);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsTrigger = useRef<HTMLButtonElement>(null);
  const closeDetails = () => {
    setDetailsOpen(false);
    detailsTrigger.current?.focus({ preventScroll: true });
  };
  const [showKeyboardHelp, setShowKeyboardHelp] = useState(false);
  const [activeTab, setActiveTab] = useState<ReplayViewTab>('timeline');
  const directEvents = recording?.events ?? EMPTY_EVENTS;
  // Only for show: the player, the rules and Save Replay read the recording.
  const namedEvents = useReplayDesignNames(directEvents);
  const replaySourceLabel =
    recording?.source === 'upload'
      ? 'Loaded from file'
      : recording?.source === 'demo'
        ? recording.name
        : recording?.source === 'match'
          ? 'Loaded from match log'
          : null;
  const replay = useSharedReplayPlayer({
    gameId,
    events: directEvents,
    baseInterval: 1000,
  });
  const hexMapState = useNamedReplayMap(namedEvents, replay.currentSequence);
  useReplayMovementAnimations(directEvents, replay.currentSequence, {
    mapId: 'replay',
  });
  const currentLine = useReplayCurrentLine(namedEvents, replay.currentIndex);
  const uploadSummary = useMemo(
    () => summarizeEvents(directEvents),
    [directEvents],
  );
  const battleRules = useReplayBattleRules(recording?.events ?? null);
  useReplayKeyboardBindings({
    replay,
    enabled:
      directEvents.length > 0 && !showKeyboardHelp && !(compact && detailsOpen),
  });

  const toggleDetails = () => {
    if (detailsOpen) return closeDetails();
    if (compact && replay.playbackState === 'playing') replay.pause();
    setDetailsOpen(true);
  };

  const { stop } = replay;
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

  const controlsOnMap = replay.totalEvents > 0 && hexMapState.tokens.length > 0;
  const header = (
    <ReplayHeader
      gameId={gameId}
      replaySourceLabel={replaySourceLabel}
      replay={replay}
      showKeyboardHelp={showKeyboardHelp}
      onToggleKeyboardHelp={() => setShowKeyboardHelp(!showKeyboardHelp)}
      onOpenDetails={recording || compact ? toggleDetails : undefined}
      detailsRef={detailsTrigger}
      compact={compact}
      showingEvent={detailsOpen && activeTab === 'timeline' && !!currentLine}
      detailsOpen={detailsOpen}
    />
  );
  const footer = (
    <ReplayFooter
      replay={replay}
      events={directEvents}
      currentLine={controlsOnMap && !detailsOpen ? currentLine : undefined}
    />
  );

  return (
    <>
      <Head>
        <title>Game Replay - MekStation</title>
      </Head>
      <div
        className="relative flex h-dvh min-h-0 min-w-0 flex-col overflow-hidden pt-[env(safe-area-inset-top)]"
        data-testid="replay-page"
      >
        <BattleControlHint />
        {!controlsOnMap && header}
        {!recording && (retrying || error !== null) && (
          <ReplayError
            message={retrying ? 'Retrying replay...' : (error ?? '')}
            onRetry={retry}
            isRetrying={retrying}
          />
        )}
        <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <ReplaySidebar
            onMap={controlsOnMap}
            gameId={gameId}
            compact={compact}
            detailsOpen={detailsOpen}
            onCloseDetails={closeDetails}
            battleRules={battleRules}
            activeTab={activeTab}
            events={directEvents}
            namedEvents={namedEvents}
            currentLine={currentLine}
            source={recording?.source ?? null}
            replay={replay}
            uploadSummary={uploadSummary}
            uploadedFilename={recording?.name ?? null}
            onClearUpload={handleClearActiveReplay}
            onEventsLoaded={handleEventsLoaded}
            onTabChange={setActiveTab}
          />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden">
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
                        <BattleNotifications viewer />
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
                currentLine={currentLine}
                events={namedEvents}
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
