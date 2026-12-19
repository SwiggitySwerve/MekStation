import { useMemo } from 'react';

import type { ReplayHexMapState } from '@/hooks/replay';
import type { IBaseEvent } from '@/types/events';
import type { IGameEvent } from '@/types/gameplay';

import { viewerKnownTokenHexes } from '@/components/gameplay/fogVisibility';
import { HexMapDisplay } from '@/components/gameplay/HexMapDisplay/HexMapDisplay';
import { Card } from '@/components/ui';
import { selectReplayEventsUpToSequence } from '@/utils/gameplay/replayEventCursor';

import type { ReplayProjection } from './GameReplayPage.types';

import { PlayCircleIcon } from './GameReplayPage.icons';

interface ReplayVisualizationProps {
  readonly overlay?: React.ReactNode;
  readonly hexMapState: ReplayHexMapState;
  readonly replay: ReplayProjection;
  readonly events: readonly IGameEvent[];
}

export function ReplayVisualization({
  overlay,
  hexMapState,
  replay,
  events,
}: ReplayVisualizationProps): React.ReactElement {
  const visibleEvents = useMemo(
    () => selectReplayEventsUpToSequence(events, replay.currentSequence),
    [events, replay.currentSequence],
  );

  if (replay.totalEvents === 0) {
    return (
      <Card className="max-h-full w-full max-w-lg overflow-auto p-4 text-center lg:p-8">
        <div className="bg-surface-raised mx-auto mb-6 hidden h-20 w-20 items-center justify-center rounded-2xl lg:flex">
          <PlayCircleIcon />
        </div>
        <h2 className="text-text-theme-primary mb-3 text-xl font-bold">
          No replay loaded
        </h2>
        <p className="text-text-theme-secondary text-sm">
          Open a <code>.jsonl</code> event log in replay details to inspect the
          battle.
        </p>
      </Card>
    );
  }

  if (hexMapState.tokens.length > 0) {
    // Only visible, already-replayed positions drive the default framing.
    // A manual camera keeps its heading and position through later moves.
    const positions = viewerKnownTokenHexes(hexMapState.tokens);
    const frameKey = JSON.stringify([hexMapState.mapRadius, positions]);
    return (
      <HexMapDisplay
        mapId="replay"
        projectionMode="tabletop"
        defaultFrameKey={frameKey}
        overlayChildren={overlay}
        edgeControls="camera"
        className={
          overlay ? 'h-full w-full [--map-controls-top:3rem]' : 'h-full w-full'
        }
        radius={hexMapState.mapRadius > 0 ? hexMapState.mapRadius : 9}
        tokens={hexMapState.tokens}
        hexTerrain={hexMapState.hexTerrain}
        selectedHex={null}
        events={visibleEvents}
      />
    );
  }

  return (
    <Card className="max-h-full w-full max-w-lg overflow-auto p-4 text-center lg:p-8">
      <div className="bg-surface-raised mx-auto mb-6 hidden h-20 w-20 items-center justify-center rounded-2xl lg:flex">
        <PlayCircleIcon />
      </div>
      <h2 className="text-text-theme-primary mb-3 text-xl font-bold">
        Event {replay.currentIndex + 1} of {replay.totalEvents}
      </h2>
      {replay.currentEvent && (
        <ReplayEventSummary event={replay.currentEvent} />
      )}
      <div className="border-border-theme-subtle mt-6 border-t pt-4">
        <p className="text-text-theme-muted text-xs">
          Open a <code>.jsonl</code> battle log in replay details to see the hex
          map.
        </p>
      </div>
    </Card>
  );
}

function ReplayEventSummary({
  event,
}: {
  readonly event: IBaseEvent;
}): React.ReactElement {
  return (
    <div className="space-y-2 text-sm">
      <p className="text-text-theme-secondary">
        <span className="text-text-theme-muted">Type:</span>{' '}
        <span className="text-accent font-medium">{event.type}</span>
      </p>
      <p className="text-text-theme-secondary">
        <span className="text-text-theme-muted">Category:</span>{' '}
        {event.category}
      </p>
      <p className="text-text-theme-secondary">
        <span className="text-text-theme-muted">Sequence:</span> #
        {event.sequence}
      </p>
    </div>
  );
}
