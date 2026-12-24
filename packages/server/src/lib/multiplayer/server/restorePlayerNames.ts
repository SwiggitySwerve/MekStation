import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import { getIdentityRepository } from '@/services/vault/IdentityRepository';
import { fromBase64 } from '@/services/vault/IdentityService';
import { logger } from '@/utils/logger';

/**
 * Gives the player store the names of this computer's identities again after a
 * restart. A sign-in takes the name from the same table, so nothing else has to
 * be stored. Without them a match still runs, only under player ids.
 */
export async function restorePlayerNames(): Promise<void> {
  try {
    const players = getDefaultPlayerStore();
    for (const {
      publicKey,
      displayName,
    } of await getIdentityRepository().getAll())
      await players.getOrCreatePlayer({
        playerId: derivePlayerId(fromBase64(publicKey)),
        publicKey,
        displayName,
      });
  } catch (error) {
    logger.warn('[mp-boot] player names could not be read', error);
  }
}
