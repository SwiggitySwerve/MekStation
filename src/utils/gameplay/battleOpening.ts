/**
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 */
import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import { developmentGameCreatedSchema } from '@/lib/events/replay/CombatLifecycleBaselineSchemaPack';
import { deepFreeze, eventStorageCopy } from '@/lib/events/replay/eventValues';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import {
  HISTORICAL_RANGED_RULES,
  type RangedRules,
  type RecordedHouseRules,
} from '@/types/gameplay/HouseRules';
import {
  DEVELOPMENT_REPLAY_RELEASE,
  isReplayFidelityRuleEnabled,
  readReplayFidelityVersion,
} from '@/types/gameplay/ReplayFidelityVersion';
import { toCanonicalJson } from '@/utils/events/hashUtils';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { validateBattleFlags } from './houseRules';

const verifiedOpenings = new WeakSet<IGameCreatedPayload>();
/** Both public replay partitions share an ID index. Keep new development
 * IDs out of it even if a caller substitutes a published opening. */
export const DEVELOPMENT_MATCH_PREFIX = 'dev-campaign-v3-';

function hasPrivateBattleFields(payload: IGameCreatedPayload): boolean {
  return (
    Object.hasOwn(payload.config ?? {}, 'houseRules') ||
    (payload.units?.some((unit) => Object.hasOwn(unit, 'campaignCondition')) ??
      false)
  );
}

/** Admission to the published replay writers and ordinary encounter links.
 * Check every opening before any manifest read, repair or write. */
export function isPublishedBattleHistory(
  matchId: string,
  events: readonly IGameEvent[],
): boolean {
  if (matchId.startsWith(DEVELOPMENT_MATCH_PREFIX)) return false;
  try {
    return events.every((event) => {
      if (event.gameId.startsWith(DEVELOPMENT_MATCH_PREFIX)) return false;
      if (event.type !== GameEventType.GameCreated) return true;
      readReplayFidelityVersion(event.payload);
      return !hasPrivateBattleFields(event.payload as IGameCreatedPayload);
    });
  } catch {
    return false;
  }
}

export function battleRuleEnabled(
  payload: IGameCreatedPayload,
  name: keyof typeof DEVELOPMENT_REPLAY_RELEASE.rules,
): boolean {
  const version = readReplayFidelityVersion(
    payload,
    DEVELOPMENT_REPLAY_RELEASE.writer,
  );
  return isReplayFidelityRuleEnabled(
    version,
    DEVELOPMENT_REPLAY_RELEASE.rules[name],
  );
}

/** Preserve historical payloads by reference. Never upgrade them implicitly. */
export function readBattleOpening(
  payload: IGameCreatedPayload,
): IGameCreatedPayload {
  if (verifiedOpenings.has(payload)) return payload;
  if (!battleRuleEnabled(payload, 'recordedHouseRules')) {
    if (hasPrivateBattleFields(payload))
      throw new Error(
        'houseRules and campaignCondition require a development battle opening',
      );
    return payload;
  }
  // Validate the exact detached image a new process will read, retaining
  // the producer's key order. A caller's own freeze proves nothing.
  const detached = eventStorageCopy(payload);
  developmentGameCreatedSchema.parse(detached);
  validateBattleFlags(detached.config.optionalRules);
  deepFreeze(detached);
  verifiedOpenings.add(detached);
  return detached;
}

function sameRecordedValue(expected: unknown, actual: unknown) {
  return (
    expected === actual || toCanonicalJson(expected) === toCanonicalJson(actual)
  );
}

/** Adoption can be called with a session assembled outside the hydration owner. */
export function assertBattleOpeningMatches(
  session: IGameSession,
): IGameCreatedPayload | undefined {
  const first = session.events[0];
  if (first?.type !== GameEventType.GameCreated) {
    if (session.config.houseRules || session.currentState.rangedRules)
      throw new Error('Missing battle opening');
    return;
  }
  const opening = readBattleOpening(first.payload as IGameCreatedPayload);
  if (
    !opening.config?.houseRules &&
    !session.config.houseRules &&
    !session.currentState.rangedRules
  )
    return opening;
  const provenance = historicalContinuationOf(session);
  const expected = provenance
    ? battleContinuationRules(opening, provenance.verifiedSource)
    : opening.config.houseRules?.values;
  if (
    !sameRecordedValue(opening.config, session.config) ||
    !sameRecordedValue(opening.units, session.units) ||
    !sameRecordedValue(expected, session.currentState.rangedRules)
  ) {
    throw new Error('Battle settings differ from the recorded opening');
  }
  return opening;
}

/** A scratch engine owns every mutable value, including the event envelope.
 * Reuse only payloads this reader has already detached and frozen. */
export function copyBattleDecisionEvents(
  session: IGameSession,
): readonly IGameEvent[] {
  const opening = assertBattleOpeningMatches(session);
  if (!opening || !verifiedOpenings.has(opening))
    return eventStorageCopy(session.events);
  const { payload: _payload, ...envelope } = session.events[0];
  return [
    { ...eventStorageCopy(envelope), payload: opening },
    ...eventStorageCopy(session.events.slice(1)),
  ];
}

/** Only trusted archive provenance can disambiguate two builds that both wrote 2. */
export const HISTORICAL_BATTLE_SOURCE =
  'd5b4184e848829c6f087996691178522d7d90f72';
export interface IBattleContinuation {
  readonly continuation: true;
  /** Trusted external archive metadata. Never read this from the saved event. */
  readonly verifiedSource?: string;
}

/** Only the already-verified runtime object survives a scratch decision.
 * A JSON lookalike has to provide its original provenance again. */
export function historicalContinuationOf(
  session: IGameSession,
): IBattleContinuation | undefined {
  return session.currentState.rangedRules === HISTORICAL_RANGED_RULES
    ? { continuation: true, verifiedSource: HISTORICAL_BATTLE_SOURCE }
    : undefined;
}
export function reviewBattleRules(
  payload: IGameCreatedPayload,
): RecordedHouseRules | 'Rules not recorded' {
  const { config } = readBattleOpening(payload);
  return config.houseRules ?? 'Rules not recorded';
}

export function battleContinuationRules(
  payload: IGameCreatedPayload,
  verifiedSource?: string,
): RangedRules {
  const { config, replayFidelityVersion, units } = readBattleOpening(payload);
  if (config.houseRules) return config.houseRules.values;
  // d5b4184e8 toHit/stateHydration.ts:94 applied wounds to every family.
  // Today's non-Mek crew rules and damage models cannot resume that build.
  if (
    verifiedSource === HISTORICAL_BATTLE_SOURCE &&
    replayFidelityVersion === 2 &&
    units.every(
      (unit) =>
        isBattleMechLikeUnitType(unit.unitType) &&
        !unit.vehicleInit &&
        !unit.aerospaceInit &&
        !unit.infantryInit &&
        !unit.battleArmorInit &&
        !unit.protoMechInit,
    )
  )
    return HISTORICAL_RANGED_RULES;
  throw new Error(
    'Rules not recorded. Review the log or recover with the verified original build.',
  );
}
