import type { IAttackResolvedPayload, IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

/**
 * One shot stays one `AttackResolved`. The groups of a cluster weapon resolve
 * one after another, each with its own location, damage and criticals
 * (WeaponHandler.java:1126-1236, MegaMek 48fcb2f64), and each writes its own
 * event. This joins those events into the first: `damage` is the total,
 * `location` the first location struck and `hitGroups` every group in order.
 * The other events keep their order behind it.
 */
export function mergeHitGroupEvents(
  events: readonly IGameEvent[],
): readonly IGameEvent[] {
  const resolved = events.filter(
    (event) => event.type === GameEventType.AttackResolved,
  );
  if (resolved.length < 2) return events;
  const groups = resolved.map(
    (event) => event.payload as IAttackResolvedPayload,
  );
  const landed = groups.filter((group) => group.hit);
  const targetHeat = groups.reduce(
    (sum, group) => sum + (group.targetHeat ?? 0),
    0,
  );
  const firstGroup = itemAt(groups, 0);
  const firstSequence = itemAt(events, 0).sequence;
  const payload: IAttackResolvedPayload = {
    ...(landed[0] ?? firstGroup),
    heat: firstGroup.heat,
    ...(landed.length > 0
      ? { damage: landed.reduce((sum, group) => sum + (group.damage ?? 0), 0) }
      : {}),
    ...(targetHeat > 0 ? { targetHeat } : {}),
    // A group without a location was stopped by cover.
    hitGroups: groups.map((group) => ({
      damage: group.damage ?? 0,
      ...(group.hit && group.location !== undefined
        ? { location: group.location }
        : {}),
    })),
  };
  return [
    { ...itemAt(resolved, 0), payload },
    ...events.filter((event) => event.type !== GameEventType.AttackResolved),
  ].map((event, index) => ({ ...event, sequence: firstSequence + index }));
}
