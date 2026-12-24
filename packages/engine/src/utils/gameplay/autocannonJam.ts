import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

/**
 * Ultra and Rotary autocannons that jam as they fire, and the crew that clears
 * a Rotary (MegaMek 48fcb2f64a1b). An Ultra stays jammed for the battle:
 * clearing one is an unofficial option, off by default.
 */
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IUnitGameState,
  type IWeaponJamChangedPayload,
} from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { isWeaponLocationDestroyed } from './attackLegality';
import {
  autocannonJamThreshold,
  isClanPrototypeUltra,
  isRotaryAutocannon,
} from './autocannonModes';
import { createEventBase } from './gameEvents/base';
import { appendEvent } from './gameSessionEvents';
import { rerollAttackCheck } from './spaModifiers/edgeTriggers';
import { getUnitOperability } from './unitOperability';

const DEFAULT_GUNNERY = 4;

export type WeaponJam = Omit<IWeaponJamChangedPayload, 'unitId'>;

/**
 * The jam an attack roll causes, if any. Edge may buy a new roll, which jams
 * only inside the same range (UltraWeaponHandler.java:164-260,
 * RACHandler.java:83-86); the result then says so, jam or not.
 */
export function jamOnAttackRoll(
  weapon: { readonly id: string; readonly name: string },
  shotsFired: number,
  roll: number,
  unit: Parameters<typeof rerollAttackCheck>[0],
  d6: D6Roller,
): WeaponJam | undefined {
  const threshold = autocannonJamThreshold(weapon.id, weapon.name, shotsFired);
  if (roll > threshold) return undefined;
  // A prototype Ultra's handler offers no Edge.
  const edge = isClanPrototypeUltra(weapon.id)
    ? undefined
    : rerollAttackCheck(unit, 'edge_when_uac_jams_or_malfunctions', d6);
  const gun = { weaponId: weapon.id, weaponName: weapon.name };
  return edge
    ? { ...gun, ...edge, jammed: edge.roll <= threshold }
    : { ...gun, jammed: true, roll };
}

/** Whether this jam also takes the shot with it: a prototype Ultra's. */
export function jamSpoilsShot(jam: WeaponJam | undefined): boolean {
  return jam !== undefined && isClanPrototypeUltra(jam.weaponId);
}

/**
 * The Rotary autocannons the crew may clear: those that jammed as they fired
 * and still work. A gun a critical hit jammed is cleared in its own way
 * (Entity.java:3625-3660).
 */
export function clearableRotaryJams(
  unit: IUnitGameState,
): NonNullable<IUnitGameState['rotaryJams']> {
  return (unit.rotaryJams ?? []).filter(
    ({ weaponId }) =>
      !unit.componentDamage?.weaponsDestroyed.includes(weaponId) &&
      !isWeaponLocationDestroyed({ id: weaponId }, unit),
  );
}

/**
 * Whether the crew can work on a jam: a conscious crew of a unit that is not
 * shut down, or of a tank shut down by hand (MoveStep.java:3705-3716).
 */
export function mayWorkOnJam(unit: IUnitGameState): boolean {
  const { crewActive, canAct } = getUnitOperability(unit);
  return (
    canAct ||
    (crewActive &&
      unit.combatState?.kind === 'vehicle' &&
      unit.manualShutdown === true)
  );
}

/**
 * One roll for each jammed Rotary, 2d6 for Gunnery + 3 or more
 * (TWGameManager.java:11742-11780).
 */
export function rollRotaryJams(
  unit: IUnitGameState,
  d6: D6Roller,
): readonly WeaponJam[] {
  if (!unit.clearingJams || !mayWorkOnJam(unit)) return [];
  const targetNumber = (unit.gunnery ?? DEFAULT_GUNNERY) + 3;
  return clearableRotaryJams(unit).map((gun) => {
    const roll = d6() + d6();
    return { ...gun, jammed: roll < targetNumber, roll, targetNumber };
  });
}

export function withWeaponJam(
  unit: IUnitGameState,
  { weaponId, weaponName, jammed, edgePointsRemaining }: WeaponJam,
): IUnitGameState {
  if (edgePointsRemaining !== undefined)
    unit = { ...unit, edgePointsRemaining };
  const jammedWeapons = (unit.jammedWeapons ?? []).filter(
    (id) => id !== weaponId,
  );
  const rotaryJams = (unit.rotaryJams ?? []).filter(
    (gun) => gun.weaponId !== weaponId,
  );
  if (!jammed) return { ...unit, jammedWeapons, rotaryJams };
  return {
    ...unit,
    jammedWeapons: [...jammedWeapons, weaponId],
    ...(isRotaryAutocannon(weaponId, weaponName)
      ? { rotaryJams: [...rotaryJams, { weaponId, weaponName }] }
      : {}),
  };
}

export function weaponJamChangedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  unitId: string,
  jam: WeaponJam,
): IGameEvent {
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.WeaponJamChanged,
      turn,
      GamePhase.WeaponAttack,
      unitId,
    ),
    payload: { unitId, ...jam },
  };
}

export function recordWeaponJam<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  jam: WeaponJam | undefined,
): Log {
  return jam
    ? appendEvent(
        session,
        weaponJamChangedEvent(
          session.id,
          session.events.length,
          session.currentState.turn,
          unitId,
          jam,
        ),
      )
    : session;
}
