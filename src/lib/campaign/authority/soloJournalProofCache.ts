/**
 * Server-only, bounded, per-database content-addressed proof cache for
 * immutable solo campaign snapshot rows.
 *
 * Keys are SHA-256 digests over the exact raw SQLite row tuple (all 21
 * selected columns), exact raw causation and entity_ref rows, JS/SQLite value
 * types and UTF-8 byte lengths, and the active solo schema pipeline
 * fingerprint. Never keys on head, revision, timestamp or handle alone.
 *
 * Uses a deterministic scan-resistant second-chance (1-bit CLOCK) policy backed
 * by two bounded key-only admission filters (`recent` FIFO + rotating `anchor`
 * cohort, total auxiliary keys <= 2 * maxEntries):
 * - First-seen misses never evict live entries (resists one-off scan pollution).
 * - Confirmed repeated misses advance the CLOCK hand by 1 step while live
 *   entries are actively hitting (avoids the pure-LRU 0%-hit cliff above
 *   capacity), or sweep to replace stale entries when no live entry has hit
 *   since the repeated key was recorded (clean turnover on workload switches,
 *   including full-to-full 512->512, small 512->2/10, and oversize 512->513+).
 * - No probabilistic sketch hashing, so hash collisions cannot trap inactive
 *   proofs.
 *
 * Stores ONLY frozen immutable proof metadata — never campaign state or
 * payload objects. Auxiliary filters store keys and integer epochs only.
 *
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

import { createHash, type Hash } from 'node:crypto';

import {
  SQLITE_EVENT_JOURNAL_EVENT_FIELDS,
  type IRawSQLiteEventRelations,
  type SQLiteEventRow,
} from '@/lib/events/journal/SQLiteEventJournalHydration';

export const SOLO_PROOF_CACHE_MAX_ENTRIES = 512;
export const SOLO_PROOF_CACHE_MAX_AUXILIARY_KEYS =
  SOLO_PROOF_CACHE_MAX_ENTRIES * 2;

const PROOF_FORMAT_TAG = 'solo-snapshot-proof-v1';
const ANCHOR_HOLD_MAX_MULTIPLIER = 64;

export interface ISoloSnapshotRowProof {
  readonly streamType: string;
  readonly streamId: string;
  readonly branchId: string;
  readonly streamRevision: number;
  readonly previousStreamEventDigest: string | null;
  readonly eventDigest: string;
  readonly eventType: 'CampaignSnapshotPublished';
  readonly eventVersion: number;
  readonly canonicalizerVersion: number;
  readonly authorityType: string;
  readonly authorityId: string;
  readonly eventSequence: number;
  readonly eventCampaignId: string;
  readonly snapshotRevision: number;
  readonly snapshotStateCampaignId: string;
  readonly expectedPostStateDigest: string;
}

export interface IBoundedProofCacheStats {
  readonly size: number;
  readonly maxEntries: number;
  readonly hits: number;
  readonly misses: number;
  readonly evictions: number;
}

export type IBoundedProofLruStats = IBoundedProofCacheStats;

function updateTypedField(hash: Hash, value: unknown): void {
  if (value === null) {
    hash.update('N;');
  } else if (value === undefined) {
    hash.update('U;');
  } else if (typeof value === 'string') {
    const buf = Buffer.from(value, 'utf8');
    hash.update(`S${buf.length}:`);
    hash.update(buf);
    hash.update(';');
  } else if (typeof value === 'number') {
    const repr = Object.is(value, -0) ? '-0' : String(value);
    hash.update(`D${repr.length}:${repr};`);
  } else if (typeof value === 'bigint') {
    const repr = value.toString();
    hash.update(`G${repr.length}:${repr};`);
  } else if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    hash.update(`B${value.byteLength}:`);
    hash.update(value);
    hash.update(';');
  } else if (typeof value === 'boolean') {
    hash.update(value ? 'T;' : 'F;');
  } else {
    const buf = Buffer.from(String(value), 'utf8');
    hash.update(`O${buf.length}:`);
    hash.update(buf);
    hash.update(';');
  }
}

/**
 * Unambiguous, type-tagged, length-prefixed SHA-256 fingerprint over the exact
 * raw SQLite row (all 21 columns in canonical order), exact raw causation and
 * entity_ref rows, and the active solo schema pipeline fingerprint.
 */
export function hashSoloJournalRowTuple(
  row: SQLiteEventRow,
  relations: IRawSQLiteEventRelations,
  pipelineFingerprint: string,
): string {
  const hash = createHash('sha256');
  updateTypedField(hash, PROOF_FORMAT_TAG);
  updateTypedField(hash, pipelineFingerprint);
  for (const field of SQLITE_EVENT_JOURNAL_EVENT_FIELDS) {
    updateTypedField(hash, row[field]);
  }
  updateTypedField(hash, relations.causations.length);
  for (const cause of relations.causations) {
    updateTypedField(hash, cause);
  }
  updateTypedField(hash, relations.entityRefs.length);
  for (const ref of relations.entityRefs) {
    updateTypedField(hash, ref.entityType);
    updateTypedField(hash, ref.entityId);
    updateTypedField(hash, ref.role);
  }
  return hash.digest('hex');
}

interface ISecondChanceEntry<TValue> {
  value: TValue;
  used: boolean;
}

export class BoundedProofCache<TValue> {
  private readonly entries = new Map<string, ISecondChanceEntry<TValue>>();
  private readonly recent = new Map<string, number>();
  private readonly anchor = new Map<string, number>();
  private readonly recentCapacity: number;
  private readonly anchorCapacity: number;
  private readonly maxAnchorHoldBudget: number;
  public readonly maxAuxiliaryKeys: number;
  private hitEpoch = 0;
  private anchorRejects = 0;
  private anchorHoldBudget: number;
  private hitCount = 0;
  private missCount = 0;
  private evictionCount = 0;

  public constructor(public readonly maxEntries: number) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new Error(
        'BoundedProofCache maxEntries must be a positive integer',
      );
    }
    this.recentCapacity = maxEntries === 1 ? 0 : maxEntries;
    this.anchorCapacity = maxEntries === 1 ? 0 : maxEntries;
    this.maxAuxiliaryKeys = this.recentCapacity + this.anchorCapacity;
    this.anchorHoldBudget = Math.max(1, this.anchorCapacity);
    this.maxAnchorHoldBudget = Math.max(
      1,
      this.anchorCapacity * ANCHOR_HOLD_MAX_MULTIPLIER,
    );
  }

  public get(key: string): TValue | undefined {
    const entry = this.entries.get(key);
    if (entry !== undefined) {
      this.hitCount += 1;
      entry.used = true;
      this.hitEpoch += 1;
      return entry.value;
    }
    this.missCount += 1;
    return undefined;
  }

  public set(key: string, value: TValue): void {
    const existing = this.entries.get(key);
    if (existing !== undefined) {
      existing.value = value;
      existing.used = true;
      return;
    }

    if (this.entries.size < this.maxEntries) {
      this.recent.delete(key);
      this.anchor.delete(key);
      this.entries.set(key, { value, used: false });
      return;
    }

    if (this.maxEntries === 1) {
      this.entries.clear();
      this.entries.set(key, { value, used: false });
      this.evictionCount += 1;
      return;
    }

    const recentEpoch = this.recent.get(key);
    const anchorEpoch = this.anchor.get(key);
    if (recentEpoch === undefined && anchorEpoch === undefined) {
      this.recordInRecent(key);
      this.recordInAnchor(key);
      this.evictionCount += 1;
      return;
    }

    const cacheIdleSinceSeen =
      recentEpoch === this.hitEpoch || anchorEpoch === this.hitEpoch;
    const probeLimit = cacheIdleSinceSeen ? this.entries.size + 1 : 1;
    if (this.tryAdmit(key, value, probeLimit)) {
      return;
    }

    if (recentEpoch !== undefined) {
      this.recent.delete(key);
      this.recent.set(key, this.hitEpoch);
    }
    if (anchorEpoch !== undefined) {
      this.anchor.set(key, this.hitEpoch);
      this.anchorRejects = 0;
    }
    this.evictionCount += 1;
  }

  private tryAdmit(key: string, value: TValue, probeLimit: number): boolean {
    for (let step = 0; step < probeLimit; step += 1) {
      const oldest = this.entries.entries().next().value;
      if (oldest === undefined) break;
      const [victimKey, victim] = oldest;
      this.entries.delete(victimKey);
      if (victim.used) {
        victim.used = false;
        this.entries.set(victimKey, victim);
      } else {
        this.recent.delete(key);
        this.anchor.delete(key);
        this.entries.set(key, { value, used: false });
        this.evictionCount += 1;
        this.anchorRejects = 0;
        if (this.anchor.size === 0) {
          this.anchorHoldBudget = Math.max(1, this.anchorCapacity);
        }
        return true;
      }
    }
    return false;
  }

  private recordInRecent(key: string): void {
    if (this.recentCapacity <= 0) return;
    this.recent.set(key, this.hitEpoch);
    if (this.recent.size > this.recentCapacity) {
      const oldest = this.recent.keys().next().value;
      if (oldest !== undefined) this.recent.delete(oldest);
    }
  }

  private recordInAnchor(key: string): void {
    if (this.anchorCapacity <= 0) return;
    if (this.anchor.size < this.anchorCapacity) {
      this.anchor.set(key, this.hitEpoch);
      return;
    }
    this.anchorRejects += 1;
    if (this.anchorRejects >= this.anchorHoldBudget) {
      this.anchor.clear();
      this.anchorRejects = 0;
      this.anchorHoldBudget =
        this.anchorHoldBudget >= this.maxAnchorHoldBudget
          ? Math.max(1, this.anchorCapacity)
          : this.anchorHoldBudget * 2;
      this.anchor.set(key, this.hitEpoch);
    }
  }

  public auxiliaryKeyCount(): number {
    return this.recent.size + this.anchor.size;
  }

  public stats(): IBoundedProofCacheStats {
    return {
      size: this.entries.size,
      maxEntries: this.maxEntries,
      hits: this.hitCount,
      misses: this.missCount,
      evictions: this.evictionCount,
    };
  }
}

export { BoundedProofCache as BoundedProofLru };

const cachesByDatabase = new WeakMap<
  Database.Database,
  BoundedProofCache<ISoloSnapshotRowProof>
>();

export function getSoloSnapshotProofCache(
  db: Database.Database,
): BoundedProofCache<ISoloSnapshotRowProof> {
  let cache = cachesByDatabase.get(db);
  if (!cache) {
    cache = new BoundedProofCache<ISoloSnapshotRowProof>(
      SOLO_PROOF_CACHE_MAX_ENTRIES,
    );
    cachesByDatabase.set(db, cache);
  }
  return cache;
}
