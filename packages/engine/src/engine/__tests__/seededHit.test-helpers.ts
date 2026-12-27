import {
  GameEventType,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay';

/**
 * A hand-made `AttackResolved` and the `DamageApplied` it caused on the
 * center torso, numbered after the session's last event. The report
 * attributes damage through this pair.
 */
export function seededHit(
  session: IGameSession,
  attackerId: string,
  targetId: string,
  damage: number,
  left: Pick<
    IDamageAppliedPayload,
    'armorRemaining' | 'structureRemaining' | 'locationDestroyed'
  >,
): [IGameEvent, IGameEvent] {
  const baseSeq = session.events.length;
  const turn = session.currentState.turn;
  const phase = session.currentState.phase;

  const resolvedEvent: IGameEvent = {
    id: `seed-resolved-${baseSeq}`,
    gameId: session.id,
    sequence: baseSeq,
    timestamp: new Date().toISOString(),
    type: GameEventType.AttackResolved,
    turn,
    phase,
    actorId: attackerId,
    payload: {
      attackerId,
      targetId,
      weaponId: 'ml-1',
      roll: 10,
      toHitNumber: 4,
      hit: true,
      location: 'center_torso',
      damage,
    },
  };
  const damageEvent: IGameEvent = {
    id: `seed-damage-${baseSeq + 1}`,
    gameId: session.id,
    sequence: baseSeq + 1,
    timestamp: new Date().toISOString(),
    type: GameEventType.DamageApplied,
    turn,
    phase,
    actorId: targetId,
    payload: {
      unitId: targetId,
      location: 'center_torso',
      damage,
      ...left,
    } as IDamageAppliedPayload,
  };
  return [resolvedEvent, damageEvent];
}
