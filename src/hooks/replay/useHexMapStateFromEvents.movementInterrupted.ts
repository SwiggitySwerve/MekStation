import type {
  Facing,
  IGameEvent,
  IHexCoordinate,
  IMovementInterruptedPayload,
} from '@/types/gameplay';

/** The replayed unit facts a stopped move changes. */
interface IPlacedAccumulator {
  position: IHexCoordinate;
  facing: Facing;
}

/** Where a move that stopped on the way left the mover and whoever gave way. */
export function applyMovementInterruptedEvent(
  event: IGameEvent,
  context: { readonly accumulators: ReadonlyMap<string, IPlacedAccumulator> },
): void {
  const payload = event.payload as IMovementInterruptedPayload;
  const acc = context.accumulators.get(payload.unitId);
  if (acc) {
    acc.position = payload.at;
    acc.facing = payload.facing;
  }
  for (const { unitId, to } of payload.displaced ?? []) {
    const other = context.accumulators.get(unitId);
    if (other) other.position = to;
  }
}
