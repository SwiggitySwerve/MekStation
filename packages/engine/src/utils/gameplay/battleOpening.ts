import type {
  IGameConfig,
  IGameCreatedPayload,
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import { isBatteredForceOpening } from '@/constants/scenario/modifiers/batteredForce';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import {
  readBattleOpening,
  battleRuleEnabled,
} from '@/lib/events/replay/RecordedBattleOpening';
import { battleSeedSchema } from '@/types/gameplay/BattleLimits';
import { GameEventType, GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import {
  HISTORICAL_RANGED_RULES,
  STANDALONE_HOUSE_RULES,
  type RangedRules,
  type RecordedHouseRules,
} from '@/types/gameplay/HouseRules';
import {
  BATTLEFIELD_RELEASE,
  LIVE_TURN_RELEASE,
  RECORDED_BATTLE_RELEASE,
  ReplayFidelityVersionError,
} from '@/types/gameplay/ReplayFidelityVersion';
import { hasFieldWorks } from '@/types/gameplay/TerrainTypeDefinitions';
import { toCanonicalJson } from '@/utils/events/hashUtils';
import { itemAt } from '@/utils/indexed';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { boardOfBattle } from './boardShape';
import { validateBattleFlags } from './houseRules';
import { identitySeed } from './identitySeed';
import { opensOnRectangle } from './rectangleDoors';
import { isUnsavedBattle } from './unsavedBattles';

export {
  battleRuleEnabled,
  readBattleOpening,
} from '@/lib/events/replay/RecordedBattleOpening';

/** The producer owns the seed. Scenarios may supply flags, never a campaign selection. */
export function prepareUnlinkedBattle(
  config: IGameConfig,
  seed: number,
): IGameConfig {
  if (config.campaignId != null || Object.hasOwn(config, 'houseRules'))
    throw new Error('A linked battle needs its authorized campaign rules.');
  if (config.seed != null && config.seed !== seed)
    throw new Error('Battle seed differs from the producer seed.');
  validateBattleFlags(config.optionalRules);
  return {
    ...config,
    optionalRules: [...config.optionalRules],
    seed: battleSeedSchema.parse(seed),
    houseRules: STANDALONE_HOUSE_RULES,
  };
}

/** Bare session builders (notably lobby mirrors) have only the host's
 * immutable match id. Engines and simulations supply the seed they use.
 * A bound selection must arrive complete, including its own seed. */
export function battleConfigForRecording(
  config: IGameConfig,
  gameId: string,
): IGameConfig {
  if (Object.hasOwn(config, 'houseRules')) return config;
  return prepareUnlinkedBattle(config, config.seed ?? identitySeed(gameId));
}

/**
 * The producer and the order of play a new battle records; both writers of an
 * opening take them from here. Producer 5 when the battlefield needs it, which
 * names either order; otherwise 4 for alternating turns and 3, which names
 * none, for six phases. A further rule of `BATTLEFIELD_RELEASE` adds its
 * question here.
 */
export function openingStamp({
  config,
  hexTerrain,
  tunnels,
  sequencedTurns,
}: Pick<IGameCreatedPayload, 'config' | 'hexTerrain' | 'tunnels'> & {
  readonly sequencedTurns: boolean;
}): Pick<IGameCreatedPayload, 'replayFidelityVersion' | 'turnSequence'> {
  if (
    hasFieldWorks(hexTerrain) ||
    tunnels ||
    boardOfBattle(config).halfWidth !== undefined
  )
    return {
      replayFidelityVersion: BATTLEFIELD_RELEASE.writer,
      turnSequence: sequencedTurns ? 'alternating' : 'six-phase',
    };
  return sequencedTurns
    ? {
        replayFidelityVersion: LIVE_TURN_RELEASE.writer,
        turnSequence: 'alternating',
      }
    : { replayFidelityVersion: RECORDED_BATTLE_RELEASE.writer };
}

/** Both public replay partitions share an ID index. Keep new development
 * IDs out of it even if a caller substitutes a published opening. */
export const DEVELOPMENT_MATCH_PREFIX = 'dev-campaign-v3-';

/** A filtered display may omit sealed events. A playable log has no gaps. */
export function invalidBattleEventIndex(
  matchId: string,
  events: readonly IGameEvent[],
  filtered: boolean,
): number {
  return events.findIndex((_, index) =>
    invalidBattleEventAt(matchId, events, index, filtered),
  );
}

/** Validate an event in its original log, including its absolute sequence. */
export function invalidBattleEventAt(
  expectedGameId: string,
  events: readonly IGameEvent[],
  index: number,
  filtered: boolean,
): boolean {
  const event = itemAt(events, index);
  return (
    !expectedGameId ||
    event.gameId !== expectedGameId ||
    (index > 0 && event.type === GameEventType.GameCreated) ||
    (filtered && index > 0
      ? !Number.isSafeInteger(event.sequence) ||
        event.sequence <= itemAt(events, index - 1).sequence
      : event.sequence !== index)
  );
}

/** Admission to the published replay writers and ordinary encounter links.
 * Check every opening before any manifest read, repair or write. */
export function isPublishedBattleHistory(
  matchId: string,
  events: readonly IGameEvent[],
): boolean {
  return isPublicHistoryFor(matchId, events);
}

/** Only the server's ordinary encounter admission supplies a binding.
 * A public writer with no binding can accept only the standalone choice. */
export function isPublicHistoryFor(
  matchId: string,
  events: readonly IGameEvent[],
  binding?: {
    readonly campaignId: string;
    readonly houseRules: RecordedHouseRules;
  },
): boolean {
  if (
    matchId.startsWith(DEVELOPMENT_MATCH_PREFIX) ||
    isCoopMissionMatchId(matchId) ||
    isUnsavedBattle(matchId)
  )
    return false;
  if (binding && events[0]?.type !== GameEventType.GameCreated) return false;
  try {
    return events.every((event) => {
      if (
        event.gameId.startsWith(DEVELOPMENT_MATCH_PREFIX) ||
        isUnsavedBattle(event.gameId) ||
        opensOnRectangle(event)
      )
        return false;
      if (event.type !== GameEventType.GameCreated) return true;
      const opening = readBattleOpening(event.payload as IGameCreatedPayload);
      if (!opening.config?.houseRules) return !binding;
      // Units may start damaged only for the player's side, and only two ways:
      // a campaign's own launch (the campaign keeps no opponent records), or a
      // standalone battle with exactly the Battered Force damage of its seed.
      return (
        event === events[0] &&
        invalidBattleEventIndex(matchId, events, false) === -1 &&
        (opening.config.campaignId ?? null) === (binding?.campaignId ?? null) &&
        sameRecordedValue(
          opening.config.houseRules,
          binding?.houseRules ?? STANDALONE_HOUSE_RULES,
        ) &&
        (opening.units.every(
          (unit) =>
            !Object.hasOwn(unit, 'campaignCondition') ||
            (binding && unit.side === GameSide.Player),
        ) ||
          (!binding &&
            isBatteredForceOpening(opening.units, opening.config.seed)))
      );
    });
  } catch {
    return false;
  }
}

/** Reject invalid recorded settings before a client acknowledges or shows them. */
export function readClientBattleOpening(value: unknown): IGameCreatedPayload {
  try {
    return readBattleOpening(value as IGameCreatedPayload);
  } catch (error) {
    if (error instanceof ReplayFidelityVersionError) throw error;
    throw new ReplayFidelityVersionError('invalid-battle-opening');
  }
}

export function assertReadableBattleHistory(
  events: readonly IGameEvent[],
): void {
  for (const event of events) {
    if (event.type !== GameEventType.GameCreated) continue;
    const opening = readClientBattleOpening(event.payload);
    if (
      opening.config?.houseRules &&
      (event !== events[0] ||
        invalidBattleEventIndex(event.gameId, events, true) !== -1)
    )
      throw new ReplayFidelityVersionError('invalid-battle-opening');
  }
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
    if (
      session.config.houseRules ||
      session.currentState.rangedRules ||
      session.currentState.sequencedTurns
    )
      throw new Error('Missing battle opening');
    return;
  }
  const opening = readBattleOpening(first.payload as IGameCreatedPayload);
  if (
    battleRuleEnabled(opening, 'sequencedTurns') !==
    Boolean(session.currentState.sequencedTurns)
  )
    throw new Error('Battle turn settings differ from the recorded opening');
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
