/**
 * The Review card of a generated map. The picture is fetched with it, so a
 * game on a preset map loads neither the picture nor the generator.
 */
import React, { lazy, Suspense, useId } from 'react';

import { Button, Card, LoadingState } from '@/components/ui';
import { type IQuickGameInstance } from '@/types/quickgame';

import type { IQuickGameMap } from './useQuickGameMap';

const QuickGameMapPanel = lazy(() => import('./QuickGameMapPanel'));

export function QuickGameMapCard({
  game,
  map: { drawing, failed, newMap },
  busy,
}: {
  readonly game: IQuickGameInstance;
  readonly map: IQuickGameMap;
  /** A battle is loading. */
  readonly busy: boolean;
}): React.ReactElement {
  const battlefield = game.scenario?.battlefield;
  const reason = useId();
  const waiting = <LoadingState inline message="Drawing..." />;
  return (
    <Card className="mb-6" data-testid="quick-game-map">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-text-theme-primary font-semibold">Battlefield</h3>
        <div className="ml-auto flex items-center gap-3">
          {/* Beside the button it switches off; the old map stays in place. */}
          {drawing && <div id={reason}>{waiting}</div>}
          <Button
            variant="secondary"
            onClick={newMap}
            disabled={drawing || busy}
            aria-describedby={drawing ? reason : undefined}
          >
            New Map
          </Button>
        </div>
      </div>
      {failed && (
        <p role="alert" className="text-sm text-red-400">
          The map could not be made. Choose New Map to try another.
        </p>
      )}
      {battlefield && (
        <Suspense fallback={waiting}>
          <QuickGameMapPanel
            battlefield={battlefield}
            hiddenInformation={game.scenarioConfig.hiddenInformation}
            stale={drawing}
          />
        </Suspense>
      )}
    </Card>
  );
}
