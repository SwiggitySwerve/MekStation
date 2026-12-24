import type { IGameEvent, IGmCorrectionAppliedPayload } from '@/types/gameplay';

import type { UnitAccumulator } from './useHexMapStateFromEvents.tokens';

/** Puts the values of a GM correction on the replayed unit's token. */
export function applyGmCorrectionToToken(
  event: IGameEvent,
  { accumulators }: { readonly accumulators: Map<string, UnitAccumulator> },
): void {
  const payload = event.payload as IGmCorrectionAppliedPayload;
  const acc = accumulators.get(payload.unitId);
  if (!acc) return;
  if (payload.family === 'heat') {
    acc.currentHeat = payload.heat;
    return;
  }
  acc.position = payload.position;
  acc.facing = payload.facing;
}
