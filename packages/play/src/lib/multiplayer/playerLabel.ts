/**
 * What to call a player on screen: the display name, else "Player". A seat
 * whose owner gave no name holds the player id as its name, which is not one.
 */
export function playerLabel(
  player:
    | { readonly playerId?: string; readonly displayName?: string }
    | null
    | undefined,
): string {
  const name = player?.displayName?.trim();
  return !name || name === player?.playerId || name.startsWith('pid_')
    ? 'Player'
    : name;
}
