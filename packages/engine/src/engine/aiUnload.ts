/**
 * When the computer lets infantry out of its vehicles: once an enemy it sees is
 * within reach of their weapons, or the vehicle cannot drive any more. That is
 * MekStation's own judgment, not Princess's; the computer loads nobody.
 */
import type { IGameSession, IHexCoordinate } from '@/types/gameplay';
import type { ICargoOrder } from '@/types/gameplay/CargoOrder';

import { passengersOf } from '@/utils/gameplay/gameState/passengerState';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import {
  appendCargoOrder,
  cargoMoveRefusal,
} from '@/utils/gameplay/transport/cargoOrder';

import { visibleOpponents, type IAIMovementTurn } from './aiMovementPlanning';

type IUnloadTurn = Pick<
  IAIMovementTurn,
  'grid' | 'unitId' | 'weaponsByUnit' | 'gunneryByUnit' | 'movementByUnit'
>;

/** Who should get off once `unitId` stands at `to`, as an order. */
export function chooseAIUnload(
  session: IGameSession,
  {
    grid,
    unitId,
    weaponsByUnit,
    gunneryByUnit,
    movementByUnit = new Map(),
  }: IUnloadTurn,
  to: IHexCoordinate,
): ICargoOrder | undefined {
  const aboard = passengersOf(session.currentState, unitId);
  const carrier = session.currentState.units[unitId];
  if (aboard.length === 0 || !carrier) return undefined;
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
  const move = { session, unitId, to, grid, movementByUnit };
  const unitIds: string[] = [];
  for (const { unit } of aboard) {
    const reach = Math.max(
      0,
      ...(weaponsByUnit.get(unit.id) ?? []).map(({ longRange }) => longRange),
    );
    if (drives && nearest > reach) continue;
    const next = [...unitIds, unit.id];
    if (!cargoMoveRefusal(move, { kind: 'unload', unitIds: next }, 0))
      unitIds.push(unit.id);
  }
  return unitIds.length > 0 ? { kind: 'unload', unitIds } : undefined;
}

/** The session after `unitId` has moved, with those out who should fight. */
export function withAIUnload(
  session: IGameSession,
  turn: IUnloadTurn,
): IGameSession {
  const { unitId, grid, movementByUnit = new Map() } = turn;
  const to = session.currentState.units[unitId]?.position;
  const order = to && chooseAIUnload(session, turn, to);
  return order
    ? appendCargoOrder(
        session,
        { session, unitId, to, grid, movementByUnit },
        order,
      )
    : session;
}
