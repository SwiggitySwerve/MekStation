/**
 * Reads the rules a replayed battle was frozen with. Only the validated
 * opening counts; a missing or rejected record is never filled in.
 *
 * @spec openspec/specs/campaign-presets/spec.md
 * @spec openspec/specs/replay-library/spec.md
 */
import { useMemo } from 'react';

import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { reviewBattleRules } from '@/utils/gameplay/battleOpening';

export type IReplayBattleRules =
  | { readonly kind: 'recorded'; readonly rules: RecordedHouseRules }
  | { readonly kind: 'not-recorded' }
  | { readonly kind: 'unreadable' };

/** Undefined when the log has no opening or the battle had no campaign. */
export function readReplayBattleRules(
  events: readonly IGameEvent[],
): IReplayBattleRules | undefined {
  const first = events[0];
  if (first?.type !== GameEventType.GameCreated) return undefined;
  const payload = first.payload as IGameCreatedPayload;
  let reviewed: ReturnType<typeof reviewBattleRules>;
  try {
    reviewed = reviewBattleRules(payload);
  } catch {
    return { kind: 'unreadable' };
  }
  if (reviewed !== 'Rules not recorded')
    return { kind: 'recorded', rules: reviewed };
  return payload.config?.campaignId ? { kind: 'not-recorded' } : undefined;
}

/** Reads once per loaded log, not on every playback step. */
export function useReplayBattleRules(
  events: readonly IGameEvent[] | null,
): IReplayBattleRules | undefined {
  return useMemo(
    () => (events ? readReplayBattleRules(events) : undefined),
    [events],
  );
}
