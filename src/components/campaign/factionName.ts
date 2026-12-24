/** A faction id as a name: `free-worlds-league` reads "Free Worlds League". */
export function factionName(factionId: string): string {
  return factionId
    .split(/[\s_-]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}
