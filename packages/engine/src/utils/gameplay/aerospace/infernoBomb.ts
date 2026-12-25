/**
 * An inferno bomb: everyone on the ground in its hex is hit as by five inferno
 * missiles, the hex burns, and its snow and ice melt. MegaMek 48fcb2f64
 * TWGameManager.java:32430-32468.
 */
import type {
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GamePhase } from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import { DAMAGE_PER_INFERNO_MISSILE, hitEffect } from '../damage/targetHeat';
import { type DiceRoller, d6RollerFromDice } from '../diceTypes';
import { calculateFiringArc } from '../firingArc';
import { createAttackResolvedEvent } from '../gameEvents';
import { firingArcToString } from '../gameSessionAttackResolutionHelpers';
import { appendEvent } from '../gameSessionCore';
import { lightInfernoBomb } from '../hexFire';
import { coordToKey } from '../hexMath';
import { meltHex } from '../hexMelting';
import { resolveNativeAttackHitEvents } from '../nativeAttackHitEvents';
import { determinePhysicalHitLocation } from '../physicalAttacks';
import { isAirborneVTOLOrWiGEForPhysicalAttack } from '../physicalAttacks/unitState';
import { effectiveSessionGrid } from '../sessionTerrain';
import { terrainFeaturesFromString } from '../terrainEncoding';
import { BOMBS } from './bombs';
import { strikePlace } from './flightAttack';

/** TO:AUE p. 171. */
const MISSILES = 5;

/** The missiles as the salvo of a rack that size, which each family knows. */
const salvo = (missiles: number) => ({
  weaponId: BOMBS.inferno.weaponId,
  weaponName: `SRM ${missiles}`,
  damage: missiles * DAMAGE_PER_INFERNO_MISSILE,
  heat: 0,
  mode: 'Heat' as const,
});

/** The missiles on one unit, from the side the aircraft came in on. */
function burnUnit<Log extends ICombatLog>(
  log: Log,
  sourceId: string,
  targetId: string,
  grid: IHexGrid,
  diceRoller: DiceRoller,
): Log {
  const { units, turn } = log.currentState;
  const target = entryAt(units, targetId);
  const source = entryAt(units, sourceId);
  const attackerPosition =
    strikePlace(source, target.position)?.position ?? source.position;
  const arc = calculateFiringArc(
    attackerPosition,
    target.position,
    target.facing,
  );
  const d6Roller = d6RollerFromDice(diceRoller);
  // The bomb had its roll; its missiles take none.
  const shot = {
    turn,
    attackerId: sourceId,
    targetId,
    weaponId: BOMBS.inferno.weaponId,
    toHitNumber: 0,
  };
  if (!target.combatState) {
    let targetHeat = 0;
    for (let missile = 0; missile < MISSILES; missile++)
      targetHeat +=
        hitEffect(
          salvo(1),
          target,
          determinePhysicalHitLocation('normal', d6Roller, {
            arc,
            isTripod: target.isTripod,
            isQuad: target.isQuad,
          }),
          d6Roller,
          log.config.optionalRules,
        ).targetHeat ?? 0;
    return appendEvent(
      log,
      createAttackResolvedEvent({
        ...shot,
        gameId: log.id,
        sequence: log.events.length,
        roll: 0,
        hit: true,
        damage: 0,
        targetHeat,
        heat: 0,
        attackerArc: firingArcToString(arc),
      }),
    );
  }
  // Each missile finds its own place on a vehicle.
  const salvos =
    target.combatState.kind === 'vehicle'
      ? Array.from({ length: MISSILES }, () => salvo(1))
      : [salvo(MISSILES)];
  return salvos.reduce((next, weaponData) => {
    const targetState = entryAt(next.currentState.units, targetId);
    if (targetState.destroyed) return next;
    return (
      resolveNativeAttackHitEvents({
        ...shot,
        gameId: next.id,
        phase: GamePhase.WeaponAttack,
        history: next.events,
        roster: next.units,
        attackerPosition,
        targetState,
        weaponData,
        attackRollTotal: 0,
        attackDirection: firingArcToString(arc),
        diceRoller,
        d6Roller,
        grid,
      }) ?? []
    ).reduce(appendEvent, next);
  }, log);
}

/** The bomb goes off in `hex`; of `units` it misses those flying over it. */
export function dropInferno<Log extends ICombatLog>(
  log: Log,
  sourceId: string,
  hex: IHexCoordinate,
  units: readonly IUnitGameState[],
  grid: IHexGrid,
  diceRoller: DiceRoller,
): Log {
  const features = terrainFeaturesFromString(
    effectiveSessionGrid(log, grid)?.hexes.get(coordToKey(hex))?.terrain ?? '',
  );
  return units
    .filter(
      (unit) =>
        !isAirborneVTOLOrWiGEForPhysicalAttack(unit, undefined, features),
    )
    .reduce(
      (next, { id }) =>
        entryAt(next.currentState.units, id).destroyed
          ? next
          : burnUnit(next, sourceId, id, grid, diceRoller),
      meltHex(lightInfernoBomb(log, hex, sourceId, grid), hex, sourceId, {
        d6Roller: d6RollerFromDice(diceRoller),
        grid,
      }),
    );
}
