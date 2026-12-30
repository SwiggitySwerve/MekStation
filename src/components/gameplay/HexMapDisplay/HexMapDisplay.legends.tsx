import React, { useState } from 'react';

import type { HexMapDisplayProps } from './HexMapDisplay.types';

import { BattleOutlet, useBattleSurface } from '../compactBattle/BattleSurface';
import { MapMarkKey } from './HexMapDisplay.markKey';
import { MapMovementPointLegend } from './HexMapDisplay.mpLegend';
import { isNarrowMap, MapPaintKey } from './HexMapDisplay.paintKey';

/** The movement legend and the key to the map's colours. */
export function MapLegends({
  boardOverridden,
  inView,
  mpLegend,
  onMovementModeSelect,
  svgRef,
  viewportWidth,
}: Pick<HexMapDisplayProps, 'mpLegend' | 'onMovementModeSelect'> & {
  /** Another view draws the board, so the map paints no colours. */
  readonly boardOverridden: boolean;
  readonly inView?: boolean;
  readonly svgRef: React.RefObject<SVGSVGElement | null>;
  readonly viewportWidth?: number;
}): React.ReactElement {
  const compact = useBattleSurface();
  // Kept here: from phase to phase the key stands in another place.
  const choice = useState<boolean>();
  // A phone's map is too small for both keys: one button opens them together.
  if (
    mpLegend?.keyOnly &&
    !compact &&
    !boardOverridden &&
    isNarrowMap(viewportWidth)
  )
    return (
      <MapPaintKey
        svgRef={svgRef}
        viewportWidth={viewportWidth}
        choice={choice}
        movementKey={<MapMovementPointLegend {...mpLegend} inMapKey />}
      />
    );
  const paintKey = (!boardOverridden || (compact && mpLegend)) && (
    <MapPaintKey
      svgRef={svgRef}
      viewportWidth={viewportWidth}
      choice={choice}
      inView={inView}
      inMovementLegend={Boolean(mpLegend) && !compact}
      movementKey={
        compact && mpLegend ? (
          boardOverridden ? (
            <MapMovementPointLegend {...mpLegend} keyOnly inMapKey />
          ) : (
            <MapMarkKey svgRef={svgRef} legend={mpLegend} />
          )
        ) : undefined
      }
      // In a battle the open key lies on units; one press opens it.
      startsFolded={inView || !!compact || (!!mpLegend && !mpLegend.keyOnly)}
    />
  );
  if (!compact)
    return mpLegend ? (
      <MapMovementPointLegend
        {...mpLegend}
        onMovementModeSelect={onMovementModeSelect}
        paintKey={paintKey}
      />
    ) : (
      <>{paintKey}</>
    );
  return (
    <BattleOutlet into="map">
      {compact.mapSection === 'View' && paintKey}
    </BattleOutlet>
  );
}
