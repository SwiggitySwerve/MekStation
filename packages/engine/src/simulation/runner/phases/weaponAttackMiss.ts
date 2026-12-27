import type { FiringArc, IGameEvent, IGameState } from '@/types/gameplay';

import { missSpendsAmmoAndHeat } from '@/utils/gameplay/clusterWeapons';

import type { IWeapon } from '../../ai/types';

import { appendAttackResolvedEvent } from './utils';
import { markWeaponFiredForHeat } from './weaponAttackFiringModes';
import { consumeWeaponRounds } from './weaponAttackHitResolution.helpers';

export function resolveWeaponAttackMiss(options: {
  readonly currentState: IGameState;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly attackerId: string;
  readonly targetId: string;
  readonly weaponId: string;
  readonly weapon: IWeapon;
  readonly indirect: boolean;
  /** Heat and shots of the mode, a shot that had no round left included. */
  readonly modeHeat: number;
  readonly modeShots: number;
  readonly shotsFired: number;
  readonly ammoWeaponType: string;
  readonly attackRoll: number;
  readonly toHitNumber: number;
  readonly firingArc: FiringArc;
}): IGameState {
  const {
    ammoWeaponType,
    attackRoll,
    attackerId,
    events,
    firingArc,
    gameId,
    indirect,
    modeHeat,
    modeShots,
    shotsFired,
    targetId,
    toHitNumber,
    weapon,
    weaponId,
  } = options;
  let { currentState } = options;

  const spendOnMiss = missSpendsAmmoAndHeat(
    weapon.id,
    weapon.name,
    indirect ? 'Indirect' : undefined,
  );
  if (spendOnMiss) {
    currentState = markWeaponFiredForHeat(
      currentState,
      attackerId,
      weapon.id,
      modeShots,
    );
  }

  appendAttackResolvedEvent({
    events,
    gameId,
    turn: currentState.turn,
    payload: {
      attackerId,
      targetId,
      weaponId,
      roll: attackRoll,
      toHitNumber,
      hit: false,
      heat: spendOnMiss ? modeHeat : 0,
      attackerArc: firingArc,
    },
    actorId: attackerId,
  });

  if (!spendOnMiss) {
    return currentState;
  }

  return consumeWeaponRounds(shotsFired, {
    currentState,
    events,
    gameId,
    attackerId,
    weapon,
    ammoWeaponType,
  });
}
