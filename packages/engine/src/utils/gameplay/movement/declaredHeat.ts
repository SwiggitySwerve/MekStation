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
  const declaration = turnEvents.find(
    (event) =>
      event.type === GameEventType.MovementDeclared && event.actorId === unitId,
  );
  if (!declaration) return undefined;
  return (declaration.payload as IMovementDeclaredPayload).heatGenerated;
}
