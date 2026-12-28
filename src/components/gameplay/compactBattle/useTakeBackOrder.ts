import { useState } from 'react';

import type { IIntentItem } from '@/types/gameplay';

import { useGameplaySelector } from '@/stores/useGameplayStore';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';

/** One order in the sequence it was given: a hex, a turn in place, a posture. */
type DraftStep = 'hex' | 'turn' | Extract<IIntentItem, { kind: 'posture' }>;

/**
 * The drafted orders, oldest first. The draft keeps the whole route as one
 * item, so a hex added after a posture is newer than its place in the draft.
 */
export function draftSteps(
  before: readonly DraftStep[],
  items: readonly IIntentItem[],
): readonly DraftStep[] {
  const route = items.find((item) => item.kind === 'locomotion');
  const hexes = route?.legs.length ?? 0;
  const turned = !!route && hexes === 0;
  let kept = 0;
  const steps = before.filter((step) =>
    step === 'hex'
      ? kept++ < hexes
      : step === 'turn'
        ? turned
        : items.includes(step),
  );
  for (const item of items) {
    if (item.kind === 'posture') {
      if (!steps.includes(item)) steps.push(item);
    } else if (turned) {
      if (!steps.includes('turn')) steps.push('turn');
    } else for (; kept < hexes; kept++) steps.push('hex');
  }
  return steps.length === before.length &&
    steps.every((step, index) => step === before[index])
    ? before
    : steps;
}

/**
 * Takes back the last order of the drafted move: a hex of the route, a turn
 * in place or a posture. Nothing while none is drafted.
 */
export function useTakeBackOrder({
  intentComposer,
}: Pick<IGameplayLayoutViewProps, 'intentComposer'>): (() => void) | undefined {
  const items = useGameplaySelector((state) => state.movementIntent.items);
  const removeIntentItem = useGameplaySelector(
    (state) => state.removeIntentItem,
  );
  const [before, setBefore] = useState<readonly DraftStep[]>([]);
  const steps = draftSteps(before, items);
  if (steps !== before) setBefore(steps);
  const last = steps.at(-1);
  if (!last || !intentComposer) return undefined;
  if (last === 'hex') return intentComposer.onPopLastWaypoint;
  return () =>
    removeIntentItem(
      last === 'turn'
        ? items.findIndex((item) => item.kind === 'locomotion')
        : items.indexOf(last),
    );
}
