import {
  GameEventType,
  type IAttackResolvedPayload,
  type IGameState,
} from '@/types/gameplay';

import type { IDeclaredWeaponShot } from './weaponAttackShots';

/**
 * Wraps a shot resolver: records on the shot's first AttackResolved how often
 * the weapon fired, so the log holds the attacker's fired weapons.
 */
export function withShotsFired(
  resolve: (state: IGameState, shot: IDeclaredWeaponShot) => IGameState,
): (state: IGameState, shot: IDeclaredWeaponShot) => IGameState {
  return (state, shot) => {
    const { attackerId, events, weaponId } = shot;
    const firstEvent = events.length;
    const next = resolve(state, shot);
    const shotsFired =
      (next.units[attackerId].weaponsFiredThisTurn?.length ?? 0) -
      (state.units[attackerId].weaponsFiredThisTurn?.length ?? 0);
    const index = events.findIndex((event, at) => {
      if (at < firstEvent || event.type !== GameEventType.AttackResolved)
        return false;
      const payload = event.payload as IAttackResolvedPayload;
      return payload.attackerId === attackerId && payload.weaponId === weaponId;
    });
    if (shotsFired > 0 && index >= 0) {
      const payload = events[index].payload as IAttackResolvedPayload;
      events[index] = {
        ...events[index],
        payload: { ...payload, shotsFired },
      };
    }
    return next;
  };
}
