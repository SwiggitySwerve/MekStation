import React, { useState } from 'react';

import type { HexMapDisplayProps } from './HexMapDisplay.types';

import { BattleOutlet, useBattleSurface } from '../compactBattle/BattleSurface';
import { MapMarkKey } from './HexMapDisplay.markKey';
import { MapMovementPointLegend } from './HexMapDisplay.mpLegend';
import { isNarrowMap, MapPaintKey } from './HexMapDisplay.paintKey';

/** The movement legend and the key to the map's colours. */
export function MapLegends({
  boardOverridden,
  mpLegend,
  onMovementModeSelect,
  svgRef,
  framed,
  viewportWidth,
}: Pick<HexMapDisplayProps, 'mpLegend' | 'onMovementModeSelect'> & {
  /** Another view draws the board, so the map paints no colours. */
  readonly boardOverridden: boolean;
  readonly svgRef: React.RefObject<SVGSVGElement | null>;
  /** The map has drawn its board, so there are marks to read. */
  readonly framed?: boolean;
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
        framed={framed}
        viewportWidth={viewportWidth}
        choice={choice}
        movementKey={<MapMovementPointLegend {...mpLegend} inMapKey />}
      />
    );
  const paintKey = (!boardOverridden || (compact && mpLegend)) && (
    <MapPaintKey
      svgRef={svgRef}
      framed={framed}
      viewportWidth={viewportWidth}
      choice={choice}
      inMovementLegend={Boolean(mpLegend) && !compact}
      movementKey={
        compact && mpLegend ? (
          <MapMovementPointLegend {...mpLegend} keyOnly inMapKey />
        ) : undefined
      }
      // In a battle the open key lies on units; one press opens it.
      startsFolded={!!compact || (!!mpLegend && !mpLegend.keyOnly)}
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
  // In a battle the key is with the map's tools, whatever the phase or screen.
  return (
    <>
      <BattleOutlet into="map">
        {compact.mapSection === 'View' && paintKey}
      </BattleOutlet>
      {mpLegend && compact.marks && !boardOverridden && (
        <BattleOutlet into="marks">
          <MapMarkKey svgRef={svgRef} framed={framed} />
        </BattleOutlet>
      )}
    </>
  );
}
