import { useMemo } from 'react';

import type { IReplayEventLine } from '@/components/gameplay/battleLog/replayEventLines';
import type { ReplayHexMapState } from '@/hooks/replay';
import type { IGameEvent } from '@/types/gameplay';

import { BattleSidesProvider } from '@/components/gameplay/battleSidesContext';
import { DamagePlayheadContext } from '@/components/gameplay/DamageFloater';
import { viewerKnownTokenHexes } from '@/components/gameplay/fogVisibility';
import { HexMapDisplay } from '@/components/gameplay/HexMapDisplay/HexMapDisplay';
import { Card } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { selectReplayEventsUpToSequence } from '@/utils/gameplay/replayEventCursor';

import type { ReplayProjection } from './GameReplayPage.types';

import { ReplayEventText } from './ReplayEventList';

interface ReplayVisualizationProps {
  /** The animation queue of this map; two maps on one page need two. */
  readonly mapId?: string;
  readonly overlay?: React.ReactNode;
  readonly hexMapState: ReplayHexMapState;
  readonly replay: ReplayProjection;
  readonly currentLine?: IReplayEventLine | null;
  readonly events: readonly IGameEvent[];
}

export function ReplayVisualization({
  mapId = 'replay',
  overlay,
  hexMapState,
  replay,
  currentLine,
  events,
}: ReplayVisualizationProps): React.ReactElement {
  // Effects share the tokens' cursor: the whole log would mount every later
  // attack at once.
  const visibleEvents = useMemo(
    () => selectReplayEventsUpToSequence(events, replay.currentSequence),
    [events, replay.currentSequence],
  );

  if (replay.totalEvents === 0) {
    return (
      <Card className="max-h-full w-full max-w-lg overflow-auto p-4 text-center lg:p-8">
        <div className="bg-surface-raised mx-auto mb-6 hidden h-20 w-20 items-center justify-center rounded-2xl lg:flex">
          <AppIcon name="play" size="feature" className="text-accent" />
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
      <BattleSidesProvider units={hexMapState.tokens}>
        <DamagePlayheadContext.Provider value={visibleEvents.at(-1)?.id ?? ''}>
          <HexMapDisplay
            mapId={mapId}
            projectionMode="tabletop"
            defaultFrameKey={frameKey}
            overlayChildren={overlay}
            edgeControls="camera"
            className={
              overlay
                ? 'h-full w-full [--map-controls-top:3rem]'
                : 'h-full w-full'
            }
            radius={hexMapState.mapRadius > 0 ? hexMapState.mapRadius : 9}
            tokens={hexMapState.tokens}
            hexTerrain={hexMapState.hexTerrain}
            objectives={hexMapState.objectives}
            mission={hexMapState.mission}
            selectedHex={null}
            events={visibleEvents}
          />
        </DamagePlayheadContext.Provider>
      </BattleSidesProvider>
    );
  }

  return (
    <Card className="max-h-full w-full max-w-lg overflow-auto p-4 text-center lg:p-8">
      <div className="bg-surface-raised mx-auto mb-6 hidden h-20 w-20 items-center justify-center rounded-2xl lg:flex">
        <AppIcon name="play" size="feature" className="text-accent" />
      </div>
      <h2 className="text-text-theme-primary mb-3 text-xl font-bold">
        Event {replay.currentIndex + 1} of {replay.totalEvents}
      </h2>
      {currentLine && (
        <p className="text-text-theme-secondary text-sm">
          <ReplayEventText line={currentLine} />
        </p>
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
