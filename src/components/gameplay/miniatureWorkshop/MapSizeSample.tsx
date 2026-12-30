import type React from 'react';

import type { GameSide } from '@/types/gameplay';

import type { MiniaturePaint } from '../miniatureAssets/paint';
import type { MechPosture } from '../tabletop/mechMesh';
import type { IWorkshopItem } from './catalog';
import type { IMiniatureLoadout } from './loadout/types';

import { createTabletopProjection } from '../HexMapDisplay/tabletopProjection';
import { fitCameraToHexes } from '../HexMapDisplay/useMapInteraction.camera';
import { Sculpt } from './Sculpt';

const origin = { q: 0, r: 0 };
let boardScale: number | undefined;

/** Screen px per world unit when the board's own camera fits one unit on the tabletop. */
function mapScale(): number {
  if (boardScale === undefined) {
    // Viewport and viewBox match, so the zoom is px per world unit.
    const square = { width: 4096, height: 4096 };
    boardScale =
      fitCameraToHexes({
        hexes: [origin],
        layers: {
          projectionMode: 'tabletop',
          isometricRotationStep: 0,
          tabletop: createTabletopProjection([origin], new Map(), 0),
        },
        viewBox: { x: 0, y: 0, ...square },
        viewport: square,
      })?.zoom ?? 1;
  }
  return boardScale;
}

export function MapSizeSample(props: {
  readonly item: IWorkshopItem;
  readonly angle: number;
  readonly posture: MechPosture;
  readonly side: GameSide;
  readonly paint?: MiniaturePaint;
  readonly loadout: IMiniatureLoadout;
  readonly fixed?: React.ComponentProps<typeof Sculpt>['fixed'];
}): React.ReactElement {
  const scale = mapScale();
  return (
    <figure
      aria-label="Map Size Sample"
      className="col-span-full flex flex-col items-center pt-2"
    >
      <div className="flex items-end justify-center gap-2">
        <Sculpt {...props} tabletop mapScale={scale} />
        <Sculpt {...props} tabletop mapScale={scale} silhouette />
      </div>
      <figcaption className="text-tactical-text-secondary text-xs">
        Map Size · Painted And Silhouette
      </figcaption>
    </figure>
  );
}
