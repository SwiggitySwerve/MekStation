/**
 * Deterministic validation of a recorded opening. Only this reader can
 * establish that a detached payload can be reused by another projection.
 */
import type { IGameCreatedPayload } from '@/types/gameplay/GameSessionInterfaces';

import { validateBattleFlags } from '@/types/gameplay/HouseRules';
import {
  LIVE_TURN_RELEASE,
  isReplayFidelityRuleEnabled,
  readReplayFidelityVersion,
} from '@/types/gameplay/ReplayFidelityVersion';

import {
  recordedGameCreatedSchema,
  liveGameCreatedSchema,
} from './CombatLifecycleBaselineSchemaPack';
import { deepFreeze, eventStorageCopy, isCanonicalImage } from './eventValues';

const verifiedOpenings = new WeakSet<IGameCreatedPayload>();

function isVerifiedOpening(payload: IGameCreatedPayload): boolean {
  return verifiedOpenings.has(payload);
}

function hasPrivateBattleFields(payload: IGameCreatedPayload): boolean {
  return (
    Object.hasOwn(payload, 'turnSequence') ||
    Object.hasOwn(payload.config ?? {}, 'houseRules') ||
    (payload.units?.some(
      (unit) =>
        Object.hasOwn(unit, 'campaignCondition') ||
        Object.hasOwn(unit, 'crewFatigue') ||
        Object.hasOwn(unit, 'arrivesOnTurn') ||
        Object.hasOwn(unit, 'playedBy') ||
        Object.hasOwn(unit, 'startHex') ||
        Object.hasOwn(unit, 'aboard'),
    ) ??
      false)
  );
}

export function battleRuleEnabled(
  payload: IGameCreatedPayload,
  name: keyof typeof LIVE_TURN_RELEASE.rules,
): boolean {
  const version = readReplayFidelityVersion(payload, LIVE_TURN_RELEASE.writer);
  return isReplayFidelityRuleEnabled(version, LIVE_TURN_RELEASE.rules[name]);
}

/** Preserve historical payloads by reference. Never upgrade them implicitly. */
export function readBattleOpening(
  payload: IGameCreatedPayload,
): IGameCreatedPayload {
  if (isVerifiedOpening(payload)) return payload;
  if (!battleRuleEnabled(payload, 'recordedHouseRules')) {
    if (hasPrivateBattleFields(payload))
      throw new Error(
        'houseRules, campaignCondition, crewFatigue, arrivesOnTurn, playedBy, startHex, aboard and turnSequence require a recorded battle opening',
      );
    return payload;
  }
  // Validate the exact detached image a new process will read, retaining
  // the producer's key order. A caller's own freeze proves nothing, but a
  // canonical image is already such a detached, frozen copy.
  const detached = isCanonicalImage(payload)
    ? payload
    : eventStorageCopy(payload);
  const schema = battleRuleEnabled(detached, 'sequencedTurns')
    ? liveGameCreatedSchema
    : recordedGameCreatedSchema;
  schema.parse(detached);
  validateBattleFlags(detached.config.optionalRules);
  deepFreeze(detached);
  verifiedOpenings.add(detached);
  return detached;
}
