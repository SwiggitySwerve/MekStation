import type {
  IFormattedEvent,
  IGameCreatedPayload,
  IGameEvent,
  IMovementDeclaredPayload,
  IMovementInterruptedPayload,
} from '@/types/gameplay';

import { formatAuditEventType } from '@/components/audit/auditEventFormatters';
import { isCompleteSentence } from '@/components/gameplay/EventLogDisplay.conditionText';
import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { actingOrderAfter } from '@/components/gameplay/turnSequence/initiativeLine';
import { GameEventType } from '@/types/gameplay';
import { isHexCoordinate } from '@/types/gameplay/HexGridInterfaces';
import { boardOfBattle } from '@/utils/gameplay/boardShape';

import { recordedSides } from './recordedSides';
import { replayShotSentence } from './replayShotSentence';

export const UNIDENTIFIED = 'Unidentified unit';

export interface IReplayEventLine {
  /** Who acted, unless the sentence already names them. */
  readonly actor?: string;
  readonly unitId?: string;
  readonly text: string;
  /** Where a move started and ended. */
  readonly detail?: string;
  readonly icon: IFormattedEvent['icon'];
}

function recordedOpening(events: readonly IGameEvent[]) {
  return events.find((e) => e.type === GameEventType.GameCreated)?.payload as
    | Partial<IGameCreatedPayload>
    | undefined;
}

/** Names the recording itself gives in its opening. A roster entry that only
 * repeats its id is an unnamed unit. */
export function replayUnitNames(
  events: readonly IGameEvent[],
): Readonly<Record<string, string>> {
  const units = recordedOpening(events)?.units;
  const names: Record<string, string> = {};
  if (!Array.isArray(units)) return names;
  for (const unit of units) {
    if (
      typeof unit?.id === 'string' &&
      typeof unit.name === 'string' &&
      unit.name.trim() &&
      unit.name !== unit.id
    )
      names[unit.id] = unit.name;
  }
  return names;
}

/** A name for every unit this event mentions, so no raw id is ever shown. */
function mentionedUnits(
  payload: unknown,
  names: Readonly<Record<string, string>>,
): Record<string, string> {
  const mentioned: Record<string, string> = {};
  for (const [key, value] of Object.entries(payload ?? {})) {
    if (key.endsWith('Id') && typeof value === 'string')
      mentioned[value] = Object.hasOwn(names, value)
        ? names[value]
        : UNIDENTIFIED;
  }
  return mentioned;
}

/** The battle log's sentence, or none when an imported record is incomplete. */
function logSentence(
  events: readonly IGameEvent[],
  index: number,
  units: Record<string, string>,
): IFormattedEvent | undefined {
  try {
    const config = recordedOpening(events)?.config;
    const formatted = formatEvent(events[index], {}, units, {
      openBattle: !!config && config.fogOfWar !== true,
      sides: recordedSides(events),
      order: actingOrderAfter(events, index),
      board: config && boardOfBattle(config),
    });
    return isCompleteSentence(formatted.text) ? formatted : undefined;
  } catch {
    return undefined;
  }
}

function movementPath(event: IGameEvent): string | undefined {
  if (event.type === GameEventType.MovementInterrupted) {
    const { at } = event.payload as Partial<IMovementInterruptedPayload>;
    return isHexCoordinate(at) ? `Stopped at ${at.q},${at.r}` : undefined;
  }
  if (event.type !== GameEventType.MovementDeclared) return undefined;
  const move = event.payload as Partial<IMovementDeclaredPayload> | null;
  if (!isHexCoordinate(move?.from) || !isHexCoordinate(move?.to))
    return undefined;
  return `From ${move.from.q},${move.from.r} to ${move.to.q},${move.to.r}`;
}

/**
 * One recorded event as the battle log words it, using only the names and
 * weapons the recording has revealed at or before this event.
 */
export function replayEventLine(
  events: readonly IGameEvent[],
  index: number,
  names: Readonly<Record<string, string>>,
  weapons?: Readonly<Record<string, string>>,
): IReplayEventLine {
  const event = events[index];
  if (event.type === GameEventType.GameCreated)
    return { icon: 'status', text: 'Forces deployed' };
  const units = mentionedUnits(event.payload, names);

  if (event.type === GameEventType.AttackResolved) {
    const shot = replayShotSentence(events, index, names, weapons);
    if (shot)
      return {
        actor: shot.attackerId ? units[shot.attackerId] : undefined,
        unitId: shot.attackerId,
        text: shot.text,
        icon: shot.hit ? 'attack' : 'miss',
      };
  } else {
    const formatted = logSentence(events, index, units);
    if (formatted) {
      const actor = formatted.unitId ? units[formatted.unitId] : undefined;
      return {
        actor: actor && formatted.text.includes(actor) ? undefined : actor,
        unitId: formatted.unitId,
        text: formatted.text,
        detail: movementPath(event),
        icon: formatted.icon,
      };
    }
  }
  return {
    text: formatAuditEventType(event.type),
    icon: 'status',
  };
}
