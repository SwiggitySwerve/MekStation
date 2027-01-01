import type { IForce } from '@/types/force';

import type { BattleMode } from './preBattleLaunchCommit';

export const MODE_NAMES: Readonly<Record<BattleMode, string>> = {
  interactive: 'Play Manually',
  spectator: 'Simulate Battle',
  auto: 'Auto-Resolve Battle',
};

/** Said beside every control that is off for this reason. */
export const BATTLE_STARTING =
  'A battle is starting. Another cannot start meanwhile.';
export const RETRY_FIRST = 'Retry the battle below first.';
/** The same for the skirmish, which stands under that battle. */
export const RETRY_ABOVE_FIRST = 'Retry the battle above first.';
/** Beside the rules, which a battle that started has already taken. */
export const RULES_FIXED =
  'The rules are fixed once a battle may have started.';
export const SETTLE_CAMPAIGN_FIRST = 'Settle the campaign’s changes first.';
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
    return 'The forces could not be loaded, so the battle cannot start.';
  const missing = !playerForce
    ? !opponentForce
      ? 'forces of this encounter are'
      : 'player force of this encounter is'
    : 'opponent force of this encounter is';
  return `The ${missing} not in your list of forces, so the battle cannot start.`;
}
