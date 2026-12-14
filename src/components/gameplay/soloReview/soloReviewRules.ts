/**
 * Reads the rules recorded in a solo battle's opening for the review screen.
 * The player's copy of the opening has the server-held seed removed, so the
 * full opening check in readReplayBattleRules cannot run on it. For that copy
 * only, a development opening shows its recorded rules record as written
 * (BattleRulesSummary still schema-checks it) and anything else goes through
 * the shared replay reader unchanged. Nothing is ever filled in.
 *
 * @spec openspec/specs/campaign-presets/spec.md
 * @spec openspec/specs/replay-library/spec.md
 */
import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import {
  readReplayBattleRules,
  type IReplayBattleRules,
} from '@/components/audit/replay/replayBattleRules';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import { battleRuleEnabled } from '@/utils/gameplay/battleOpening';

export function readSoloReviewRules(
  events: readonly IGameEvent[],
): IReplayBattleRules | undefined {
  const first = events[0];
  if (first?.type !== GameEventType.GameCreated) return undefined;
  const payload = first.payload as IGameCreatedPayload;
  if (Object.hasOwn(payload.config ?? {}, 'seed'))
    return readReplayBattleRules(events);
  let recordsRules: boolean;
  try {
    recordsRules = battleRuleEnabled(payload, 'recordedHouseRules');
  } catch {
    return { kind: 'unreadable' };
  }
  // Published (writer 2) openings never carry private fields; the shared
  // reader refuses them without needing the seed.
  if (!recordsRules) return readReplayBattleRules(events);
  const rules = payload.config?.houseRules;
  return rules ? { kind: 'recorded', rules } : { kind: 'unreadable' };
}
