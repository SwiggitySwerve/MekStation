import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { getLocalSeatCredentialService } from '@/services/vault/LocalSeatCredentialService';

/**
 * The names of the players this server knows: of a seat on this computer, or
 * the one a player signed in with. A player without one is left out.
 */
export async function namesOfPlayers(
  playerIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const seats = new Map(
    getLocalSeatCredentialService()
      .listSeats()
      .map((seat) => [seat.playerId, seat.label]),
  );
  const players = getDefaultPlayerStore();
  const names = new Map<string, string>();
  for (const playerId of playerIds) {
    const name =
      seats.get(playerId) ?? (await players.getProfile(playerId))?.displayName;
    // A profile made without a sign-in carries the player's id as its name.
    if (name && name !== playerId) names.set(playerId, name);
  }
  return names;
}
