import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IDesignatorMarkerAppliedPayload,
} from '@/types/gameplay';
import { nemesisInterceptors } from '@/utils/gameplay/designatorMarkers';

import type { IWeapon, IWeaponFiringMode } from '../../ai/types';

import { appendAttackResolvedEvent, createGameEvent } from './utils';

export {
  iNarcHomingTeams,
  hasINarcPodType,
} from '@/utils/gameplay/missileGuidance';

/** The unit a confusable shot goes to instead: the nearest Nemesis pod in its
 * way. The simulator moves the whole shot there. */
export function findINarcNemesisRedirectTarget(options: {
  currentState: IGameState;
  attackerId: string;
  targetId: string;
  weapon: IWeapon;
  selectedMode: IWeaponFiringMode | undefined;
  ammoWeaponType: string;
}): string | undefined {
  const { weapon } = options;
  return nemesisInterceptors(
    options.currentState.units,
    options.attackerId,
    options.targetId,
    {
      weapon,
      ammunition: options.ammoWeaponType,
      ammoState: options.currentState.units[options.attackerId]?.ammoState,
      indirect: /\bindirect\b/i.test(options.selectedMode?.id ?? ''),
      artemisLinked:
        weapon.hasArtemisIV === true ||
        weapon.hasPrototypeArtemisIV === true ||
        weapon.hasArtemisV === true,
    },
  )[0];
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
