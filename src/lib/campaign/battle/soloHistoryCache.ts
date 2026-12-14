/**
 * Bounded per-database LRU of verified (matchId, digest) pairs.
 * Stores at most one accepted digest per match, and never caches session
 * objects, credentials, access checks, or encounter linkage.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */

export const SOLO_VERIFIED_HISTORY_LIMIT = 16;

export interface ISoloVerifiedHistoryCache<TDatabase extends object = object> {
  readonly maxEntriesPerDatabase: number;
  has(db: TDatabase, matchId: string, digest: string): boolean;
  remember(db: TDatabase, matchId: string, digest: string): void;
  size(db: TDatabase): number;
}

export function createSoloVerifiedHistoryCache<
  TDatabase extends object = object,
>(
  maxEntriesPerDatabase: number = SOLO_VERIFIED_HISTORY_LIMIT,
): ISoloVerifiedHistoryCache<TDatabase> {
  if (!Number.isInteger(maxEntriesPerDatabase) || maxEntriesPerDatabase < 1) {
    throw new RangeError('Verified history limit must be a positive integer');
  }
  const byDatabase = new WeakMap<TDatabase, Map<string, string>>();

  function touch(
    entries: Map<string, string>,
    matchId: string,
    digest: string,
  ) {
    entries.delete(matchId);
    entries.set(matchId, digest);
  }

  return {
    maxEntriesPerDatabase,
    has(db: TDatabase, matchId: string, digest: string): boolean {
      if (!matchId || !digest) return false;
      const entries = byDatabase.get(db);
      if (!entries || entries.get(matchId) !== digest) return false;
      touch(entries, matchId, digest);
      return true;
    },
    remember(db: TDatabase, matchId: string, digest: string): void {
      if (!matchId || !digest) return;
      let entries = byDatabase.get(db);
      if (!entries) {
        entries = new Map<string, string>();
        byDatabase.set(db, entries);
      }
      touch(entries, matchId, digest);
      while (entries.size > maxEntriesPerDatabase) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
    size(db: TDatabase): number {
      return byDatabase.get(db)?.size ?? 0;
    },
  };
}
