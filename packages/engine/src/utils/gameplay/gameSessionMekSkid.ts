/**
 * A 'Mech that fails its skid roll falls in the hex it turned in and then
 * slides on for half the hexes it had moved (MegaMek 48fcb2f64
 * MovePathHandler.java:3636-3690). The fall is the mid-move handler's; the
 * slide is the one vehicles take. A QuadVee on its tracks or wheels slides
 * without a fall (QuadVee.java:401-405) and takes no skid damage
 * (TWGameManager.java:5470-5472). One that changes back to its legs falls, but
 * is on its tracks until the move is over (MovePathHandler.java:1811-1853).
 */
import type {
  Facing,
  IGameSession,
  IHexCoordinate,
  IMovementInterruptedPayload,
} from '@/types/gameplay';

import type { MidMoveCheckHandler } from './gameSessionMidMoveChecks';

import { appendRoll } from './gameSessionMoveRoll';
import { walkedTo } from './gameSessionMoveStop';
import { slideKindOf } from './gameSessionSlideUnits';
import { slideUnit } from './gameSessionVehicleSlide';
import { hexNeighbor } from './hexMath';
import { countedWhenSkidding } from './movement/kindReached';
import {
  duringItsMove,
  hasQuadVeeWheels,
  isDrivingQuadVee,
  rollsOnDrives,
} from './movement/quadVee';
import { isRuntimeConversionInProgress } from './movement/runtimeConversionMode';

/** The way the unit was travelling when it entered the last hex walked. */
function travelDirection(path: readonly IHexCoordinate[]): Facing | undefined {
  const [from, to] = path.slice(-2);
  if (!from || !to) return undefined;
  return ([0, 1, 2, 3, 4, 5] as Facing[]).find((direction) => {
    const next = hexNeighbor(from, direction);
    return next.q === to.q && next.r === to.r;
  });
}

/** A QuadVee on its drives that turned too sharply: it slides, upright. */
const slideOnDrives: MidMoveCheckHandler = (session, { psr, step, move }) => {
  const { declared, grid, d6Roller, pricing } = move;
  const { unitId } = declared;
  const rolled = appendRoll(session, unitId, psr, move.checkRoller ?? d6Roller);
  if (rolled.passed) return { session: rolled.session };
  const walked = walkedTo(move, step);
  const unit = rolled.session.currentState.units[unitId]!;
  const hexesBefore = walked.path.length - 1;
  const direction = travelDirection(walked.path);
  return slideUnit(
    rolled.session,
    { unitId, grid, d6Roller },
    {
      cause: 'skid',
      start: walked.path.at(-1)!,
      direction: direction ?? walked.facing,
      distance: direction === undefined ? 0 : Math.round(hexesBefore / 2),
      hexesBefore,
      walked: {
        ...walked,
        counted: countedWhenSkidding(declared, walked.hexesMoved, pricing),
      },
      mode: hasQuadVeeWheels(unit) ? 'wheeled' : 'tracked',
      isMek: false,
      altitude: 0,
      // Water only stops a sealed 'Mech.
      amphibious: true,
    },
  );
};

/** Roll and fall as `fall` does; a 'Mech that fell then slides. */
export function slidingAfter(fall: MidMoveCheckHandler): MidMoveCheckHandler {
  return (session: IGameSession, check) => {
    const mover = session.currentState.units[check.move.declared.unitId];
    if (
      mover &&
      isDrivingQuadVee(mover) &&
      !isRuntimeConversionInProgress(duringItsMove(mover))
    )
      return slideOnDrives(session, check);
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
        isHurt: !rollsOnDrives(duringItsMove(unit)),
        altitude: 0,
      },
    );
  };
}
