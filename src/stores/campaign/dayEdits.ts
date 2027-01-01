/** What was changed on a campaign after a day was put on it. */
import { toCanonicalJson } from '@/utils/events/hashUtils';

/** Every write renews the time; the battles have their own rules. */
const NOT_EDITS = new Set([
  'updatedAt',
  'pendingBattleOutcomes',
  'processedBattleIds',
  'reviewedBattleIds',
]);

/**
 * The parts in which `live` differs from `day`, which was `before` until the
 * day ran; each a serialized campaign. An edit of a part the day changed as
 * well can hold some of the day, so then none of the edits can stay: `areLost`.
 */
export function editsSinceDay(
  before: object,
  day: object,
  live: object,
): { readonly edited: readonly string[]; readonly areLost: boolean } {
  const [was, ran, now] = [before, day, live].map(
    (campaign) =>
      new Map(
        Object.entries(campaign).map(([part, value]) => [
          part,
          toCanonicalJson(value ?? null),
        ]),
      ),
  );
  const none = toCanonicalJson(null);
  const isSame = (
    part: string,
    one: ReadonlyMap<string, string>,
    other: ReadonlyMap<string, string>,
  ) => (one.get(part) ?? none) === (other.get(part) ?? none);
  const edited = Object.keys({ ...day, ...live }).filter(
    (part) => !NOT_EDITS.has(part) && !isSame(part, now, ran),
  );
  return { edited, areLost: edited.some((part) => !isSame(part, ran, was)) };
}
