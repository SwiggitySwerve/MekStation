/**
 * Breaking through a building's wall (MegaMek 48fcb2f64
 * TWGameManager.java:28570-28700). The unit that fails its roll is hurt but
 * neither falls nor stops; the building and the infantry inside are hurt
 * whether it fails or not, and a building left with nothing falls at once
 * (MovePathHandler.java:4738).
 */
import { FiringArc, GamePhase } from '@/types/gameplay';

import type {
  IMidMoveCheckResult,
  MidMoveCheckHandler,
} from './gameSessionMidMoveChecks';
import type { walkedTo } from './gameSessionMoveStop';

import { fallOnUnitsIn, harmInfantryInBuilding } from './buildingCollapse';
import { phaseStartTerrain, standingBuildingOf } from './buildingShelter';
import { computeBuildingDamageTerrainChange } from './damageableCover';
import { struckInGroupsEvents } from './fallOnUnit';
import { createTerrainChangedEvent } from './gameEvents';
import { createMovementInterruptedEvent } from './gameEvents/movementInterrupted';
import { appendEvent } from './gameSessionEvents';
import { checkAndQueueDamagePSRs } from './gameSessionPSR';
import { appendMotiveRoll } from './gameSessionSlideDamage';
import { appendRoll } from './gameSessionVehicleSlide';
import { coordToKey, hexNeighbor } from './hexMath';
import { damageToWall, harmOfWall } from './movement/buildingWalls';
import { effectiveSessionGrid } from './sessionTerrain';
import { unitMass } from './unitFall';

/** `psr` is absent for a ProtoMech, which rolls nothing and does 1 damage. */
export type IWallCheck = Omit<Parameters<MidMoveCheckHandler>[1], 'psr'> &
  Partial<Pick<Parameters<MidMoveCheckHandler>[1], 'psr'>>;

/** `walked` reads the move so far. */
export function breakThroughWall(walked: typeof walkedTo) {
  return (
    session: Parameters<MidMoveCheckHandler>[0],
    { psr, step, move }: IWallCheck,
  ): IMidMoveCheckResult => {
    const { d6Roller } = move;
    const { unitId } = move.declared;
    const hex = step.to;
    const grid = effectiveSessionGrid(session, move.grid) ?? move.grid;
    const unit = session.currentState.units[unitId];
    const building =
      hex && standingBuildingOf(grid.hexes.get(coordToKey(hex))?.terrain);
    if (!building || !unit || unit.destroyed) return { session };
    const { turn } = session.currentState;
    const phase = GamePhase.Movement;

    let current = session;
    if (psr) {
      const rolled = appendRoll(
        current,
        unitId,
        psr,
        move.checkRoller ?? d6Roller,
      );
      current = rolled.session;
      if (!rolled.passed) {
        const backwards = step.direction?.includes('backward') === true;
        const side = backwards ? FiringArc.Rear : FiringArc.Front;
        current = struckInGroupsEvents(
          current,
          {
            targetId: unitId,
            sourceId: unitId,
            // One blow, not groups of five.
            groups: [harmOfWall(building.constructionFactor)],
            arc: side,
            fromFront: !backwards,
            from: hexNeighbor(
              unit.position,
              ((unit.facing + (backwards ? 3 : 0)) % 6) as typeof unit.facing,
            ),
            table: 'normal',
            // Its tracks roll once below, wherever the wall struck.
            sparesMotive: true,
          },
          { d6Roller, grid },
        ).reduce(appendEvent, current);
        current = checkAndQueueDamagePSRs(
          appendMotiveRoll(current, { unitId, grid, d6Roller }),
        );
      }
    }

    const damage = damageToWall(unit, unitMass(unit, current.units), !psr);
    const change = computeBuildingDamageTerrainChange({
      grid,
      coord: hex,
      damage,
      attackerId: unitId,
    });
    if (change) {
      current = appendEvent(
        current,
        createTerrainChangedEvent(
          current.id,
          current.events.length,
          turn,
          phase,
          change,
        ),
      );
    }
    if (psr) {
      current = harmInfantryInBuilding(
        current,
        {
          hex,
          attackerId: unitId,
          damage,
          weaponId: 'wall',
          weaponName: 'Wall',
          board: grid,
          breaksIn: true,
        },
        d6Roller,
      );
    }
    if (damage >= building.constructionFactor) {
      const before = standingBuildingOf(
        phaseStartTerrain(
          { events: session.events, turn, phase, board: grid },
          hex,
        ),
      );
      current = fallOnUnitsIn(
        current,
        {
          hex,
          constructionFactor:
            before?.constructionFactor ?? building.constructionFactor,
          floors: building.level,
        },
        { d6Roller, grid, passing: unitId },
      );
    }
    if (!current.currentState.units[unitId]?.destroyed) {
      return { session: current };
    }
    const { counted, ...soFar } = walked(move, step);
    const ended = {
      unitId,
      cause: 'destroyed' as const,
      at: hex,
      ...soFar,
      ...counted,
    };
    return {
      session: appendEvent(
        current,
        createMovementInterruptedEvent({
          gameId: current.id,
          sequence: current.events.length,
          turn,
          payload: ended,
        }),
      ),
      ended,
    };
  };
}
