/** Positions the static shooting-lock indicators in the map's upright
 * projection. Individual reviews still use the actual muzzle and contact.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import type { ITabletopProjection } from '../HexMapDisplay/tabletopProjection';
import type { DemoMiniatures, IPoint } from './demoFigureAnchors';
import type { IDemoShot, IDemoStep } from './types';

import { hexToPixel } from '../HexMapDisplay/renderHelpers';
import { tabletopLabelModelBounds } from '../tabletop/TabletopLabels.modelBounds';
import { demoShotGeometry, type IDemoShotGeometry } from './demoShotGeometry';

export const RESULT_RADIUS = 10;
const GAP = RESULT_RADIUS + 2;

export interface IDemoVolleyTrace {
  readonly geometry: IDemoShotGeometry;
  readonly shot: IDemoShot;
  /** Offset of this trace across the line of fire. */
  readonly lane: IPoint;
  readonly mark: IPoint;
  /** Where a mark set beside its lane points back to it. */
  readonly leader?: IPoint;
}

/** Return fire takes the opposite normal. Keep the marker on its lane
 * whenever possible, leaving the figure, name and other results legible.
 * Each figure keeps out the box measured from its fitted artist parts, or
 * the tactical marker's box when none are loaded. */
export function demoVolleyLayout(
  step: IDemoStep,
  projection: ITabletopProjection | null,
  spacing: ReadonlyMap<string, number>,
  miniatures: DemoMiniatures = new Map(),
): readonly IDemoVolleyTrace[] {
  if (!step.volley) return [];
  const figures = step.before.map(({ token }) => {
    const at = (projection?.screen ?? hexToPixel)(token.position);
    const x = at.x + (spacing.get(token.unitId) ?? 0);
    const box = projection
      ? tabletopLabelModelBounds(
          token,
          projection.rotationStep,
          miniatures.get(token.unitId)?.parts,
        )
      : { halfWidth: 20, top: -20, bottom: 20 };
    return {
      x,
      halfWidth: box.halfWidth + GAP,
      top: at.y + box.top - GAP - 18,
      bottom: at.y + box.bottom + GAP,
    };
  });
  const marks: IPoint[] = [];
  const clear = ({ x, y }: IPoint) =>
    figures.every(
      (box) =>
        Math.abs(x - box.x) >= box.halfWidth || y <= box.top || y >= box.bottom,
    ) && marks.every((mark) => Math.hypot(x - mark.x, y - mark.y) >= 2 * GAP);
  return step.volley.flatMap((shot, index, shots): IDemoVolleyTrace[] => {
    const geometry = demoShotGeometry(
      step,
      projection,
      spacing,
      shot,
      miniatures,
    );
    if (!geometry) return [];
    const { origin, end } = geometry;
    const length = Math.hypot(end.x - origin.x, end.y - origin.y) || 1;
    const dx = (end.x - origin.x) / length;
    const dy = (end.y - origin.y) / length;
    const { attackerId, targetId } = shot.payload;
    const previous = shots
      .slice(0, index)
      .filter(
        ({ payload }) =>
          payload.attackerId === attackerId && payload.targetId === targetId,
      ).length;
    const offset = 6 + previous * 11;
    const lane = { x: -dy * offset, y: dx * offset };
    // For short shots the two silhouettes can fill the whole path. In
    // that case place the result beside the path and point back to it.
    const position = (back: number, side: number) => ({
      x: end.x + lane.x - dx * back - dy * side,
      y: end.y + lane.y - dy * back + dx * side,
    });
    const anchor = position(0, 0);
    const place = () => {
      if (clear(anchor)) return { mark: anchor };
      // Keep a gap behind the chevron at the end of the lane. The
      // adjacent rows provide space when two guns hit the same spot.
      for (const row of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
        const side = row * 2 * GAP;
        for (let back = row === 0 ? 62 : 0; back <= length / 2; back += 6) {
          const mark = position(back, side);
          if (clear(mark))
            return { mark, leader: side ? position(back, 0) : undefined };
        }
      }
      return { mark: anchor };
    };
    const { mark, leader } = place();
    marks.push(mark);
    return [{ geometry, shot, lane, mark, leader }];
  });
}
