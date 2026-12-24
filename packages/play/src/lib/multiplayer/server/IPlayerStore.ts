/**
 * IPlayerStore — pluggable persistence contract for player profiles.
 *
 * Wave 2 ships only `InMemoryPlayerStore`; future changes can swap in
 * SQLite / Postgres without touching call sites. Every method is async
 * so a network-backed implementation never has to break the contract.
 *
 * Lifecycle:
 *   - `getOrCreatePlayer` is called on first authentication for a
 *     `playerId`. Subsequent connections call it again to refresh
 *     `lastSeenAt` (the implementation decides whether to upsert).
 *   - `updateProfile` patches mutable fields (`displayName`,
 *     `avatarUrl`, `lastSeenAt`). `playerId`, `publicKey`, and
 *     `createdAt` are immutable post-create.
 *
 * A player's match history is not kept here. A match with a signed record
 * in the durable match store names its players in the record header, written
 * when the match leaves its lobby and not rewritten (`describeMatchRecord`).
 */

import type { IPlayerProfile } from '@/types/multiplayer/Player';

/**
 * Bootstrap shape used to create a fresh profile. The store fills in
 * `createdAt` and `lastSeenAt`.
 */
export interface ICreatePlayerInput {
  readonly playerId: string;
  readonly publicKey: string;
  readonly displayName: string;
  readonly avatarUrl?: string;
}

/**
 * Patch shape for `updateProfile`. Only mutable fields are exposed.
 */
export type IPlayerProfilePatch = Partial<
  Pick<IPlayerProfile, 'displayName' | 'avatarUrl' | 'lastSeenAt'>
>;

export class PlayerNotFoundError extends Error {
  constructor(public readonly playerId: string) {
    super(`Player not found: ${playerId}`);
    this.name = 'PlayerNotFoundError';
  }
}

export interface IPlayerStore {
  /**
   * Load the profile for `input.playerId`, or create one if none
   * exists. The returned profile always has `lastSeenAt` updated to the
   * current timestamp so callers can use it as a single source of
   * "player just connected".
   */
  getOrCreatePlayer(input: ICreatePlayerInput): Promise<IPlayerProfile>;

  /**
   * Apply a partial patch to an existing profile. Throws
   * `PlayerNotFoundError` for unknown ids.
   */
  updateProfile(playerId: string, patch: IPlayerProfilePatch): Promise<void>;

  /**
   * Read-only profile lookup. Returns null for unknown ids (we don't
   * throw because the typical caller is "log this if we know them").
   */
  getProfile(playerId: string): Promise<IPlayerProfile | null>;
}
