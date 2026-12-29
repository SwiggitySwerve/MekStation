import React from 'react';

import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { TokenUnitType, type IUnitToken } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IShotResult } from '../turnSequence/TurnReadout';

import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '../fogVisibility';
import {
  overlayHexCenter,
  ScreenSizedOverlay,
  useOverlayTabletopProjection,
} from '../HexMapDisplay/Overlays.tabletopAnchor';
import {
  TabletopFootprintsContext,
  useTabletopScale,
} from '../HexMapDisplay/TabletopContext';
import { shotRoll } from '../rollReadout';
import { rectsOverlap } from '../tabletop/labelReserve';
import {
  leaderFor,
  modelBox,
  offsetRect,
  rectInside,
  slotRect,
} from '../tabletop/labelSlots';
import { LabelSlot, type ILabelRect } from '../tabletop/labelTypes';
import { tabletopLabelModelBounds } from '../tabletop/TabletopLabels.modelBounds';
import { ShotOutcomeKind } from '../turnSequence/shotOutcome';

interface IReviewedShotMarkerProps {
  readonly result: IShotResult;
  readonly tokens: readonly IUnitToken[];
  readonly mapId: string;
}

/** The text review owns the announcement. A mark points at the currently
 * visible target, or at the exact piece of cover recorded as damaged.
 * No origin, trajectory or hit location is inferred from a miss. */
export function ReviewedShotMarker({
  result,
  tokens,
  mapId,
}: IReviewedShotMarkerProps): React.ReactElement | null {
  const projection = useOverlayTabletopProjection();
  const scale = useTabletopScale();
  const footprints = React.useContext(TabletopFootprintsContext);
  const playing = useAnimationQueue((s) =>
    s.active.some(
      (a) =>
        a.kind === 'effect' &&
        a.mapId === mapId &&
        a.eventSequence === result.sequence,
    ),
  );
  const { shot, outcome } = result;
  const target = tokens.find((t) => t.unitId === shot.targetId);
  if (playing || !target || !isTokenVisibleToViewer(target)) return null;
  const hex = outcome.coverDamage?.hex ?? viewerKnownTokenPosition(target);
  if (!hex) return null;
  const absorbed = outcome.kind === ShotOutcomeKind.CoverAbsorbed;
  const ink = absorbed
    ? 'var(--tactical-warning)'
    : shot.hit
      ? 'var(--tactical-text-strong)'
      : 'var(--tactical-primary)';
  const roll =
    outcome.margin === undefined ? null : shotRoll(shot.roll, shot.toHitNumber);
  const width = roll ? 78 : 20;
  const height = 20;
  // The badge stays screen-sized, but the base and facing arrow grow with
  // the map. Keep the short pointer below the same outline the names avoid.
  const model =
    projection &&
    roll &&
    !outcome.coverDamage &&
    !target.isDestroyed &&
    target.unitType === TokenUnitType.Mech
      ? modelBox(
          tabletopLabelModelBounds(target, projection.rotationStep),
          scale,
        )
      : null;
  let dx = 0;
  let dy = model ? Math.max(22, Math.ceil(model.bottom) + 18) : roll ? 22 : 16;
  let pointer = model ? 'M0 -10V-16' : roll ? 'M0 -13V-19' : 'M0 -9V-13';
  // On a short board the summary can fill the gap below a unit. Use a
  // free side of the same miniature without moving the camera between shots.
  if (model && projection && footprints) {
    const p = projection.screen(hex);
    const anchor = { x: p.x * scale, y: p.y * scale };
    const clear = (local: ILabelRect) => {
      const box = offsetRect(local, anchor);
      return (
        (!footprints.viewport || rectInside(box, footprints.viewport)) &&
        !footprints.occupied.some((other) => rectsOverlap(box, other))
      );
    };
    if (!clear({ x: -width / 2, y: dy - height / 2, width, height })) {
      for (const slot of [LabelSlot.Right, LabelSlot.Left]) {
        const side = slotRect(slot, width, height, model, 0);
        if (!clear(side)) continue;
        const leader = leaderFor(slot, side, { x: 0, y: 0 }, model)!;
        dx = side.x + width / 2;
        dy = side.y + height / 2;
        pointer = `M${leader.from.x - dx} 0H${leader.to.x - dx}`;
        break;
      }
    }
  }
  return (
    <g
      data-testid="reviewed-shot-marker"
      data-outcome={outcome.kind}
      data-hex={coordToKey(hex)}
      data-sequence={result.sequence}
      aria-hidden="true"
      pointerEvents="none"
    >
      <ScreenSizedOverlay
        projection={projection}
        anchor={overlayHexCenter(projection, hex)}
      >
        {({ x, y }) => (
          <g
            transform={`translate(${x} ${y})`}
            stroke={ink}
            fill="var(--tactical-surface)"
          >
            <g transform={`translate(${dx} ${dy})`}>
              <path d={pointer} strokeWidth={1.5} />
              <rect
                x={-width / 2}
                y={-height / 2}
                width={width}
                height={height}
                rx={10}
                fillOpacity={0.95}
              />
              <path
                transform={roll ? 'translate(-27 0)' : undefined}
                d={
                  absorbed
                    ? 'M0 -5 4 -3V0Q4 3 0 5Q-4 3 -4 0V-3Z'
                    : shot.hit
                      ? 'M-4 0H4M0 -4V4'
                      : 'M-3 -3L3 3M-3 3L3 -3'
                }
                strokeWidth={1.8}
                strokeLinecap="round"
                fill="none"
              />
              {roll && (
                <text
                  x={8}
                  dominantBaseline="central"
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={700}
                  stroke="none"
                  fill={ink}
                >
                  {roll}
                </text>
              )}
            </g>
          </g>
        )}
      </ScreenSizedOverlay>
    </g>
  );
}
