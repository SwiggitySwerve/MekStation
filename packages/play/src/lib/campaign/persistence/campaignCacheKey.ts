/**
 * The identity of a cached campaign copy.
 *
 * Client storage is a cache, never a source. A cache needs an identity,
 * or "is this copy the same thing the server has?" can only be guessed
 * at.
 *
 * The identity is the D2 pair: the hosting instance that wrote the copy,
 * and the revision it was at. Both are needed. Revision alone is
 * meaningless across hosts, because two different servers both have a
 * campaign at revision 7 and they are not the same campaign; instance
 * alone cannot tell a current copy from a stale one.
 *
 * The verdict is deliberately binary - usable, or replace. There is no
 * merge, and that is the point: reconciling a cached copy field by field
 * against the server would produce a campaign that never existed on
 * either side, assembled from two different points in its history. When
 * they disagree, the source wins whole.
 */

/** What a cached copy claims to be. */
export interface ICampaignCacheKey {
  /** The hosting server instance that wrote it. */
  readonly instanceId: string | null;
  /** Monotonic write version of the record it was taken from. */
  readonly revision: number;
}

export type CampaignCacheReplaceReason =
  /** Written before copies carried an identity: unknowable, so untrusted. */
  | 'unkeyed'
  /** Written by a different server than the one answering now. */
  | 'instance-changed'
  /** Same server, different point in the campaign's history. */
  | 'revision-diverged';

export type CampaignCacheVerdict =
  | { readonly kind: 'usable' }
  | { readonly kind: 'replace'; readonly reason: CampaignCacheReplaceReason };

/**
 * A cache is usable only when it names the SAME instance at the SAME
 * revision as the server's record. One that is AHEAD is replaced too: the
 * record was rolled back or restored, or the copy is of another lineage under
 * the same id. Unsaved edits are the call site's dirty-state exemption.
 */
export function evaluateCampaignCache(
  cached: ICampaignCacheKey | null,
  server: ICampaignCacheKey,
): CampaignCacheVerdict {
  if (cached === null) {
    return { kind: 'replace', reason: 'unkeyed' };
  }
  if (cached.instanceId === null || cached.instanceId !== server.instanceId) {
    return { kind: 'replace', reason: 'instance-changed' };
  }
  if (cached.revision !== server.revision) {
    return { kind: 'replace', reason: 'revision-diverged' };
  }
  return { kind: 'usable' };
}

/** Reads the cache key off a stored server record. */
export function campaignCacheKeyOf(record: {
  readonly instanceId?: string | null;
  readonly version: number;
}): ICampaignCacheKey {
  return {
    instanceId: record.instanceId ?? null,
    revision: record.version,
  };
}
