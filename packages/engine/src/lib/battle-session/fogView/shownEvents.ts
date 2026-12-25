/**
 * What an audience of a fogged battle is told by each recorded event. The
 * table is an allow-list: an event kind or payload field nobody has decided
 * does not compile, and at run time is left out.
 */
import type { GameEventType, IGameEvent } from '@/types/gameplay';

import type { IFogEventAudience } from './stateView';

import { ATTACK_RULES } from './shownEvents.attack';
import { BATTLE_RULES } from './shownEvents.battle';
import { HEX_ATTACK_RULES } from './shownEvents.hexAttack';
import { MOVEMENT_RULES } from './shownEvents.movement';
import { cutRecord, type IRule } from './shownEvents.rule';
import { UNIT_RULES } from './shownEvents.unit';

/** `null`: the audience is never told of this kind. */
export const EVENT_RULES = {
  ...BATTLE_RULES,
  ...MOVEMENT_RULES,
  ...ATTACK_RULES,
  ...HEX_ATTACK_RULES,
  ...UNIT_RULES,
} satisfies Record<GameEventType, IRule | null>;

/** `visibility` is dropped; the actor and its side are decided below. */
const ENVELOPE = {
  id: true,
  gameId: true,
  sequence: true,
  timestamp: true,
  type: true,
  turn: true,
  phase: true,
  replaySource: true,
  replayIntegrity: true,
  visibility: false,
  actorId: false,
  side: false,
  payload: false,
} satisfies Record<keyof IGameEvent, boolean>;

/** A copy of the event as `audience` may read it; the event is not changed. */
export function shownEvent(
  event: IGameEvent,
  audience: IFogEventAudience,
): IGameEvent | null {
  if (!Object.hasOwn(EVENT_RULES, event.type)) return null;
  const rule: IRule | null = EVENT_RULES[event.type];
  const payload = rule && cutRecord(rule, event.payload, audience);
  if (!payload) return null;
  const kept: Readonly<Record<string, boolean>> = ENVELOPE;
  const envelope = Object.fromEntries(
    Object.entries(event).filter(([key]) => kept[key] === true),
  );
  const { actorId, side } = event;
  return {
    ...envelope,
    // The side is derived from the actor, so the two go together.
    ...(actorId !== undefined && audience.sees(actorId)
      ? { actorId, ...(side !== undefined ? { side } : {}) }
      : {}),
    payload,
  } as unknown as IGameEvent;
}
