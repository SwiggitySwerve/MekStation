/**
 * What a fuel-air bomb does beside its blast: it needs air, lights and clears
 * what it reaches, and may kill infantry outright, near or far. MegaMek
 * 48fcb2f64 AreaEffectHelper.java:244-425.
 */
import type {
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GamePhase, PSRTrigger } from '@/types/gameplay';

import { roll2d6, type D6Roller } from '../diceTypes';
import {
  createPSRResolvedEvent,
  createUnitDestroyedEvent,
} from '../gameEvents';
import { appendEvent } from '../gameSessionEvents';
import { lightHex, rollIgnition } from '../hexFire';
import { coordToKey, hexDistance } from '../hexMath';
import { infantryKind } from '../infantry/identity';
import { clearMinesByBlast } from '../minefields/blastClearing';
import { targetHeights } from '../toHit';

/** The share of its damage the air leaves it: all, half in thin air or none. */
export function fuelAirShare({ config }: Pick<ICombatLog, 'config'>): number {
  const atmosphere = config.environmentalConditions?.atmosphere;
  if (atmosphere === 'trace' || atmosphere === 'vacuum') return 0;
  return atmosphere === 'thin' ? 0.5 : 1;
}

const LIGHTS_ON = 7;

/** The hex may catch fire, and its mines may go off. */
export function fuelAirAftermath<Log extends ICombatLog>(
  log: Log,
  hex: IHexCoordinate,
  sourceId: string,
  grid: IHexGrid,
  d6Roller: D6Roller,
): Log {
  const lit = rollIgnition(log, hex, LIGHTS_ON, d6Roller, grid)?.lit;
  return clearMinesByBlast(
    lit ? lightHex(log, hex, sourceId, grid) : log,
    hex,
    sourceId,
    d6Roller,
  );
}

/** Levels up or down that count as one hex. */
const LEVELS_PER_HEX = 5;

/** A platoon lives on 10 or more and a squad on 7 or more, its distance added. */
const LIVES_ON = { platoon: 10, squad: 7 } as const;

/** Every platoon and squad near enough rolls for its life, the friends too. */
export function killInfantryByFuelAir<Log extends ICombatLog>(
  start: Log,
  center: IHexCoordinate,
  /** The level the bomb went off at. */
  level: number,
  sourceId: string,
  grid: IHexGrid,
  d6Roller: D6Roller,
): Log {
  const levelOf = (unit: IUnitGameState): number =>
    (grid.hexes.get(coordToKey(unit.position))?.elevation ?? 0) +
    targetHeights(unit).elevation;
  return Object.values(start.currentState.units).reduce((log, unit) => {
    const kind = infantryKind({ combatStateKind: unit.combatState?.kind });
    if (!kind || unit.destroyed || unit.hasRetreated || unit.hasEjected)
      return log;
    const distance =
      hexDistance(center, unit.position) +
      Math.floor(Math.abs(levelOf(unit) - level) / LEVELS_PER_HEX);
    const targetNumber = LIVES_ON[kind] - distance;
    if (targetNumber <= 2) return log;
    const { total: roll } = roll2d6(d6Roller);
    const passed = roll >= targetNumber;
    const event = {
      gameId: log.id,
      turn: log.currentState.turn,
      phase: GamePhase.WeaponAttack,
      unitId: unit.id,
    };
    const rolled = appendEvent(
      log,
      createPSRResolvedEvent({
        ...event,
        sequence: log.events.length,
        reason: 'fuel-air blast',
        reasonCode: PSRTrigger.FuelAirBlast,
        targetNumber,
        roll,
        modifiers: -distance,
        passed,
      }),
    );
    return passed
      ? rolled
      : appendEvent(
          rolled,
          createUnitDestroyedEvent({
            ...event,
            sequence: rolled.events.length,
            cause: 'damage',
            options: { killerUnitId: sourceId },
          }),
        );
  }, start);
}
