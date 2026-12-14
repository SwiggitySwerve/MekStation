/**
 * Deterministic validation of a recorded opening. Only this reader can
 * establish that a detached payload can be reused by another projection.
 * @spec openspec/specs/replay-library/spec.md
 */
import type { IGameCreatedPayload } from '@/types/gameplay/GameSessionInterfaces';

import { validateBattleFlags } from '@/types/gameplay/HouseRules';
import {
  RECORDED_BATTLE_RELEASE,
  isReplayFidelityRuleEnabled,
  readReplayFidelityVersion,
} from '@/types/gameplay/ReplayFidelityVersion';

import { recordedGameCreatedSchema } from './CombatLifecycleBaselineSchemaPack';
import { deepFreeze, eventStorageCopy } from './eventValues';

const verifiedOpenings = new WeakSet<IGameCreatedPayload>();

export function isVerifiedOpening(payload: IGameCreatedPayload): boolean {
  return verifiedOpenings.has(payload);
}

function hasPrivateBattleFields(payload: IGameCreatedPayload): boolean {
  return (
    Object.hasOwn(payload.config ?? {}, 'houseRules') ||
    (payload.units?.some((unit) => Object.hasOwn(unit, 'campaignCondition')) ??
      false)
  );
}

export function battleRuleEnabled(
  payload: IGameCreatedPayload,
  name: keyof typeof RECORDED_BATTLE_RELEASE.rules,
): boolean {
  const version = readReplayFidelityVersion(
    payload,
    RECORDED_BATTLE_RELEASE.writer,
  );
  return isReplayFidelityRuleEnabled(
    version,
    RECORDED_BATTLE_RELEASE.rules[name],
  );
}

/** Preserve historical payloads by reference. Never upgrade them implicitly. */
export function readBattleOpening(
  payload: IGameCreatedPayload,
): IGameCreatedPayload {
  if (isVerifiedOpening(payload)) return payload;
  if (!battleRuleEnabled(payload, 'recordedHouseRules')) {
    if (hasPrivateBattleFields(payload))
      throw new Error(
        'houseRules and campaignCondition require a recorded battle opening',
      );
    return payload;
  }
  // Validate the exact detached image a new process will read, retaining
  // the producer's key order. A caller's own freeze proves nothing.
  const detached = eventStorageCopy(payload);
  recordedGameCreatedSchema.parse(detached);
  validateBattleFlags(detached.config.optionalRules);
  deepFreeze(detached);
  verifiedOpenings.add(detached);
  return detached;
}
