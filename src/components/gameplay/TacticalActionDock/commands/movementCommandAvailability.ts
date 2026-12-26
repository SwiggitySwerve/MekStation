import type { ITacticalCommandContext } from '@/types/gameplay';

import { movementDeclarationLockInvalidState } from '@/utils/gameplay/movement';

export function movementActiveUnitLockUnavailableReason(
  ctx: ITacticalCommandContext,
  missingUnitReason: string,
): string | null {
  if (!ctx.activeUnitId) return missingUnitReason;
  const locked = movementDeclarationLockInvalidState(ctx.activeUnitLockState);
  return locked?.details ?? null;
}
