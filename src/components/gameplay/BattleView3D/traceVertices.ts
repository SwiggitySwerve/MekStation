// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import type { IMovementTrace } from '../turnSequence/movementTraceModel';
import type { IBoard3D } from './battleView3d.model';

import { buildRouteGeometry } from './routeGeometry';

/**
 * Every triangle of one trace's 3D route (static parts and the pending flow
 * shaft) as flat xyz. `buildRouteGeometry` owns the shapes; the scene uses it
 * directly so it can animate the pending shaft.
 */
export function traceVertices(
  board: IBoard3D,
  trace: IMovementTrace,
): number[] {
  const route = buildRouteGeometry(board, trace);
  return [...route.solid, ...route.flow];
}
