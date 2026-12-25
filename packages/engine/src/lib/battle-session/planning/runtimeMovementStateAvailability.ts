import { movementDeclarationLockInvalidState } from '@/utils/gameplay/movement';

import type { MovementStateContext } from './movementStateContext';

export function runtimeStateUnavailableReason(
  ctx: MovementStateContext,
): string | null {
  if (!ctx.activeUnitId) return 'No unit is active.';
  if (!ctx.canAct) return 'Not your turn.';
  const locked = movementDeclarationLockInvalidState(ctx.activeUnitLockState);
  return locked?.details ?? null;
}
