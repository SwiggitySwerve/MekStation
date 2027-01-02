/**
 * Deterministic validation of a recorded opening. Only this reader can
 * establish that a detached payload can be reused by another projection.
 */
import type { IGameCreatedPayload } from '@/types/gameplay/GameSessionInterfaces';

import { validateBattleFlags } from '@/types/gameplay/HouseRules';
import {
  BATTLEFIELD_RELEASE,
  isReplayFidelityRuleEnabled,
  readReplayFidelityVersion,
} from '@/types/gameplay/ReplayFidelityVersion';
import { hasFieldWorks } from '@/types/gameplay/TerrainTypeDefinitions';

import {
  battlefieldGameCreatedSchema,
  recordedGameCreatedSchema,
  liveGameCreatedSchema,
} from './CombatLifecycleBaselineSchemaPack';
import { deepFreeze, eventStorageCopy, isCanonicalImage } from './eventValues';
import { assertTunnelsFit } from './recordedTunnels';

const verifiedOpenings = new WeakSet<IGameCreatedPayload>();

function hasPrivateBattleFields(payload: IGameCreatedPayload): boolean {
  return (
    Object.hasOwn(payload, 'turnSequence') ||
    Object.hasOwn(payload, 'tunnels') ||
    Object.hasOwn(payload.config ?? {}, 'houseRules') ||
    Object.hasOwn(payload.config ?? {}, 'mapHalfWidth') ||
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
  name: keyof typeof BATTLEFIELD_RELEASE.rules,
): boolean {
  const { rules, writer } = BATTLEFIELD_RELEASE;
  const version = readReplayFidelityVersion(payload, writer);
  // Producer 5 records both orders of play, and its opening names one.
  if (
    name === 'sequencedTurns' &&
    isReplayFidelityRuleEnabled(version, rules.infantryTrenches)
  )
    return payload.turnSequence === 'alternating';
  return isReplayFidelityRuleEnabled(version, rules[name]);
}

/** Preserve historical payloads by reference. Never upgrade them implicitly. */
export function readBattleOpening(
  payload: IGameCreatedPayload,
): IGameCreatedPayload {
  if (verifiedOpenings.has(payload)) return payload;
  if (!battleRuleEnabled(payload, 'recordedHouseRules')) {
    if (hasPrivateBattleFields(payload))
      throw new Error(
        'houseRules, mapHalfWidth, campaignCondition, crewFatigue, arrivesOnTurn, playedBy, startHex, aboard, tunnels and turnSequence require a recorded battle opening',
      );
    if (hasFieldWorks(payload.hexTerrain))
      throw new Error('Field works require replay producer 5.');
    return payload;
  }
  // Validate the exact detached image a new process will read, retaining
  // the producer's key order. A caller's own freeze proves nothing, but a
  // canonical image is already such a detached, frozen copy.
  const detached = isCanonicalImage(payload)
    ? payload
    : eventStorageCopy(payload);
  const schema = battleRuleEnabled(detached, 'infantryTrenches')
    ? battlefieldGameCreatedSchema
    : battleRuleEnabled(detached, 'sequencedTurns')
      ? liveGameCreatedSchema
      : recordedGameCreatedSchema;
  schema.parse(detached);
  validateBattleFlags(detached.config.optionalRules);
  assertTunnelsFit(detached);
  deepFreeze(detached);
  verifiedOpenings.add(detached);
  return detached;
}
