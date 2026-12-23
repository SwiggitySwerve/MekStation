import {
  GameEventType,
  GamePhase,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type IGameEvent,
} from '@/types/gameplay';

const DAMAGE: readonly GameEventType[] = [
  GameEventType.DamageApplied,
  GameEventType.LocationDestroyed,
  GameEventType.TransferDamage,
];

/**
 * In each weapon phase every shot is declared before any resolves, each
 * resolves once, and damage follows a resolved shot.
 */
export function expectDeclaredThenResolved(
  events: readonly IGameEvent[],
): void {
  const waiting = new Map<string, number>();
  let resolvingTurn: number | undefined;
  let shots = 0;
  for (const event of events) {
    if (event.type === GameEventType.AttackDeclared) {
      expect(resolvingTurn).not.toBe(event.turn);
      const { attackerId, weapons } = event.payload as IAttackDeclaredPayload;
      const shot = `${event.turn}:${attackerId}:${weapons[0]}`;
      expect(waiting.has(shot)).toBe(false);
      waiting.set(shot, event.turn);
      shots += 1;
    } else if (
      event.type === GameEventType.AttackResolved ||
      (event.type === GameEventType.AttackInvalid &&
        resolvingTurn === event.turn)
    ) {
      resolvingTurn = event.turn;
      const { attackerId, weaponId } = event.payload as IAttackResolvedPayload;
      expect(waiting.delete(`${event.turn}:${attackerId}:${weaponId}`)).toBe(
        true,
      );
    } else if (
      DAMAGE.includes(event.type) &&
      event.phase === GamePhase.WeaponAttack
    ) {
      expect(resolvingTurn).toBe(event.turn);
    }
  }
  expect(shots).toBeGreaterThan(0);
  expect([...waiting.keys()]).toEqual([]);
}
