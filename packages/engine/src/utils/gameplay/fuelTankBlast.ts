/**
 * Damage to what stands in a hex, and the explosion of a fuel tank it brings
 * down. Rules and limits: fuelTankBlast.RULES.md. MegaMek 48fcb2f64a1b,
 * TWGameManager.java:19774-20125, :29085-29115.
 */
import type {
  IHexCoordinate,
  IHexGrid,
  ITerrainFeature,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GameEventType } from '@/types/gameplay';

import { levelsOf, mayBeStruck } from './artillery/blastDamage';
import { phaseStartTerrain, standingBuildingOf } from './buildingShelter';
import {
  computeStructureDamageTerrainChange,
  isStandingFuelTank,
} from './damageableCover';
import { roll2d6, type D6Roller } from './diceTypes';
import { struckInGroupsEvents } from './fallOnUnit';
import { calculateFiringArc } from './firingArc';
import { createEventBase } from './gameEvents/base';
import { createTerrainChangedEvent } from './gameEvents/status';
import { appendEvent } from './gameSessionEvents';
import { coordToKey, hexDistance, hexEquals, hexLine } from './hexMath';
import { computeHexTargetTerrainChange } from './hexTarget';
import { isSmallUnit } from './infantry/identity';
import { fallWaterDepth } from './movement/fallDrop';
import { splitPhysicalDamageIntoClusters } from './physicalAttacks';
import { effectiveSessionGrid } from './sessionTerrain';
import { terrainFeaturesFromString } from './terrainEncoding';

/** What the blast loses with each hex. */
const FALLOFF = 10;
const SHELTERED_ON = 9;

interface IBlow {
  readonly hex: IHexCoordinate;
  readonly damage: number;
  /** The unit that set it off. */
  readonly attackerId: string;
}

interface IBlastDice {
  readonly d6Roller: D6Roller;
  readonly grid: IHexGrid | undefined;
}

function tankIn(terrain: string | undefined): ITerrainFeature | undefined {
  return terrainFeaturesFromString(terrain ?? '').find(isStandingFuelTank);
}

/** Damage the building, bridge or fuel tank of a hex; a tank may explode. */
export function damageStructure<Log extends ICombatLog>(
  log: Log,
  blow: IBlow,
  dice: IBlastDice,
): Log {
  const board = effectiveSessionGrid(log, dice.grid);
  const change =
    board &&
    computeStructureDamageTerrainChange({
      grid: board,
      coord: blow.hex,
      damage: blow.damage,
      attackerId: blow.attackerId,
    });
  if (!change) return log;
  const { turn, phase } = log.currentState;
  const next = appendEvent(
    log,
    createTerrainChangedEvent(log.id, log.events.length, turn, phase, change),
  );
  const tank = tankIn(change.previousTerrain);
  return tank && !tankIn(change.terrain)
    ? explode(next, { ...blow, damage: tank.fuelTankMagnitude ?? 0 }, dice)
    : next;
}

/** Whether the hex next to the unit, toward the blast, is higher than its top. */
function hasShelter(
  log: ICombatLog,
  board: IHexGrid,
  unit: IUnitGameState,
  center: IHexCoordinate,
): boolean {
  const own = board.hexes.get(coordToKey(unit.position));
  const next = hexLine(unit.position, center)[1] ?? unit.position;
  const wall = board.hexes.get(coordToKey(next));
  if (!own || !wall) return false;
  const { turn, phase } = log.currentState;
  const building = standingBuildingOf(
    phaseStartTerrain({ events: log.events, turn, phase, board }, next),
  );
  const height = building ? building.level : -fallWaterDepth(board, next);
  return levelsOf(unit, board, own)[1] < wall.elevation + height;
}

/** The explosion of a tank of this strength on hexes and units around it. */
function explode<Log extends ICombatLog>(
  log: Log,
  { hex: center, damage: strength, attackerId }: IBlow,
  dice: IBlastDice,
): Log {
  const { d6Roller, grid } = dice;
  const rings = Math.floor(strength / FALLOFF);
  const board = effectiveSessionGrid(log, grid);
  if (rings < 1 || !board) return log;
  const damageAt = (hex: IHexCoordinate): number => {
    const distance = hexDistance(center, hex);
    return distance < rings ? strength - FALLOFF * distance : 0;
  };
  const { turn, phase } = log.currentState;
  let next = appendEvent(log, {
    ...createEventBase(
      log.id,
      log.events.length,
      GameEventType.HexAttackResolved,
      turn,
      phase,
      attackerId,
    ),
    payload: {
      attackerId,
      hex: center,
      targetKind: 'fuel-tank',
      weaponId: 'fuel-tank-explosion',
      weaponName: 'Fuel Tank Explosion',
      roll: 0,
      toHitNumber: 0,
      hit: true,
      damage: strength,
      heat: 0,
      shotsFired: 0,
    },
  });
  const reached = Array.from(board.hexes.values(), ({ coord }) => ({
    hex: coord,
    damage: damageAt(coord),
  })).filter(({ damage }) => damage > 0);
  for (const blow of reached)
    next = damageStructure(next, { ...blow, attackerId }, dice);
  for (const { hex, damage } of reached) {
    const change = computeHexTargetTerrainChange({
      grid: effectiveSessionGrid(next, grid) ?? board,
      hex,
      kind: 'woods',
      damage,
      attackerId,
    });
    if (change)
      next = appendEvent(
        next,
        createTerrainChangedEvent(
          next.id,
          next.events.length,
          turn,
          phase,
          change,
        ),
      );
  }
  for (const { id, position } of Object.values(log.currentState.units)) {
    const unit = next.currentState.units[id];
    const damage = damageAt(position);
    if (!unit || damage <= 0 || !mayBeStruck(unit)) continue;
    const now = effectiveSessionGrid(next, grid) ?? board;
    if (
      hasShelter(next, now, unit, center) &&
      roll2d6(d6Roller).total >= SHELTERED_ON
    )
      continue;
    const here = hexEquals(center, position);
    next = struckInGroupsEvents(
      next,
      {
        targetId: id,
        sourceId: attackerId,
        from: center,
        groups: isSmallUnit(unit)
          ? [damage]
          : splitPhysicalDamageIntoClusters(damage),
        arc: calculateFiringArc(center, position, unit.facing),
        fromFront: here,
        table: 'normal',
        areaEffect: 'terrain',
        // An explosion halves on a reactive suit; a shell does not
        // (AreaEffectHelper.java:997-1027).
        hitKind: 'area-effect',
      },
      { d6Roller, grid: now },
    ).reduce(appendEvent, next);
  }
  return next;
}
