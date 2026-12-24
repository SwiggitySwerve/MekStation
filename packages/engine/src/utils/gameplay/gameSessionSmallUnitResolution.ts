import type { ITrooperKilledPayload, IUnitGameState } from '@/types/gameplay';
import type { IInfantryCombatState } from '@/utils/gameplay/infantry/state';

import { GameEventType, GamePhase } from '@/types/gameplay';
/**
 * Resolve one hit on a platoon or a battle armor squad into ordered events.
 * A platoon is one location whose structure is its troopers; a squad has a
 * location per trooper with that trooper's armor and one point of structure
 * (BattleArmor.java:818-823, MegaMek 48fcb2f64). Neither has criticals.
 */
import { itemAt } from '@/utils/indexed';

import type { D6Roller } from './diceTypes';
import type {
  INativeAttackHit,
  INativeHitEventWriter,
} from './nativeAttackHitEvents';

import { antiArmorPlatoonPoints, isAntiArmorBin } from './antiArmorMissiles';
import { missileRackSize } from './clusterWeapons/missileRack';
import { isInfernoShot } from './damage/targetHeat';
import {
  createAttackResolvedEvent,
  createDamageAppliedEvent,
} from './gameEvents';
import { createEventBase } from './gameEvents/base';
import { isPlatoonInOpen, platoonCasualties } from './infantry/platoonDamage';
import {
  PLATOON_LOCATION,
  trooperIndexOf,
  trooperLocation,
} from './infantry/smallUnitLocations';
import { terrainFeaturesAt } from './sessionTerrain';

/** Record that the shot hit, where, and what it did there. */
function reportHit(
  input: INativeAttackHit,
  output: INativeHitEventWriter,
  location: string | undefined,
  damage: number,
): void {
  output.emit(
    createAttackResolvedEvent(
      output.gameId,
      output.nextSequence,
      output.turn,
      input.attackerId,
      input.targetId,
      input.weaponId,
      input.attackRollTotal,
      input.toHitNumber,
      true,
      location,
      damage,
      input.weaponData.heat,
      input.attackDirection,
      input.ammoBinId ?? null,
    ),
  );
}

/** Record what is left at the location that was hit. */
function reportDamage(
  input: INativeAttackHit,
  output: INativeHitEventWriter,
  hit: {
    readonly location: string;
    readonly damage: number;
    readonly armor: number;
    readonly structure: number;
  },
): void {
  output.emit(
    createDamageAppliedEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      unitId: input.targetId,
      sourceUnitId: input.attackerId,
      location: hit.location,
      damage: hit.damage,
      armorRemaining: hit.armor,
      structureRemaining: hit.structure,
      locationDestroyed: hit.structure === 0,
    }),
  );
}

/** Troopers a hit of `points` kills, never more than are left. */
export function platoonLosses(
  target: Pick<IUnitGameState, 'position' | 'abilities' | 'structure'>,
  { damageDivisor }: Pick<IInfantryCombatState, 'damageDivisor'>,
  points: number,
  grid: INativeAttackHit['grid'],
  gas = false,
): number {
  const casualties = platoonCasualties({
    points,
    // ToxinAttackAction's hit ignores the doubling (TWGameManager.java:13946).
    inOpen:
      !gas &&
      isPlatoonInOpen({
        terrainTypes: terrainFeaturesAt(grid, target.position).map(
          ({ type }) => type,
        ),
        abilities: target.abilities ?? [],
      }),
    damageDivisor,
    areaEffect: false,
  });
  return Math.min(casualties, target.structure[PLATOON_LOCATION] ?? 0);
}

/** One hit on a platoon; returns the cause when nobody is left. */
export function emitPlatoonAttackHit(
  input: INativeAttackHit,
  platoon: IInfantryCombatState,
  output: INativeHitEventWriter,
): 'damage' | undefined {
  const { targetState, weaponData } = input;
  // Every missile of the rack kills three troopers, past cover and armor
  // (SRMInfernoHandler.java calcHits, CLIATMHandler.java:160-163,
  // TWGameManager.java:7748-7778). A squad's shots are not counted this way.
  const rack = isInfernoShot(weaponData)
    ? missileRackSize(weaponData.weaponId, weaponData.weaponName)
    : undefined;
  const acid = isAntiArmorBin(
    input.attackerState?.ammoState?.[input.ammoBinId ?? ''],
  );
  const losses =
    rack !== undefined && input.attackerState?.combatState?.kind !== 'squad'
      ? Math.min(3 * rack, targetState.structure[PLATOON_LOCATION] ?? 0)
      : platoonLosses(
          targetState,
          platoon,
          acid ? antiArmorPlatoonPoints(weaponData.damage) : weaponData.damage,
          input.grid,
          input.gas,
        );
  const left = (targetState.structure[PLATOON_LOCATION] ?? 0) - losses;
  reportHit(input, output, PLATOON_LOCATION, losses);
  if (losses > 0)
    reportDamage(input, output, {
      location: PLATOON_LOCATION,
      damage: losses,
      armor: 0,
      structure: left,
    });
  return left === 0 ? 'damage' : undefined;
}

/**
 * The trooper a d6 names, rolled again for one who is dead or never was
 * (BattleArmor.java:635-648). Dice that never name a living one, as scripted
 * dice can, hit the first of them after a hundred rolls.
 */
export function rollTrooper(
  alive: readonly string[],
  d6Roller: D6Roller,
): string {
  for (let roll = 0; roll < 100; roll++) {
    const location = trooperLocation(d6Roller() - 1);
    if (alive.includes(location)) return location;
  }
  return itemAt(alive, 0);
}

/**
 * One hit on a squad. Damage past his armor kills him and
 * the rest is lost. Shots of one phase land together, so a squad an earlier one
 * wiped out can be hit again: that is recorded without damage, because the
 * record carries the shooter's heat.
 */
export function emitSquadAttackHit(
  input: INativeAttackHit,
  output: INativeHitEventWriter,
): 'damage' | undefined {
  const { armor, structure } = input.targetState;
  const alive = Object.entries(structure)
    .filter(
      ([location, points]) =>
        trooperIndexOf(location) !== undefined && points > 0,
    )
    .map(([location]) => location);
  if (alive.length === 0) {
    reportHit(input, output, undefined, 0);
    return undefined;
  }
  const location = rollTrooper(alive, input.d6Roller);

  const { damage } = input.weaponData;
  const plate = armor[location] ?? 0;
  const killed = damage > plate;
  reportHit(input, output, location, damage);
  if (damage <= 0) return undefined;
  reportDamage(input, output, {
    location,
    damage: Math.min(damage, plate + 1),
    armor: Math.max(0, plate - damage),
    structure: killed ? 0 : 1,
  });
  if (!killed) return undefined;
  const payload: ITrooperKilledPayload = {
    unitId: input.targetId,
    trooperIndex: trooperIndexOf(location) ?? 0,
    survivingTroopers: alive.length - 1,
  };
  output.emit({
    ...createEventBase(
      output.gameId,
      output.nextSequence,
      GameEventType.TrooperKilled,
      output.turn,
      GamePhase.WeaponAttack,
      input.targetId,
    ),
    payload,
  });
  return alive.length === 1 ? 'damage' : undefined;
}
