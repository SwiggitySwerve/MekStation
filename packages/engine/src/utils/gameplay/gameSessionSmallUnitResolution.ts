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
import {
  infernoCasualties,
  infernoTriples,
  isInfernoShot,
} from './damage/targetHeat';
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
import { isTandemChargeBin, TANDEM_CHARGE_KILL_ROLL } from './tandemCharge';
import { thinAirDamage } from './thinAir';

/** Record that the shot hit, where, and what it did there. */
function reportHit(
  input: INativeAttackHit,
  output: INativeHitEventWriter,
  location: string | undefined,
  damage: number,
  targetHeat?: number,
): void {
  output.emit(
    createAttackResolvedEvent({
      gameId: output.gameId,
      sequence: output.nextSequence,
      turn: output.turn,
      attackerId: input.attackerId,
      targetId: input.targetId,
      weaponId: input.weaponId,
      roll: input.attackRollTotal,
      toHitNumber: input.toHitNumber,
      hit: true,
      location,
      damage,
      targetHeat,
      heat: input.weaponData.heat,
      attackerArc: input.attackDirection,
      ammoBinId: input.ammoBinId ?? null,
    }),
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
  target: Pick<
    IUnitGameState,
    'position' | 'abilities' | 'structure' | 'airConditions'
  >,
  { damageDivisor }: Pick<IInfantryCombatState, 'damageDivisor'>,
  points: number,
  grid: INativeAttackHit['grid'],
  {
    areaEffect,
    gas,
    aboard,
    d6Roller,
  }: Pick<INativeAttackHit, 'areaEffect' | 'gas' | 'aboard' | 'd6Roller'>,
): number {
  const casualties = platoonCasualties({
    points,
    // ToxinAttackAction's hit ignores the doubling (TWGameManager.java:13946).
    inOpen:
      areaEffect === 'open' ||
      (!gas &&
        !aboard &&
        isPlatoonInOpen({
          terrainTypes: terrainFeaturesAt(grid, target.position).map(
            ({ type }) => type,
          ),
          abilities: target.abilities ?? [],
        })),
    damageDivisor,
    areaEffect: areaEffect !== undefined,
    air: { unit: target, gas, d6Roller },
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
  // A squad's infernos are not counted by the rack.
  const burned =
    isInfernoShot(weaponData) &&
    input.attackerState?.combatState?.kind !== 'squad'
      ? infernoCasualties(
          weaponData.weaponId,
          weaponData.weaponName,
          targetState.structure[PLATOON_LOCATION] ?? 0,
        )
      : undefined;
  const acid = isAntiArmorBin(
    input.attackerState?.ammoState?.[input.ammoBinId ?? ''],
  );
  const losses =
    burned ??
    platoonLosses(
      targetState,
      platoon,
      acid ? antiArmorPlatoonPoints(weaponData.damage) : weaponData.damage,
      input.grid,
      input,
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
 * One hit on a squad: on the trooper a die names or, from a blast, on every
 * one of them (AreaEffectHelper.java:680-690). Damage past his armor kills him and
 * the rest is lost. Shots of one phase land together, so a squad an earlier one
 * wiped out can be hit again: that is recorded without damage, because the
 * record carries the shooter's heat.
 */
export function emitSquadAttackHit(
  input: INativeAttackHit,
  output: INativeHitEventWriter,
): 'damage' | undefined {
  const { structure } = input.targetState;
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
  if (isInfernoShot(input.weaponData)) return burnSquad(input, alive, output);
  const struck = input.areaEffect
    ? alive
    : [rollTrooper(alive, input.d6Roller)];
  let left = alive.length;
  for (const location of struck)
    if (hitTrooper(input, output, location, left - 1)) left--;
  return left === 0 ? 'damage' : undefined;
}

/** Hit one trooper; `survivors` are left if it kills him, which it returns. */
function hitTrooper(
  input: INativeAttackHit,
  output: INativeHitEventWriter,
  location: string,
  survivors: number,
): boolean {
  const { armor } = input.targetState;
  const damage = thinAirDamage(input.targetState, input.weaponData.damage);
  const plate = armor[location] ?? 0;
  const pierced =
    damage > 0 &&
    isTandemChargeBin(
      input.attackerState?.ammoState?.[input.ammoBinId ?? ''],
    ) &&
    input.d6Roller() + input.d6Roller() >= TANDEM_CHARGE_KILL_ROLL;
  const killed = pierced || damage > plate;
  reportHit(input, output, location, damage);
  if (damage <= 0) return false;
  reportDamage(input, output, {
    location,
    damage: pierced ? plate + 1 : Math.min(damage, plate + 1),
    armor: pierced ? 0 : Math.max(0, plate - damage),
    structure: killed ? 0 : 1,
  });
  if (!killed) return false;
  reportTrooperKilled(input, output, location, survivors);
  return true;
}

function reportTrooperKilled(
  input: INativeAttackHit,
  output: INativeHitEventWriter,
  location: string,
  survivingTroopers: number,
): void {
  const payload: ITrooperKilledPayload = {
    unitId: input.targetId,
    trooperIndex: trooperIndexOf(location) ?? 0,
    survivingTroopers,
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
}

/**
 * Inferno missiles on a squad: every third one of the turn kills a trooper,
 * whatever his armor, and fire-resistant armor stops them all
 * (TWGameManager.java:7733-7751).
 */
function burnSquad(
  input: INativeAttackHit,
  troopers: readonly string[],
  output: INativeHitEventWriter,
): 'damage' | undefined {
  const { armor, combatState, pendingExternalHeat } = input.targetState;
  if (combatState?.kind === 'squad' && combatState.state.fireResistant) {
    reportHit(input, output, undefined, 0);
    return undefined;
  }
  const { missiles, triples } = infernoTriples(
    input.weaponData.damage,
    pendingExternalHeat,
  );
  reportHit(input, output, undefined, 0, missiles);
  let alive = troopers;
  for (let death = 0; death < triples && alive.length > 0; death++) {
    const location = rollTrooper(alive, input.d6Roller);
    alive = alive.filter((trooper) => trooper !== location);
    reportDamage(input, output, {
      location,
      damage: (armor[location] ?? 0) + 1,
      armor: 0,
      structure: 0,
    });
    reportTrooperKilled(input, output, location, alive.length);
  }
  return alive.length === 0 ? 'damage' : undefined;
}
