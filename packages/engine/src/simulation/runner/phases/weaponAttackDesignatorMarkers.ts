import {
  GameEventType,
  GamePhase,
  IGameEvent,
  IGameState,
  type IDesignatorMarkerAppliedPayload,
} from '@/types/gameplay';
import { hexLine } from '@/utils/gameplay/hexMath';
import { hasINarcPodType } from '@/utils/gameplay/missileGuidance';
import { weaponTypeText } from '@/utils/gameplay/weaponTypeText';

import type { IWeapon, IWeaponFiringMode } from '../../ai/types';

import { appendAttackResolvedEvent, createGameEvent } from './utils';

export {
  iNarcHomingTeams,
  hasINarcPodType,
} from '@/utils/gameplay/missileGuidance';

function isIndirectWeaponMode(mode: IWeaponFiringMode | undefined): boolean {
  return /\bindirect\b/i.test(mode?.id ?? '');
}

function isArtemisLinkedMissile(weapon: IWeapon): boolean {
  return (
    weapon.hasArtemisIV === true ||
    weapon.hasPrototypeArtemisIV === true ||
    weapon.hasArtemisV === true
  );
}

function isAtmWeapon(weapon: IWeapon, ammoWeaponType: string): boolean {
  const text = `${weaponTypeText(weapon.id, weapon.name)} ${ammoWeaponType}`;
  return /\batm[\s-]?\d*/i.test(text);
}

function isSourceBackedNemesisLrmSrm(
  weapon: IWeapon,
  ammoWeaponType: string,
): boolean {
  const text = `${weaponTypeText(weapon.id, weapon.name)} ${ammoWeaponType}`;
  return /\b(?:lrm|srm)[\s-]?\d*/i.test(text);
}

function isNemesisConfusableMissile(options: {
  weapon: IWeapon;
  selectedMode: IWeaponFiringMode | undefined;
  ammoWeaponType: string;
}): boolean {
  const { ammoWeaponType, selectedMode, weapon } = options;
  if (isIndirectWeaponMode(selectedMode)) return false;
  const atmWeapon = isAtmWeapon(weapon, ammoWeaponType);
  const lrmOrSrmWeapon = isSourceBackedNemesisLrmSrm(weapon, ammoWeaponType);
  if (atmWeapon) return true;
  if (isArtemisLinkedMissile(weapon)) return lrmOrSrmWeapon;
  return lrmOrSrmWeapon;
}

export function findINarcNemesisRedirectTarget(options: {
  currentState: IGameState;
  attackerId: string;
  targetId: string;
  weapon: IWeapon;
  selectedMode: IWeaponFiringMode | undefined;
  ammoWeaponType: string;
}): string | undefined {
  const {
    ammoWeaponType,
    attackerId,
    currentState,
    selectedMode,
    targetId,
    weapon,
  } = options;
  const attacker = currentState.units[attackerId];
  const target = currentState.units[targetId];
  if (!attacker || !target) return undefined;
  if (!isNemesisConfusableMissile({ ammoWeaponType, selectedMode, weapon })) {
    return undefined;
  }

  const interveningKeys = new Set(
    hexLine(attacker.position, target.position)
      .slice(1, -1)
      .map((coord) => `${coord.q},${coord.r}`),
  );
  if (interveningKeys.size === 0) return undefined;

  return Object.values(currentState.units)
    .filter(
      (unit) =>
        unit.id !== attackerId &&
        unit.id !== targetId &&
        unit.side === attacker.side &&
        !unit.destroyed &&
        unit.hasRetreated !== true &&
        unit.hasEjected !== true &&
        hasINarcPodType(unit, 'nemesis') &&
        interveningKeys.has(`${unit.position.q},${unit.position.r}`),
    )
    .sort(
      (a, b) =>
        hexLine(attacker.position, a.position).length -
        hexLine(attacker.position, b.position).length,
    )[0]?.id;
}

export function emitDesignatorMarkerApplied(options: {
  events: IGameEvent[];
  gameId: string;
  payload: IDesignatorMarkerAppliedPayload;
}): void {
  const { events, gameId, payload } = options;
  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.DesignatorMarkerApplied,
      payload.turn,
      GamePhase.WeaponAttack,
      payload,
      payload.attackerId,
    ),
  );
}

export function emitZeroDamageDesignatorHit(options: {
  events: IGameEvent[];
  gameId: string;
  turn: number;
  unitId: string;
  targetId: string;
  weaponId: string;
  attackRoll: number;
  toHitNumber: number;
  location: string;
  weapon: IWeapon;
  projectileCount: number | undefined;
  firingArc: 'front' | 'left' | 'right' | 'rear';
}): void {
  const {
    attackRoll,
    events,
    firingArc,
    gameId,
    location,
    projectileCount,
    targetId,
    toHitNumber,
    turn,
    unitId,
    weapon,
    weaponId,
  } = options;

  appendAttackResolvedEvent({
    events,
    gameId,
    turn,
    payload: {
      attackerId: unitId,
      targetId,
      weaponId,
      roll: attackRoll,
      toHitNumber,
      hit: true,
      location,
      damage: 0,
      heat: weapon.heat,
      ...(projectileCount !== undefined ? { projectileCount } : {}),
      attackerArc: firingArc,
    },
    actorId: unitId,
  });
}
