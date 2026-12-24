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
  type IHexGrid,
  type IPhysicalDisplacement,
  type IUnitGameState,
} from '@/types/gameplay';
import { entryAt, itemAt } from '@/utils/indexed';

import { type D6Roller, roll2d6 } from './diceTypes';
import { appendEvent } from './gameSessionCore';
import {
  appendPhysicalLocationDamage,
  resolvePhysicalLocationDamage,
  withEdgeSpent,
} from './gameSessionPhysicalDamageEvents';
import { coordToKey } from './hexMath';
import { shoveDrop } from './movement/fallDrop';
import {
  hasNativeHitTable,
  resolveNativeMeleeHitEvents,
} from './nativeAttackHitEvents';
import {
  rollMeleeHitLocation,
  splitPhysicalDamageIntoClusters,
  type PhysicalHitTable,
} from './physicalAttacks';
import { physicalAttackCircumstances } from './physicalAttacks/circumstances';
import { calculateTargetTerrainModifierFromHex } from './toHit/environmentModifiers';
import { unitMass } from './unitFall';

const FALL_ON_UNIT_BASE = 7;
const STUCK_TARGET_MODIFIER = -2;

interface ISettledShoves {
  readonly displacements: readonly IPhysicalDisplacement[];
  readonly fallsOnUnits: readonly IFallOnUnit[];
}

/**
 * Roll every fall onto another unit that an attack's shoves cause, before
 * anyone moves. The shove already has the unit below stepping one hex on, the
 * first hex MegaMek tries for whoever gives way (Compute.java:1019). On a hit
 * that unit goes there; on a miss it stays and the falling unit lands there,
 * without hitting anyone it finds.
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

  for (let index = 0; index + 1 < displacements.length; index++) {
    const shove = itemAt(displacements, index);
    const below = itemAt(displacements, index + 1);
    if (
      below.reason !== 'domino' ||
      coordToKey(below.from) !== coordToKey(shove.to)
    )
      continue;
    const drop = shoveDrop(shove, attackerId, grid);
    const target = units[below.unitId];
    if (!drop || !target) continue;

    const collision = rollCollision(target, grid, d6Roller);
    const mass = unitMass(entryAt(units, shove.unitId), roster);
    fallsOnUnits.push({
      unitId: shove.unitId,
      targetId: below.unitId,
      ...collision,
      // Compute.java:2759: a tenth of the falling unit's weight for each level.
      damage: collision.hit ? (drop.height ?? 0) * Math.ceil(mass / 10) : 0,
    });
    if (collision.hit) {
      displacements[index + 1] = { ...below, reason: 'fallen_on' };
    } else {
      // Whoever stands there is still pushed on, by the entry that follows.
      displacements.splice(index, 2, { ...shove, to: below.to });
    }
  }
  return { displacements, fallsOnUnits };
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
    readonly table: PhysicalHitTable;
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
        attackerPosition: units[sourceId]?.position,
        targetState: target,
        damage,
        hitArc: arc,
        fromFront: blow.fromFront,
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
      ),
    });
  }
  return current.events.slice(log.events.length);
}
