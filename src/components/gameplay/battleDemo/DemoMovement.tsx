/** The demo's moving unit. Only DemoMovingUnit reads the
 * per-frame clock, so a move repaints one miniature, not the board.
 */
import React, { useMemo } from 'react';

import type { TacticalAnimation } from '@/stores/useAnimationQueue';
import type { Facing, IMechToken } from '@/types/gameplay';

import { useBattleViewer } from '@/components/gameplay/battleSidesContext';
import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { useTabletopProjection } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { UnitTokenForType } from '@/components/gameplay/UnitToken/UnitTokenForType';
import { renderJumpArc } from '@/components/gameplay/UnitToken/UnitTokenForType.effects';
import { TabletopMovingHeading } from '@/components/gameplay/UnitToken/UnitTokenForType.overlays';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IDemoClock, IDemoMove, IDemoUnit } from './types';

import {
  DEMO_BOARD_MAP_ID,
  demoMoveFrame,
  nearestPathHex,
} from './demoBoardModel';
import { useDemoProgress } from './useDemoPlayback';

export interface IDemoMovingUnitProps {
  readonly unit: IDemoUnit;
  readonly move: IDemoMove;
  readonly finalFacing: Facing;
  readonly clock: IDemoClock;
  readonly selected: boolean;
  readonly onSelect: (unitId: string) => void;
}

/**
 * The actor at the clock's progress: its start pose until DEMO_MOVE_START,
 * then the existing tween along the projected (raised) path. The real token
 * stands on the path hex under it and is shifted onto the tweened point, so
 * the miniature, its base and the selection ring are the board's own.
 */
export function DemoMovingUnit({
  unit,
  move,
  finalFacing,
  clock,
  selected,
  onSelect,
}: IDemoMovingUnitProps): React.ReactElement {
  const viewer = useBattleViewer();
  const progress = useDemoProgress(clock);
  const projection = useTabletopProjection();
  const projectHex = projection?.center ?? hexToPixel;
  const unitId = unit.token.unitId;
  // A plain description for the existing jump trail; never queued.
  const trail = useMemo<TacticalAnimation>(
    () => ({
      id: `${DEMO_BOARD_MAP_ID}:${unitId}`,
      mapId: DEMO_BOARD_MAP_ID,
      unitId,
      kind: 'movement',
      path: move.path,
      mode: move.mode,
    }),
    [unitId, move],
  );
  const frame = demoMoveFrame(progress, move, {
    initialFacing: unit.token.facing,
    finalFacing,
    projectHex,
  });
  const anchor = nearestPathHex(move.path, projectHex, {
    x: frame.x,
    y: frame.y + frame.arcOffset,
  });
  const anchorPoint = projectHex(anchor);
  const token: IMechToken = {
    ...unit.token,
    position: anchor,
    facing: frame.facing,
    isSelected: selected,
    isActiveUnit: true,
    isDestroyed: false,
  };
  return (
    <g
      data-testid="demo-moving-unit"
      data-unit-id={unitId}
      data-demo-move-x={frame.x}
      data-demo-move-y={frame.y}
      data-demo-move-progress={frame.progress}
      data-demo-anchor={coordToKey(anchor)}
    >
      {renderJumpArc(token, viewer, trail, frame, projectHex)}
      <g
        transform={`translate(${frame.x}, ${frame.y}) scale(${frame.scale}) translate(${-anchorPoint.x}, ${-anchorPoint.y})`}
      >
        <UnitTokenForType token={token} onClick={onSelect} />
      </g>
      {projection && (
        <g transform={`translate(${frame.x}, ${frame.y})`}>
          <TabletopMovingHeading
            unitId={unitId}
            facing={frame.facing}
            projection={projection}
          />
        </g>
      )}
    </g>
  );
}
