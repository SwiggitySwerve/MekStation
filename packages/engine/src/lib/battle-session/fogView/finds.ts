/**
 * What a side found out for itself, as rows of its log. The battle's record has
 * no such event: a running battle's view brings them, and once the record has
 * taken the place of the view they are told again from it
 * (`KnowledgeTrail.withFinds`).
 */
import type { IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { FOG_DETAILS, type FogDetail } from '@/types/gameplay/FogView';
import { createUnitRevealedEvent } from '@/utils/gameplay/gameEvents/unitRevealed';

import type { SideKnowledge } from './knowledge';

export interface IFind {
  readonly unitId: string;
  readonly detail: FogDetail;
}

/** The units in sight that are known better than before. */
export function findsBetween(
  before: SideKnowledge,
  now: SideKnowledge,
): readonly IFind[] {
  if (before === now) return [];
  const rank = (detail?: FogDetail) =>
    detail ? FOG_DETAILS.indexOf(detail) : -1;
  return Object.entries(now).flatMap(([unitId, { seen, detail }]) =>
    seen && rank(detail) > rank(before[unitId]?.detail)
      ? [{ unitId, detail }]
      : [],
  );
}

/**
 * One log event for each find that `event` brought. What the game master shows
 * is no find, also of a unit in sight.
 */
export function findEvents(
  { type, id, gameId, sequence, turn, phase, timestamp }: IGameEvent,
  before: SideKnowledge,
  now: SideKnowledge,
): readonly IGameEvent[] {
  if (type === GameEventType.UnitRevealed) return [];
  return findsBetween(before, now).map((find) => ({
    ...createUnitRevealedEvent(gameId, sequence, turn, phase, {
      ...find,
      bySight: true,
    }),
    id: `${id}:found:${find.unitId}`,
    timestamp,
  }));
}
