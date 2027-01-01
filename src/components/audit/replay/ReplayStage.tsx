import type React from 'react';

import { BattleControlHint } from '@/components/gameplay/compactBattle/BattleControlHint';
import {
  BattleNotifications,
  BattleWindow,
} from '@/components/gameplay/compactBattle/BattleWindow';
import {
  opensOnRectangle,
  SANDBOX_ONLY,
} from '@/utils/gameplay/rectangleDoors';

import { ReplayVisualization } from './GameReplayPage.visualization';

interface IReplayStageProps extends Omit<
  React.ComponentProps<typeof ReplayVisualization>,
  'overlay'
> {
  readonly header: React.ReactNode;
  readonly footer: React.ReactNode;
  readonly sidebar?: React.ReactNode;
  readonly error?: React.ReactNode;
  readonly fallback?: React.ReactNode;
}

/** All replay sources share the map, camera insets and off-map fallback. */
export function ReplayStage({
  header,
  footer,
  sidebar,
  error,
  fallback,
  ...visualization
}: IReplayStageProps): React.ReactElement {
  const controlsOnMap = replayHasMap(visualization);
  const refused = visualization.events.some(opensOnRectangle) && (
    <BattleWindow at="playback" className="p-3 text-center" role="alert">
      {SANDBOX_ONLY}
    </BattleWindow>
  );
  return (
    <div
      className="relative flex h-dvh min-h-0 min-w-0 flex-col overflow-hidden pt-[env(safe-area-inset-top)]"
      data-testid="replay-page"
    >
      <BattleControlHint />
      {!controlsOnMap && header}
      {error}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {sidebar}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden">
            {refused || (!controlsOnMap && fallback) || (
              <ReplayVisualization
                {...visualization}
                overlay={
                  controlsOnMap && (
                    <>
                      <div
                        data-map-fit-inset
                        className="absolute inset-x-0 top-0 z-40 mx-auto w-[280px] max-w-full sm:w-fit"
                      >
                        {header}
                        <BattleNotifications viewer />
                      </div>
                      <div
                        data-map-fit-inset
                        className="absolute inset-x-0 bottom-0 z-30 mx-auto w-[clamp(272px,100%-48px,52rem)] max-w-full"
                      >
                        {footer}
                      </div>
                    </>
                  )
                }
              />
            )}
          </div>
          {!controlsOnMap && footer}
        </div>
      </div>
    </div>
  );
}

/** Whether there is a map to show: not without units, nor of a rectangle. */
export function replayHasMap({
  replay,
  hexMapState,
  events,
}: Pick<IReplayStageProps, 'replay' | 'hexMapState' | 'events'>): boolean {
  return (
    replay.totalEvents > 0 &&
    hexMapState.tokens.length > 0 &&
    !events.some(opensOnRectangle)
  );
}
