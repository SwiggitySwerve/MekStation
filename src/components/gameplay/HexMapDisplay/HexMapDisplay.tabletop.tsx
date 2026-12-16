/** @spec openspec/specs/tactical-map-interface/spec.md */
import React, { useCallback, useMemo } from 'react';

import type { IUnitToken } from '@/types/gameplay';

import type { ILabelMovementSource } from '../tabletop/labelKeepouts';
import type { IBoardSurroundSceneryRequest } from './HexMapDisplay.boardSurroundTabletop';

import { TabletopLabels } from '../tabletop/TabletopLabels';
import {
  TabletopScenery,
  TabletopSceneryDefs,
} from '../tabletop/TabletopScenery';
import { TabletopTileDefs } from '../tabletop/TabletopTile';
import {
  BoardSurroundLayer,
  type BoardSurroundLayerProps,
} from './HexMapDisplay.boardSurroundLayer';
import {
  useCompactTabletop,
  useTabletopProjection,
  useTabletopScale,
  useTabletopVisibleRect,
} from './TabletopContext';

export function MapSurround(
  props: Pick<BoardSurroundLayerProps, 'hexes' | 'terrainLookup' | 'viewBox'>,
): React.ReactElement {
  const projection = useTabletopProjection();
  const draw = useCallback(
    (request: IBoardSurroundSceneryRequest) =>
      projection && <TabletopScenery {...request} projection={projection} />,
    [projection],
  );
  return (
    <BoardSurroundLayer {...props} tabletop={projection} renderScenery={draw} />
  );
}

export function TabletopDefs(): React.ReactElement | null {
  const projection = useTabletopProjection();
  return projection ? (
    <>
      <TabletopTileDefs />
      <TabletopSceneryDefs />
    </>
  ) : null;
}

export function MapHeadingPlates({
  tokens,
  moving,
  targetUnitId,
  movementLookup,
}: {
  readonly tokens: readonly IUnitToken[];
  readonly moving: ReadonlyMap<string, unknown>;
  readonly targetUnitId?: string | null;
  /** The cells' projection frame; its cost chips are keep-outs when compact. */
  readonly movementLookup?: ReadonlyMap<string, ILabelMovementSource>;
}): React.ReactElement | null {
  const projection = useTabletopProjection();
  // Detail view draws long cost badges and keeps today's plate layout.
  const compact = useCompactTabletop();
  const scale = useTabletopScale();
  const visibleRect = useTabletopVisibleRect();
  // A moving unit carries its own direction mark on the interpolated pose.
  const stationary = useMemo(
    () => (moving.size ? tokens.filter((t) => !moving.has(t.unitId)) : tokens),
    [tokens, moving],
  );
  return (
    projection && (
      <TabletopLabels
        projection={projection}
        tokens={stationary}
        scale={scale}
        visibleRect={visibleRect}
        targetUnitId={targetUnitId}
        movementLookup={compact ? movementLookup : null}
      />
    )
  );
}
