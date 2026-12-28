import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

/**
 * A unit shoved off a ledge onto another one (Total Warfare p. 152; MegaMek
 * 48fcb2f64 TWGameManager.java:9445-9545, 9593-9690).
 */
import {
  FiringArc,
  type IFallOnUnit,
  type IGameEvent,
  type IGameState,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IPhysicalDisplacement,
  type IUnitGameState,
} from '@/types/gameplay';
import { entryAt, itemAt } from '@/utils/indexed';

import { type D6Roller, roll2d6 } from './diceTypes';
import { appendEvent } from './gameSessionCore';
import { withEdgeSpent } from './gameSessionPhysicalDamageEvents';
import {
  appendPhysicalLocationDamage,
  resolvePhysicalLocationDamage,
} from './gameSessionPhysicalLocationDamage';
import { coordToKey } from './hexMath';
import { isSmallUnit } from './infantry/identity';
import { shoveDrop } from './movement/fallDrop';
import {
  gridForForcedMovement,
  unitsAfterDisplacements,
} from './movement/occupancy';
import { isMovementOccupant } from './movement/stacking';
import {
  type INativeAttackHit,
  hasNativeHitTable,
  resolveNativeMeleeHitEvents,
} from './nativeAttackHitEvents';
import {
  rollMeleeHitLocation,
  splitPhysicalDamageIntoClusters,
  type PhysicalHitTable,
} from './physicalAttacks';
import { physicalAttackCircumstances } from './physicalAttacks/circumstances';
import { computeValidDisplacement } from './physicalAttacks/displacementOutcomeValidation';
import {
  computeDisplacementWithDominoChain,
  directionFromAdjacent,
} from './physicalAttacks/displacementValidationCore';
import { calculateTargetTerrainModifierFromHex } from './toHit/environmentModifiers';
import { unitMass } from './unitFall';

const FALL_ON_UNIT_BASE = 7;
const STUCK_TARGET_MODIFIER = -2;

interface ISettledShoves {
  readonly displacements: readonly IPhysicalDisplacement[];
  readonly fallsOnUnits: readonly IFallOnUnit[];
}

/**
 * Whom a falling unit comes down on: anyone on the ground there but infantry,
 * whether or not both may stay (Game.getAFFATarget, Game.java:1924). Rolls a
 * die only to choose between several.
 */
export function pickFallTarget(
  standing: readonly IUnitGameState[],
  d6Roller: D6Roller,
): IUnitGameState | undefined {
  const targets = standing.filter(
    (unit) =>
      !isSmallUnit(unit) &&
      (unit.combatState?.kind !== 'vehicle' ||
        !unit.combatState.state.altitude),
  );
  return targets.length > 1
    ? targets[(d6Roller() - 1) % targets.length]
    : targets[0];
}

/**
 * Roll every fall onto another unit that an attack's shoves cause, before
 * anyone moves. On a hit whoever must leave the hex steps on; the shove
 * already has that unit going, to the first hex MegaMek tries
 * (Compute.java:1019). On a miss everyone there stays and the falling unit
 * lands beside them, without hitting anyone it finds.
 */
export function settleFallsOnUnits(
  shoves: readonly IPhysicalDisplacement[],
  battle: {
    readonly grid: IHexGrid | undefined;
    readonly units: IGameState['units'];
    readonly roster?: readonly IGameUnit[];
    readonly attackerId: string;
    readonly d6Roller: D6Roller;
  },
): ISettledShoves {
  const { attackerId, d6Roller, grid, roster, units } = battle;
  const displacements = [...shoves];
  const fallsOnUnits: IFallOnUnit[] = [];
  if (!grid) return { displacements, fallsOnUnits };

  for (let index = 0; index < displacements.length; index++) {
    const shove = itemAt(displacements, index);
    const drop = shoveDrop(shove, attackerId, grid);
    if (!drop) continue;
    const now = unitsAfterDisplacements(units, displacements.slice(0, index));
    const key = coordToKey(shove.to);
    const target = pickFallTarget(
      Object.values(now).filter(
        (unit) =>
          unit.id !== shove.unitId &&
          coordToKey(unit.position) === key &&
          isMovementOccupant(unit),
      ),
      d6Roller,
    );
    if (!target) continue;

    const collision = rollCollision(target, grid, d6Roller);
    const mass = unitMass(entryAt(units, shove.unitId), roster);
    fallsOnUnits.push({
      unitId: shove.unitId,
      targetId: target.id,
      ...collision,
      // Compute.java:2759: a tenth of the falling unit's weight for each level.
      damage: collision.hit ? (drop.height ?? 0) * Math.ceil(mass / 10) : 0,
    });
    // The entries that push on whoever had to make room, one after another.
    let end = index + 1;
    for (
      let last = shove;
      displacements[end]?.reason === 'domino' &&
      coordToKey(itemAt(displacements, end).from) === coordToKey(last.to);
      end++
    ) {
      last = itemAt(displacements, end);
    }
    if (collision.hit) {
      if (end > index + 1) {
        const below = itemAt(displacements, index + 1);
        displacements[index + 1] = { ...below, reason: 'fallen_on' };
      }
      continue;
    }
    const beside = landBeside(shove, now, grid);
    if (beside) displacements.splice(index, end - index, ...beside);
  }
  return { displacements, fallsOnUnits };
}

/** The shove that ends next to the hex it fell into, and whom it pushes on. */
function landBeside(
  shove: IPhysicalDisplacement,
  units: IGameState['units'],
  grid: IHexGrid,
): readonly IPhysicalDisplacement[] | null {
  const { from, to: into, unitId } = shove;
  const direction = directionFromAdjacent(from, into);
  if (direction === undefined) return null;
  const forced = gridForForcedMovement(
    grid,
    unitsAfterDisplacements(units, [shove]),
  );
  const to = computeValidDisplacement(forced, unitId, into, direction);
  const chain =
    to &&
    computeDisplacementWithDominoChain({
      grid: forced,
      unitId,
      from: into,
      to,
      reason: 'push',
    });
  return chain && [{ ...shove, to: chain[0]!.to }, ...chain.slice(1)];
}

/** A vehicle or a DropShip cannot get out of the way (TWGameManager.java:9461). */
export function rollCollision(
  target: IUnitGameState,
  grid: IHexGrid,
  d6Roller: D6Roller,
): Pick<IFallOnUnit, 'hit' | 'roll' | 'toHitNumber'> {
  const kind = target.combatState?.kind;
  if (kind === 'vehicle' || kind === 'aero') return { hit: true };
  const toHitNumber =
    FALL_ON_UNIT_BASE +
    (physicalAttackCircumstances(target, target).targetMovementModifier ?? 0) +
    (calculateTargetTerrainModifierFromHex(
      grid.hexes.get(coordToKey(target.position)),
    )?.value ?? 0) +
    (target.isStuck ? STUCK_TARGET_MODIFIER : 0);
  const roll = roll2d6(d6Roller).total;
  return { toHitNumber, roll, hit: roll >= toHitNumber };
}

/**
 * What the unit below takes: 5-point groups on the punch table from the front
 * (TWRulesPhysical.java:399), with their criticals.
 */
export function fallOnUnitEvents(
  log: ICombatLog,
  fall: IFallOnUnit,
  options: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
): readonly IGameEvent[] {
  return struckInGroupsEvents(
    log,
    {
      targetId: fall.targetId,
      sourceId: fall.unitId,
      groups: splitPhysicalDamageIntoClusters(fall.damage),
      arc: FiringArc.Front,
      fromFront: true,
      table: 'punch',
    },
    options,
  );
}

/**
 * Damage in groups to a unit struck by another one or by the ground, from one
 * side: a 'Mech rolls on `table`, another unit on its own side table.
 */
export function struckInGroupsEvents(
  log: ICombatLog,
  blow: {
    readonly targetId: string;
    readonly sourceId: string;
    readonly groups: readonly number[];
    readonly arc: FiringArc;
    /** The blow lands on the front side, whatever the source's hex. */
    readonly fromFront?: boolean;
    /** Where the blow comes from when it is not the source's own hex. */
    readonly from?: IHexCoordinate;
    readonly table: PhysicalHitTable;
    readonly areaEffect?: INativeAttackHit['areaEffect'];
    /** What the blow is to armor, where it is no impact or area effect. */
    readonly hitKind?: NonNullable<INativeAttackHit['hitKind']>;
    readonly sparesMotive?: boolean;
  },
  options: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
): readonly IGameEvent[] {
  const { d6Roller, grid } = options;
  const { phase, turn } = log.currentState;
  const { targetId, sourceId, arc, table } = blow;
  let current = log;
  for (const damage of blow.groups) {
    const { units } = current.currentState;
    const target = units[targetId];
    if (!target || target.destroyed) break;
    if (hasNativeHitTable(target)) {
      const events = resolveNativeMeleeHitEvents({
        gameId: current.id,
        turn,
        phase,
        history: current.events,
        roster: current.units,
        attackerId: sourceId,
        attackerPosition: blow.from ?? units[sourceId]?.position,
        targetState: target,
        damage,
        hitArc: arc,
        fromFront: blow.fromFront,
        areaEffect: blow.areaEffect,
        hitKind: blow.hitKind,
        sparesMotive: blow.sparesMotive,
        d6Roller,
        grid,
      });
      current = (events ?? []).reduce(appendEvent, current);
      continue;
    }
    const { location, edge } = rollMeleeHitLocation(table, {
      defender: target,
      turn,
      d6Roller,
      arc,
    });
    current = appendPhysicalLocationDamage({
      session: current,
      turn,
      phase,
      unitId: targetId,
      sourceUnitId: sourceId,
      d6Roller,
      edge,
      damageResult: resolvePhysicalLocationDamage(
        current,
        withEdgeSpent(target, edge),
        location,
        damage,
        d6Roller,
        blow.hitKind ?? (blow.areaEffect ? 'area-effect' : 'physical'),
        blow.from,
      ),
    });
  }
  return current.events.slice(log.events.length);
}
