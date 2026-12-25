/**
 * A building's wall giving way to a unit (MegaMek 48fcb2f64
 * TWGameManager.java:28570-28700): one that walks or drives in, or is shoved
 * in (`:9737-9771`). The unit that fails its roll is hurt but neither falls
 * nor stops; the building and the infantry inside are hurt whether it fails or
 * not.
 */
import {
  type Facing,
  FiringArc,
  GamePhase,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
  type IPendingPSR,
  type IPhysicalDisplacement,
} from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import {
  collapsedSince,
  fallOnUnitsIn,
  harmInfantryInBuilding,
} from './buildingCollapse';
import { phaseStartTerrain, standingBuildingOf } from './buildingShelter';
import { computeBuildingDamageTerrainChange } from './damageableCover';
import { struckInGroupsEvents } from './fallOnUnit';
import { createTerrainChangedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { appendRoll } from './gameSessionMoveRoll';
import { checkAndQueueDamagePSRs } from './gameSessionPSR';
import { appendMotiveRoll } from './gameSessionSlideDamage';
import { coordToKey, hexNeighbor } from './hexMath';
import { damageToWall, harmOfWall, wallOf } from './movement/buildingWalls';
import { shoveDrop } from './movement/fallDrop';
import { directionFromAdjacent } from './physicalAttacks/displacementValidationCore';
import { effectiveSessionGrid } from './sessionTerrain';
import { unitMass } from './unitFall';

export interface IForcedWall {
  readonly unitId: string;
  /** The building hex entered. */
  readonly hex: IHexCoordinate;
  readonly backwards: boolean;
  /** Absent for a ProtoMech, which rolls nothing and does 1 damage. */
  readonly psr?: IPendingPSR;
  readonly grid: IHexGrid;
  readonly d6Roller: D6Roller;
  /** Dice of the roll itself; `d6Roller` when left out. */
  readonly checkRoller?: D6Roller;
  readonly phase: GamePhase;
}

/**
 * Take the unit through the wall. In the movement phase a building left with
 * nothing falls at once (MovePathHandler.java:4738); in melee it falls with the
 * phase's other losses (`collapseBuildings`).
 */
export function forceWall(
  session: IGameSession,
  entry: IForcedWall,
): IGameSession {
  const { unitId, hex, psr, d6Roller, phase } = entry;
  const grid = effectiveSessionGrid(session, entry.grid) ?? entry.grid;
  const unit = session.currentState.units[unitId];
  const building = standingBuildingOf(grid.hexes.get(coordToKey(hex))?.terrain);
  if (!building || !unit || unit.destroyed) return session;
  const { turn } = session.currentState;

  let current = session;
  if (psr) {
    const rolled = appendRoll(
      current,
      unitId,
      psr,
      entry.checkRoller ?? d6Roller,
      phase,
    );
    current = rolled.session;
    if (!rolled.passed) {
      const { backwards } = entry;
      current = struckInGroupsEvents(
        current,
        {
          targetId: unitId,
          sourceId: unitId,
          // One blow, not groups of five.
          groups: [harmOfWall(building.constructionFactor)],
          arc: backwards ? FiringArc.Rear : FiringArc.Front,
          fromFront: !backwards,
          from: hexNeighbor(
            unit.position,
            ((unit.facing + (backwards ? 3 : 0)) % 6) as Facing,
          ),
          table: 'normal',
          // Its tracks roll once below, wherever the wall struck.
          sparesMotive: true,
        },
        { d6Roller, grid },
      ).reduce(appendEvent, current);
      current = checkAndQueueDamagePSRs(
        appendMotiveRoll(current, { unitId, grid, d6Roller, phase }),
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
  return phase === GamePhase.Movement
    ? fallIfBroken(current, session.events.length, {
        passing: unitId,
        grid,
        d6Roller,
        phase,
      })
    : current;
}

/**
 * A building the events since `since` left with nothing falls on everyone in
 * its hex and on `passing`, by the factor it began the phase with.
 */
export function fallIfBroken(
  session: IGameSession,
  since: number,
  options: {
    /** Left out for a unit that stays in front of the building. */
    readonly passing?: string;
    readonly grid: IHexGrid;
    readonly d6Roller: D6Roller;
    readonly phase: GamePhase;
  },
): IGameSession {
  const { phase, grid, ...falling } = options;
  const { events, currentState } = session;
  return collapsedSince(events, since).reduce((current, collapse) => {
    const before = standingBuildingOf(
      phaseStartTerrain(
        { events, turn: currentState.turn, phase, board: grid },
        collapse.hex,
      ),
    );
    return fallOnUnitsIn(
      current,
      {
        ...collapse,
        constructionFactor:
          before?.constructionFactor ?? collapse.constructionFactor,
      },
      { ...falling, grid },
    );
  }, session);
}

/**
 * The walls that units shoved out of their hex go through, in the order they
 * moved. One that falls two or more levels comes down on the roof instead, and
 * so does an attacker that missed a death from above (TWGameManager.java:9737).
 */
export function breakWallsOfShoves(
  session: IGameSession,
  shoves: {
    readonly displacements: readonly IPhysicalDisplacement[];
    readonly moverId: string;
    readonly grid?: IHexGrid;
    readonly d6Roller: D6Roller;
    readonly phase: GamePhase;
  },
): IGameSession {
  const { displacements, moverId, d6Roller, phase } = shoves;
  return displacements.reduce((current, displacement) => {
    const { from, to, unitId, reason } = displacement;
    const grid = effectiveSessionGrid(current, shoves.grid);
    const unit = current.currentState.units[unitId];
    const direction = directionFromAdjacent(from, to);
    if (
      !grid ||
      !unit ||
      unit.destroyed ||
      direction === undefined ||
      (unitId === moverId && reason === 'dfa_miss') ||
      shoveDrop(displacement, moverId, grid)
    )
      return current;
    const wall = wallOf({
      grid,
      unitId,
      unit,
      step: { kind: 'forward', index: 0, to },
      steps: [],
      events: current.events,
    });
    if (!wall) return current;
    return forceWall(current, {
      unitId,
      hex: to,
      backwards: (unit.facing + 3) % 6 === direction,
      ...(wall === 'brush' ? {} : { psr: wall }),
      grid,
      d6Roller,
      phase,
    });
  }, session);
}
