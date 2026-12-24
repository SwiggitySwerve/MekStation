import type { IHexPlace } from '@/components/gameplay/HexMapDisplay/hexStack';
/**
 * A slight stagger between miniatures in one camera column keeps the front
 * figure's head clear of the rear figure's facing mark. The tile, the token
 * anchor, targeting effects and movement all keep their exact hex centres.
 * Units that share a hex have places of their own (`hexStack`) instead.
 */
import type { IMechToken, IUnitToken } from '@/types/gameplay';

import { isTokenVisibleToViewer } from '@/components/gameplay/fogVisibility';
import {
  tabletopFrontNeighbour,
  type ITabletopProjection,
} from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { HEX_HEIGHT, HEX_SIZE } from '@/constants/hexMap';
import { TokenUnitType } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { tabletopMiniature } from './tabletopMiniature';

function withinTop(token: IMechToken): number {
  // Fit a circle around the base plus its keyline against the sloped sides.
  // Moving one radius toward a vertex consumes one apothem of edge clearance.
  const { radius } = tabletopMiniature(token);
  const room = HEX_SIZE * (1 - (radius + 1) / (HEX_HEIGHT / 2));
  return Math.max(0, Math.min(room, 13));
}

export function tabletopSpacing(
  tokens: readonly IUnitToken[],
  projection: ITabletopProjection,
  places: ReadonlyMap<string, IHexPlace>,
  moving?: ReadonlyMap<string, unknown>,
): ReadonlyMap<string, number> {
  const columns = new Map<string, IMechToken[]>();
  for (const token of tokens) {
    if (
      !isTokenVisibleToViewer(token) ||
      token.unitType !== TokenUnitType.Mech ||
      moving?.has(token.unitId) ||
      places.has(token.unitId)
    )
      continue;
    const key = coordToKey(token.position);
    const stack = columns.get(key);
    if (stack) stack.push(token);
    else columns.set(key, [token]);
  }
  // Walk far to near, alternating sides through runs of adjacent hexes.
  // The projection's rise cap preserves this ordering even on cliffs.
  const rows = [...columns.values()]
    .map((stack) => ({
      stack,
      y: projection.screen(stack[0].position).y,
    }))
    .sort((a, b) => a.y - b.y);
  const shifts = new Map<string, number>(
    Array.from(places, ([unitId, { x }]) => [unitId, x]),
  );
  for (const { stack } of rows) {
    const front = tabletopFrontNeighbour(
      stack[0].position,
      projection.rotationStep,
    );
    const next = columns.get(coordToKey(front));
    if (!next) continue;
    const sign = Math.sign(shifts.get(stack[0].unitId) ?? -1);
    for (const token of stack)
      shifts.set(token.unitId, sign * withinTop(token));
    for (const token of next)
      shifts.set(token.unitId, -sign * withinTop(token));
  }
  return shifts;
}

export function miniatureTransform(
  projection: ITabletopProjection,
  dx: number,
): string {
  return dx
    ? projection.upright + ' translate(' + dx + ' 0)'
    : projection.upright;
}
