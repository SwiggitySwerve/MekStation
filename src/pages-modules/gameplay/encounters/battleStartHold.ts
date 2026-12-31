import type { IForce } from '@/types/force';

/** Said beside every control that is off for this reason. */
export const BATTLE_STARTING =
  'A battle is starting. Another cannot start meanwhile.';
export const RETRY_FIRST = 'Retry the battle below first.';
/** A battle would start with the old setting. */
export const CHANGE_BEING_SAVED =
  'A battle can start once your change is saved.';

/**
 * Why the encounter's own battle cannot start while a force it names is not
 * among the loaded ones; null when both are. `loadFailed`: the force list
 * could not be read, so the force itself may be fine.
 */
export function forcesUnavailable(
  playerForce: IForce | undefined,
  opponentForce: IForce | undefined,
  loadFailed: boolean,
): string | null {
  if (playerForce && opponentForce) return null;
  if (loadFailed)
    return 'The forces could not be loaded, so the battle cannot start. Reload the page to try again.';
  const missing = !playerForce
    ? !opponentForce
      ? 'forces of this encounter are'
      : 'player force of this encounter is'
    : 'opponent force of this encounter is';
  return `The ${missing} not in your list of forces, so the battle cannot start. Choose again on the encounter page.`;
}
