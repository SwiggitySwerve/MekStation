import {
  GameEventType,
  type IGameEvent,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';

/** Read the committed heat before any conversion or movement reserves were cleared.
 * A zero is authoritative. An absent declaration leaves fallback to the caller. */
export function declaredMovementHeatForUnit(
  turnEvents: readonly IGameEvent[],
  unitId: string,
): number | undefined {
  const declarations = turnEvents.filter(
    (event) =>
      event.type === GameEventType.MovementDeclared && event.actorId === unitId,
  );
  if (declarations.length === 0) return undefined;
  // Orders given after a fall record what they add to the first one.
  return declarations.reduce((total, event, index) => {
    const payload = event.payload as IMovementDeclaredPayload;
    return index === 0 || payload.afterFall
      ? total + payload.heatGenerated
      : total;
  }, 0);
}
