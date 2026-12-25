/**
 * When the computer lets infantry out of its vehicles: once an enemy it sees is
 * within reach of their weapons, or the vehicle cannot drive any more. That is
 * MekStation's own judgment, not Princess's; the computer loads nobody.
 */
import type { IGameSession } from '@/types/gameplay';

import { passengersOf } from '@/utils/gameplay/gameState/passengerState';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { appendCargoOrder } from '@/utils/gameplay/transport/cargoOrder';

import { visibleOpponents, type IAIMovementTurn } from './aiMovementPlanning';

/** The session after `unitId` has moved, with those out who should fight. */
export function withAIUnload(
  session: IGameSession,
  {
    grid,
    unitId,
    weaponsByUnit,
    gunneryByUnit,
    movementByUnit = new Map(),
  }: Pick<
    IAIMovementTurn,
    'grid' | 'unitId' | 'weaponsByUnit' | 'gunneryByUnit' | 'movementByUnit'
  >,
): IGameSession {
  const aboard = passengersOf(session.currentState, unitId);
  const carrier = session.currentState.units[unitId];
  if (aboard.length === 0 || !carrier) return session;
  const { position: to } = carrier;
  const drives =
    (resolveRuntimeMovementCapability(carrier, movementByUnit.get(unitId))
      ?.walkMP ?? 0) > 0;
  const nearest = Math.min(
    ...visibleOpponents(
      session,
      grid,
      carrier.side,
      weaponsByUnit,
      gunneryByUnit,
    ).map(({ position }) => hexDistance(position, to)),
  );
  // One at a time: a hex may take the first and not the second.
  return aboard.reduce((next, { unit: { id } }) => {
    const reach = Math.max(
      0,
      ...(weaponsByUnit.get(id) ?? []).map(({ longRange }) => longRange),
    );
    return drives && nearest > reach
      ? next
      : appendCargoOrder(
          next,
          { session: next, unitId, to, grid, movementByUnit },
          { kind: 'unload', unitIds: [id] },
        );
  }, session);
}
