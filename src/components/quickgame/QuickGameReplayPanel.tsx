/**
 * Quick Game Replay Panel
 *
 * Composed replay panel for the quick-game results page. Drives the
 * existing `<HexMapDisplay>` from `useHexMapStateFromEvents` over the
 * in-memory `game.events` log, with playback state owned by
 * `useSharedReplayPlayer`.
 *
 * The standalone replay page accepts local event files. This panel
 * already has the selected recording.
 */

import React from 'react';

import { ReplayFooter } from '@/components/audit/replay/GameReplayPage.footer';
import { ReplayHeader } from '@/components/audit/replay/GameReplayPage.header';
import { ReplayKeyboardHelpModal } from '@/components/audit/replay/GameReplayPage.states';
import { ReplayStage } from '@/components/audit/replay/ReplayStage';
import { useReplayCurrentLine } from '@/components/audit/replay/useReplayCurrentLine';
import {
  useNamedReplayMap,
  useReplayDesignNames,
} from '@/components/audit/replay/useReplayDesignNames';
import { useReplayKeyboardBindings } from '@/components/audit/replay/useReplayKeyboardBindings';
import {
  BattleAction,
  BattleLayer,
  BattleWindow,
} from '@/components/gameplay/compactBattle/BattleWindow';
import {
  useReplayMovementAnimations,
  useSharedReplayPlayer,
} from '@/hooks/replay';
import { IGameEvent } from '@/types/gameplay';

// =============================================================================
// Types
// =============================================================================

export interface IQuickGameReplayPanelProps {
  /** Game ID — passed through to `useSharedReplayPlayer`. */
  readonly gameId: string;
  /** In-memory game event log (typically `game.events`). */
  readonly events: readonly IGameEvent[];
  readonly title?: string;
  readonly returnTo?: 'library' | 'results';
  readonly onClose?: () => void;
}

// =============================================================================
// Component
// =============================================================================

/**
 * Renders the in-page replay viewer for a completed quick-game.
 */
export function QuickGameReplayPanel({
  gameId,
  events,
  title,
  returnTo,
  onClose,
}: IQuickGameReplayPanelProps): React.ReactElement {
  const replay = useSharedReplayPlayer({ gameId, events });
  // The Replay Library opens campaign battles here.
  const namedEvents = useReplayDesignNames(events);
  const currentLine = useReplayCurrentLine(namedEvents, replay.currentIndex);

  const hexMapState = useNamedReplayMap(namedEvents, replay.currentSequence);

  useReplayMovementAnimations(events, replay.currentSequence, {
    mapId: 'quickgame-replay',
  });

  const dialog = React.useRef<HTMLDialogElement>(null);
  const [help, setHelp] = React.useState(false);
  useReplayKeyboardBindings({ replay, enabled: events.length > 0 && !help });
  React.useLayoutEffect(() => {
    const layer = dialog.current;
    if (!layer) return;
    layer.showModal?.();
    if (!layer.open) layer.open = true;
    return () => layer.close?.();
  }, []);

  const empty = events.length === 0;
  const stage = (
    <div
      data-testid="quickgame-replay-panel"
      role={returnTo === 'results' ? 'tabpanel' : undefined}
      aria-label={title}
    >
      <ReplayStage
        mapId="quickgame-replay"
        replay={replay}
        hexMapState={hexMapState}
        events={namedEvents}
        currentLine={currentLine}
        header={
          <ReplayHeader
            gameId={gameId}
            back={
              onClose && (
                <BattleAction
                  label={
                    returnTo === 'library'
                      ? 'Back to Library'
                      : 'Back to Results'
                  }
                  data-testid={`back-to-${returnTo}`}
                  icon="arrow-left"
                  onClick={onClose}
                />
              )
            }
            inResults={returnTo === 'results'}
            title={title}
            counter={
              empty
                ? undefined
                : `Event ${replay.currentIndex + 1} of ${replay.totalEvents}`
            }
            replaySourceLabel={null}
            replay={replay}
            showKeyboardHelp={help}
            onToggleKeyboardHelp={() => setHelp(!help)}
          />
        }
        fallback={
          <BattleWindow at="playback" className="p-3 text-center" role="status">
            {empty
              ? 'No events were recorded for this encounter.'
              : 'Waiting for unit roster\u2026'}
          </BattleWindow>
        }
        footer={
          !empty && (
            <ReplayFooter
              replay={replay}
              events={events}
              currentLine={currentLine}
            />
          )
        }
      />
      {help && <ReplayKeyboardHelpModal onClose={() => setHelp(false)} />}
    </div>
  );

  // The host keeps its selection and scroll position while the map uses the viewport.
  if (!onClose) return stage;
  return (
    <BattleLayer
      at="playback"
      ref={dialog}
      aria-label={title ?? 'Game Replay'}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {stage}
    </BattleLayer>
  );
}
