import { weaponTypeFromMountId } from '@/utils/gameplay/weaponTypeText';
export { weaponTypeFromMountId };
import type { IToHitModifier } from '@/types/gameplay';
import type { IAmmoSlotState } from '@/types/gameplay/GameSessionInterfaces';

import { FiringArc, RangeBracket } from '@/types/gameplay';
import { explosionDamagePerRound } from '@/utils/gameplay/ammoTracking/roundDamage';

import type { IWeapon } from '../../ai/types';

export { emitCritEvents } from './weaponAttackCriticalEvents';

/**
 * Map a `RangeBracket` enum value to the literal subset accepted by the
 * `IAttackDeclaredPayload.range` field. `OutOfRange` is filtered upstream
 * (emits `AttackInvalid` instead) so it never reaches this helper.
 */
export function bracketToPayloadRange(
  bracket: RangeBracket,
): 'short' | 'medium' | 'long' | 'extreme' {
  switch (bracket) {
    case RangeBracket.Short:
      return 'short';
    case RangeBracket.Medium:
      return 'medium';
    case RangeBracket.Long:
      return 'long';
    case RangeBracket.Extreme:
      return 'extreme';
    default:
      // Defensive: callers MUST filter `OutOfRange` before reaching this
      // helper; unknown brackets fall back to the most pessimistic band.
      return 'long';
  }
}

/**
 * Project the to-hit modifier list emitted by `calculateToHit` into the
 * `IToHitModifier` event-payload shape. A fresh array keeps payloads
 * decoupled from detail-type evolution.
 */
export function modifiersToPayload(
  modifiers: ReadonlyArray<{
    readonly name: string;
    readonly value: number;
    readonly source: string;
  }>,
): readonly IToHitModifier[] {
  return modifiers.map((m) => ({
    name: m.name,
    value: m.value,
    source: m.source,
  }));
}

export function toFiringArc(
  arc: 'front' | 'left' | 'right' | 'rear',
): FiringArc {
  switch (arc) {
    case 'front':
      return FiringArc.Front;
    case 'left':
      return FiringArc.Left;
    case 'right':
      return FiringArc.Right;
    case 'rear':
      return FiringArc.Rear;
  }
}

/**
 * Resolve the per-round damage of an ammo bin from the attacker's catalog
 * weapon list. Fixtures that omit a matching weapon fall back to `1` so the
 * explosion still carries a non-zero damage signal.
 */
export function damagePerRoundForBin(
  bin: IAmmoSlotState,
  unitWeapons: readonly IWeapon[] | undefined,
): number {
  return (
    bin.damagePerRound ?? explosionDamagePerRound(bin, unitWeapons ?? []) ?? 1
  );
}
