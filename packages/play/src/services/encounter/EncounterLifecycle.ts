import type { IEncounter } from '@/types/encounter';

import { EncounterStatus } from '@/types/encounter';
import {
  GameEventType,
  isGameEvent,
  type IGameEvent,
  type IGameConfig,
} from '@/types/gameplay/GameSessionInterfaces';
import { itemAt } from '@/utils/indexed';

/** A definitive refusal permits a fresh review. A missing reply does not. */
export class EncounterSessionRefused extends Error {
  constructor(
    message: string,
    /** The server has no such encounter, so no launch of it can work. */
    readonly encounterGone = false,
  ) {
    super(message);
  }
}

/** Only an explicit pre-battle launch opts into replacing an active session. */
export interface IEncounterSessionLinkOptions {
  readonly restart?: boolean;
}

const ENCOUNTER_STATUS_TRANSITIONS: Readonly<
  Record<EncounterStatus, readonly EncounterStatus[]>
> = Object.freeze({
  [EncounterStatus.Draft]: Object.freeze([
    EncounterStatus.Ready,
    EncounterStatus.Launched,
  ]),
  [EncounterStatus.Ready]: Object.freeze([
    EncounterStatus.Draft,
    EncounterStatus.Launched,
  ]),
  [EncounterStatus.Launched]: Object.freeze([
    EncounterStatus.Completed,
    EncounterStatus.Draft,
  ]),
  [EncounterStatus.Completed]: Object.freeze([]),
});

function canTransitionEncounterStatus(
  from: EncounterStatus,
  to: EncounterStatus,
): boolean {
  return ENCOUNTER_STATUS_TRANSITIONS[from].includes(to);
}

/** Domain policy only; same-session acknowledgements are handled by the writer. */
export function encounterTransitionError(
  current: IEncounter,
  next: EncounterStatus,
  sessionId: string | undefined = current.gameSessionId,
  forceDeletion = false,
  restart = false,
): string | null {
  if (!Object.hasOwn(ENCOUNTER_STATUS_TRANSITIONS, current.status))
    return 'Unknown encounter status';
  if (current.status === next) {
    switch (current.status) {
      case EncounterStatus.Draft:
      case EncounterStatus.Ready:
        if (current.gameSessionId || sessionId) {
          return 'Encounter has stale session linkage';
        }
        return null;
      case EncounterStatus.Launched:
        if (!current.gameSessionId?.trim()) {
          return 'Launched encounter is missing linked game session';
        }
        if (sessionId === current.gameSessionId) return null;
        return restart && !!sessionId?.trim()
          ? null
          : 'Cannot reassign encounter session';
      case EncounterStatus.Completed:
        if (!current.gameSessionId?.trim()) {
          return 'Completed encounter is missing linked game session';
        }
        return sessionId === current.gameSessionId
          ? null
          : 'Cannot reassign encounter session';
      default: {
        const unreachable: never = current.status;
        return `Unknown encounter status: ${String(unreachable)}`;
      }
    }
  }
  if (!canTransitionEncounterStatus(current.status, next)) {
    return `Cannot transition encounter from ${current.status} to ${next}`;
  }
  switch (next) {
    case EncounterStatus.Launched:
      return !sessionId?.trim() || current.gameSessionId
        ? 'Launch requires a new session and an encounter without stale linkage'
        : null;
    case EncounterStatus.Completed:
      return sessionId?.trim() && sessionId === current.gameSessionId
        ? null
        : 'Completion requires the linked game session';
    case EncounterStatus.Draft:
      if (current.status === EncounterStatus.Launched) {
        return forceDeletion && !current.playerForce && !current.opponentForce
          ? null
          : 'Only force deletion clearing both slots may demote a launched encounter';
      }
      return current.gameSessionId || sessionId
        ? 'Encounter has stale session linkage'
        : null;
    case EncounterStatus.Ready:
      return current.gameSessionId || sessionId
        ? 'Encounter has stale session linkage'
        : null;
    default: {
      const unreachable: never = next;
      return `Unknown encounter status: ${String(unreachable)}`;
    }
  }
}

/** Validate supplied history before any link, replay write or completion. */
export function encounterSessionEvidenceError(
  encounterId: string,
  gameId: string,
  events: unknown,
  terminal: boolean,
): string | null {
  if (!gameId.trim() || !Array.isArray(events) || events.length === 0) {
    return 'Game session history is required';
  }
  if (
    !events.every(
      (event: unknown): event is IGameEvent =>
        isGameEvent(event) && event.payload !== null,
    )
  ) {
    return 'Invalid game session event';
  }
  const history: readonly IGameEvent[] = events;
  if (
    history.some(
      (event, index) =>
        event.gameId !== gameId ||
        (index > 0 && event.sequence <= itemAt(history, index - 1).sequence),
    )
  ) {
    return 'Game session events do not match the game or sequence';
  }
  const created = itemAt(history, 0);
  if (created.type !== GameEventType.GameCreated || created.sequence !== 0)
    return 'GameCreated must start the history';
  const payload: unknown = created.payload;
  if (!payload || typeof payload !== 'object' || !('config' in payload))
    return 'GameCreated config is required';
  const config = payload.config;
  if (
    !config ||
    typeof config !== 'object' ||
    !('encounterId' in config) ||
    config.encounterId !== encounterId
  )
    return 'Game session does not match the encounter';
  if (terminal && history.at(-1)?.type !== GameEventType.GameEnded)
    return 'GameEnded must finish the history';
  return null;
}

/** Existing configuration/cascade classification, independent of persistence. */
export function recalculateEncounterLifecycleStatus(
  encounter: IEncounter,
): EncounterStatus {
  switch (encounter.status) {
    case EncounterStatus.Completed:
      return EncounterStatus.Completed;
    case EncounterStatus.Launched:
      return !encounter.playerForce && !encounter.opponentForce
        ? EncounterStatus.Draft
        : EncounterStatus.Launched;
    case EncounterStatus.Draft:
    case EncounterStatus.Ready:
      return encounter.playerForce &&
        (encounter.opponentForce || encounter.opForConfig) &&
        encounter.victoryConditions &&
        encounter.victoryConditions.length > 0
        ? EncounterStatus.Ready
        : EncounterStatus.Draft;
    default: {
      const unreachable: never = encounter.status;
      return unreachable;
    }
  }
}

function hasLaunchId(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function normalizeLaunchId(
  value: string | null | undefined,
): string | null {
  return hasLaunchId(value) ? value : null;
}

export function validateContractLaunchLinkage(
  options: Pick<IGameConfig, 'campaignId' | 'contractId' | 'scenarioId'>,
): string | null {
  if (options.contractId === undefined || options.contractId === null) {
    return null;
  }

  const missing: string[] = [];
  if (!hasLaunchId(options.campaignId)) missing.push('campaignId');
  if (!hasLaunchId(options.contractId)) missing.push('contractId');
  if (!hasLaunchId(options.scenarioId)) missing.push('scenarioId');

  if (missing.length === 0) {
    return null;
  }

  return `Cannot launch contract encounter without ${missing.join(', ')}`;
}
