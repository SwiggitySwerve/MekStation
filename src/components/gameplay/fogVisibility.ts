import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';

import type {
  IGameEvent,
  IMovementDeclaredPayload,
  IUnitToken,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { visibleUnitIds } from '@/utils/gameplay/viewerTokenVisibility';

export {
  fogContactFromToken,
  isTokenVisibleToViewer,
  viewerKnownCombatState,
  viewerKnownTokenHexes,
  viewerKnownTokenPosition,
  viewerKnownUnits,
  visibleUnitIds,
  withholdUnmarkedFogTokens,
  type IFoggedContact,
} from '@/utils/gameplay/viewerTokenVisibility';

const NO_VERDICTS: ReadonlyMap<string, boolean> = new Map();

/**
 * Keep only the events the viewer witnessed when they first arrived. Each
 * event is judged once, on the first committed render that sees it, and the
 * verdict sticks: a contact that comes back into view never replays the
 * hits, crits and attacks it took in fog (the effect components animate any
 * event id they have not seen yet), and what was witnessed stays counted
 * after the unit drops back into fog.
 *
 * Render stays pure: new verdicts are kept with the memoised result and only
 * stored after commit, so a render React discards leaves no verdict behind.
 *
 * `isWitnessed` must be stable between renders (wrap it in `useCallback`).
 */
export function useWitnessedEvents(
  events: readonly IGameEvent[] | undefined,
  isWitnessed: (event: IGameEvent) => boolean,
): readonly IGameEvent[] | undefined {
  const verdictsRef = useRef<Map<string, boolean>>(new Map());
  const judgement = useMemo(() => {
    if (!events) return { witnessed: events, newVerdicts: NO_VERDICTS };
    const stored = verdictsRef.current;
    const newVerdicts = new Map<string, boolean>();
    let dropped = false;
    const witnessed = events.filter((event) => {
      let verdict = stored.get(event.id);
      if (verdict === undefined) {
        verdict = isWitnessed(event);
        newVerdicts.set(event.id, verdict);
      }
      if (!verdict) dropped = true;
      return verdict;
    });
    return { witnessed: dropped ? witnessed : events, newVerdicts };
  }, [events, isWitnessed]);
  // Layout effect: stored before any later render can re-judge the event.
  useLayoutEffect(() => {
    const stored = verdictsRef.current;
    judgement.newVerdicts.forEach((verdict, id) => {
      if (!stored.has(id)) stored.set(id, verdict);
    });
  }, [judgement]);
  return judgement.witnessed;
}

/**
 * Fog on: whether the viewer saw each move's unit before the move. A fogged
 * event only proves the unit is visible after it, so an enemy that walks
 * out of fog would otherwise disclose its hidden origin and route. The
 * evidence is the one `useLiveMovementAnimations` tweens by: the unit's
 * token was visible on the last committed render before the event arrived.
 * Moves already in the log at mount have no such evidence and are unseen.
 * The verdict sticks (`useWitnessedEvents`). Fog off: `undefined`.
 */
export function useMoveOriginWitness(
  events: readonly IGameEvent[],
  tokens: readonly IUnitToken[],
  fogOfWar: boolean,
): ((event: IGameEvent) => boolean) | undefined {
  const priorVisibleRef = useRef<ReadonlySet<string> | null>(null);
  const sawOrigin = useCallback((event: IGameEvent) => {
    if (
      event.type !== GameEventType.MovementDeclared &&
      event.type !== GameEventType.MovementInterrupted
    )
      return true;
    const { unitId } = event.payload as IMovementDeclaredPayload;
    return priorVisibleRef.current?.has(unitId) === true;
  }, []);
  const witnessed = useWitnessedEvents(
    fogOfWar ? events : undefined,
    sawOrigin,
  );
  useLayoutEffect(() => {
    priorVisibleRef.current = visibleUnitIds(tokens);
  }, [tokens]);
  return useMemo(() => {
    if (!witnessed) return undefined;
    const kept = new Set(witnessed);
    return (event: IGameEvent) => kept.has(event);
  }, [witnessed]);
}
