/**
 * A 'Mech that fails its skid roll falls in the hex it turned in and then
 * slides on for half the hexes it had moved (MegaMek 48fcb2f64
 * MovePathHandler.java:3636-3690). The fall is the mid-move handler's; the
 * slide is the one vehicles take.
 */
import type {
  Facing,
  IGameSession,
  IHexCoordinate,
  IMovementInterruptedPayload,
} from '@/types/gameplay';

import type { MidMoveCheckHandler } from './gameSessionMidMoveChecks';

import { slideKindOf } from './gameSessionSlideUnits';
import { slideUnit } from './gameSessionVehicleSlide';
import { hexNeighbor } from './hexMath';
import { countedWhenSkidding } from './movement/kindReached';

/** The way the unit was travelling when it entered the last hex walked. */
function travelDirection(path: readonly IHexCoordinate[]): Facing | undefined {
  const [from, to] = path.slice(-2);
  if (!from || !to) return undefined;
  return ([0, 1, 2, 3, 4, 5] as Facing[]).find((direction) => {
    const next = hexNeighbor(from, direction);
    return next.q === to.q && next.r === to.r;
  });
}

/** Roll and fall as `fall` does; a 'Mech that fell then slides. */
export function slidingAfter(fall: MidMoveCheckHandler): MidMoveCheckHandler {
  return (session: IGameSession, check) => {
    const fallen: {
      readonly session: IGameSession;
      readonly ended?: IMovementInterruptedPayload;
    } = fall(session, check);
    const { ended } = fallen;
    const { grid, d6Roller, declared } = check.move;
    const { unitId } = declared;
    const unit = fallen.session.currentState.units[unitId];
    if (!ended || !unit || unit.destroyed || slideKindOf(unit) !== 'mek') {
      return fallen;
    }
    const direction = travelDirection(ended.path);
    const hexesBefore = ended.path.length - 1;
    return slideUnit(
      fallen.session,
      { unitId, grid, d6Roller },
      {
        cause: 'skid',
        start: ended.at,
        direction: direction ?? ended.facing,
        distance: direction === undefined ? 0 : Math.round(hexesBefore / 2),
        hexesBefore,
        walked: {
          path: ended.path,
          hexesMoved: ended.hexesMoved,
          mpSpent: ended.mpSpent,
          facing: unit.facing,
          counted: countedWhenSkidding(
            declared,
            ended.hexesMoved,
            check.move.pricing,
            ended,
          ),
        },
        mode: 'walk',
        isMek: true,
        altitude: 0,
      },
    );
  };
}
