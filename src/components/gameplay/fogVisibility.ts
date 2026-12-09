import { useMemo, useRef } from 'react';

import type { IGameEvent, IUnitToken } from '@/types/gameplay';

/**
 * Whether the viewing side can currently see a token's unit — the one rule
 * every per-unit map effect, animation and accessible label gates on.
 *
 * Fails closed: only a token with no fog status (fog off, an owned unit, or
 * an enemy in sight) or an explicit `'visible'` counts. `'lastKnown'`,
 * `'hidden'` and a unit with no token are not visible, so an effect about
 * such a unit draws nothing and its label carries no live hex or facing.
 */
export function isTokenVisibleToViewer(token: IUnitToken | undefined): boolean {
  if (!token) return false;
  return token.fogStatus === undefined || token.fogStatus === 'visible';
}

/** Ids of the units whose tokens pass `isTokenVisibleToViewer`. */
export function visibleUnitIds(
  tokens: readonly IUnitToken[],
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const token of tokens) {
    if (isTokenVisibleToViewer(token)) ids.add(token.unitId);
  }
  return ids;
}

/**
 * Keep only the events the viewer witnessed when they first arrived. Each
 * event is judged once, on the first render that sees it, and the verdict
 * sticks: a contact that comes back into view never replays the hits, crits
 * and attacks it took in fog (the effect components animate any event id
 * they have not seen yet), and what was witnessed stays counted after the
 * unit drops back into fog.
 *
 * `isWitnessed` must be stable between renders (wrap it in `useCallback`).
 */
export function useWitnessedEvents(
  events: readonly IGameEvent[] | undefined,
  isWitnessed: (event: IGameEvent) => boolean,
): readonly IGameEvent[] | undefined {
  const verdictsRef = useRef<Map<string, boolean>>(new Map());
  return useMemo(() => {
    if (!events) return events;
    const verdicts = verdictsRef.current;
    let dropped = false;
    const witnessed = events.filter((event) => {
      let verdict = verdicts.get(event.id);
      if (verdict === undefined) {
        verdict = isWitnessed(event);
        verdicts.set(event.id, verdict);
      }
      if (!verdict) dropped = true;
      return verdict;
    });
    return dropped ? witnessed : events;
  }, [events, isWitnessed]);
}
