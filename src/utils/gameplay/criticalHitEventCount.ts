/**
 * Slot count carried by one legacy `CriticalHit` event.
 *
 * Current emitters write one event per resolved slot with `count: 1`;
 * records that omit `count` default to one slot. This module is the
 * single owner of that rule for every reader that totals `CriticalHit`.
 *
 * Imports are type-only and relative so the CLI simulation runner and
 * browser bundles can both load it.
 *
 * @spec openspec/specs/combat-resolution/spec.md
 */

import type { ICriticalHitPayload } from '../../types/gameplay/GameSessionStatusEvents';

export function criticalHitEventCount(
  payload: Pick<ICriticalHitPayload, 'count'>,
): number {
  return payload.count ?? 1;
}
