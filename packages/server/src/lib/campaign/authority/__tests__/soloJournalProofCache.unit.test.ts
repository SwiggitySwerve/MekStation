/** @spec openspec/specs/campaign-authority/spec.md */
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';

import {
  EMPTY_SQLITE_EVENT_RELATIONS,
  SQLITE_EVENT_JOURNAL_EVENT_FIELDS,
  type SQLiteEventRow,
} from '@/lib/events/journal/SQLiteEventJournalHydration';

import {
  BoundedProofCache,
  BoundedProofLru,
  getSoloSnapshotProofCache,
  hashSoloJournalRowTuple,
  SOLO_PROOF_CACHE_MAX_AUXILIARY_KEYS,
  SOLO_PROOF_CACHE_MAX_ENTRIES,
} from '../soloJournalProofCache';

function sampleRow(): SQLiteEventRow {
  return {
    eventId: 'cmd-1:0',
    streamType: 'campaign',
    streamId: 'camp-1',
    branchId: 'root',
    streamRevision: 1,
    commitPosition: 1,
    commandId: 'cmd-1',
    commandIndex: 0,
    eventType: 'CampaignSnapshotPublished',
    eventVersion: 2,
    correlationId: 'cmd-1',
    actorKind: 'human',
    actorId: 'owner-1',
    authorityType: 'campaign-source',
    authorityId: 'camp-1',
    occurredAt: '2026-08-01T00:00:00.000Z',
    recordedAt: '2026-08-01T00:00:00.000Z',
    canonicalizerVersion: 1,
    previousStreamEventDigest: null,
    eventDigest: 'a'.repeat(64),
    payloadJson: '{"campaignEvent":{"type":"CampaignSnapshotPublished"}}',
  };
}

describe('soloJournalProofCache framing and bounded per-db LRU', () => {
  it('changes the content hash when ANY of the 21 columns, pipeline fingerprint, or relation rows change', () => {
    const base = sampleRow();
    const baseHash = hashSoloJournalRowTuple(
      base,
      EMPTY_SQLITE_EVENT_RELATIONS,
      'pipe-v1',
    );

    expect(SQLITE_EVENT_JOURNAL_EVENT_FIELDS).toHaveLength(21);
    for (const field of SQLITE_EVENT_JOURNAL_EVENT_FIELDS) {
      const current = base[field];
      const mutatedValue =
        typeof current === 'number'
          ? current + 1
          : current === null
            ? 'b'.repeat(64)
            : `${String(current)}-mutated`;
      const mutated = { ...base, [field]: mutatedValue };
      expect(
        hashSoloJournalRowTuple(
          mutated,
          EMPTY_SQLITE_EVENT_RELATIONS,
          'pipe-v1',
        ),
      ).not.toBe(baseHash);
    }

    // Pipeline fingerprint change MUST change hash
    expect(
      hashSoloJournalRowTuple(base, EMPTY_SQLITE_EVENT_RELATIONS, 'pipe-v2'),
    ).not.toBe(baseHash);

    // Adding a causation or entity_ref MUST change hash
    expect(
      hashSoloJournalRowTuple(
        base,
        { causations: ['c1'], entityRefs: [] },
        'pipe-v1',
      ),
    ).not.toBe(baseHash);
    expect(
      hashSoloJournalRowTuple(
        base,
        {
          causations: [],
          entityRefs: [
            { entityType: 'campaign', entityId: 'camp-1', role: 'subject' },
          ],
        },
        'pipe-v1',
      ),
    ).not.toBe(baseHash);
  });

  it('distinguishes SQLite/JS types, NULL vs empty, -0 vs 0, BLOB vs string, and field boundaries', () => {
    const base = sampleRow();
    const hashes = [
      hashSoloJournalRowTuple(
        { ...base, previousStreamEventDigest: null },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
      hashSoloJournalRowTuple(
        { ...base, previousStreamEventDigest: undefined },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
      hashSoloJournalRowTuple(
        { ...base, previousStreamEventDigest: '' },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
      hashSoloJournalRowTuple(
        { ...base, previousStreamEventDigest: 'null' },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
      hashSoloJournalRowTuple(
        { ...base, previousStreamEventDigest: Buffer.from('', 'utf8') },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
      hashSoloJournalRowTuple(
        { ...base, streamRevision: 1 },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
      hashSoloJournalRowTuple(
        { ...base, streamRevision: '1' },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
      hashSoloJournalRowTuple(
        { ...base, streamRevision: BigInt(1) },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
      hashSoloJournalRowTuple(
        { ...base, streamRevision: Buffer.from('1', 'utf8') },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
      hashSoloJournalRowTuple(
        { ...base, commandIndex: 0 },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
      hashSoloJournalRowTuple(
        { ...base, commandIndex: -0 },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
      hashSoloJournalRowTuple(
        { ...base, commandIndex: false },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
      hashSoloJournalRowTuple(
        { ...base, commandIndex: true },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
    ];
    // Note: { ...base, streamRevision: 1 }, { ...base, commandIndex: 0 }, and { ...base, previousStreamEventDigest: null } equal base!
    expect(
      new Set([
        hashes[0], // null
        hashes[1], // undefined
        hashes[2], // ''
        hashes[3], // 'null'
        hashes[4], // Buffer('')
        hashes[6], // '1'
        hashes[7], // 1n
        hashes[8], // Buffer('1')
        hashes[10], // -0
        hashes[11], // false
        hashes[12], // true
      ]).size,
    ).toBe(11);

    // Boundary shifts across columns and relation tuples
    expect(
      hashSoloJournalRowTuple(
        { ...base, eventId: 'a', streamType: 'bc' },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
    ).not.toBe(
      hashSoloJournalRowTuple(
        { ...base, eventId: 'ab', streamType: 'c' },
        EMPTY_SQLITE_EVENT_RELATIONS,
        'p',
      ),
    );
    expect(
      hashSoloJournalRowTuple(
        base,
        { causations: ['a', 'bc'], entityRefs: [] },
        'p',
      ),
    ).not.toBe(
      hashSoloJournalRowTuple(
        base,
        { causations: ['ab', 'c'], entityRefs: [] },
        'p',
      ),
    );
    expect(
      hashSoloJournalRowTuple(
        base,
        { causations: ['a', 'a'], entityRefs: [] },
        'p',
      ),
    ).not.toBe(
      hashSoloJournalRowTuple(base, { causations: ['a'], entityRefs: [] }, 'p'),
    );
    expect(
      hashSoloJournalRowTuple(
        base,
        {
          causations: [],
          entityRefs: [{ entityType: 'a', entityId: 'bc', role: 'r' }],
        },
        'p',
      ),
    ).not.toBe(
      hashSoloJournalRowTuple(
        base,
        {
          causations: [],
          entityRefs: [{ entityType: 'ab', entityId: 'c', role: 'r' }],
        },
        'p',
      ),
    );
  });

  it('enforces bounded second-chance admission/replacement, finite auxiliary metadata, and per-Database isolation', () => {
    const cache = new BoundedProofLru<number>(3);
    expect(cache.maxEntries).toBe(3);
    expect(cache.maxAuxiliaryKeys).toBe(6);

    cache.set('k1', 1);
    cache.set('k2', 2);
    cache.set('k3', 3);
    // Touch k1 so k1 earns its second-chance bit
    expect(cache.get('k1')).toBe(1);

    // One-off unseen k4 must NOT evict any live entry; recorded only in auxiliary filter
    cache.set('k4', 4);
    expect(cache.get('k4')).toBeUndefined();
    expect(cache.stats().size).toBe(3);
    expect(cache.auxiliaryKeyCount()).toBeLessThanOrEqual(
      cache.maxAuxiliaryKeys,
    );

    // Repeating k4 (while cache had no intervening hits) sweeps past second-chance k1,
    // evicts cold k2, retains hot k1 and k3, and admits k4
    cache.set('k4', 4);
    expect(cache.get('k4')).toBe(4);
    expect(cache.get('k1')).toBe(1);
    expect(cache.get('k3')).toBe(3);
    expect(cache.get('k2')).toBeUndefined();
    expect(cache.stats()).toEqual({
      size: 3,
      maxEntries: 3,
      hits: 4,
      misses: 2,
      evictions: 2,
    });
    expect(cache.auxiliaryKeyCount()).toBeLessThanOrEqual(
      cache.maxAuxiliaryKeys,
    );

    // Edge case: maxEntries = 1 stays strictly bounded at 1 with 0 auxiliary keys
    const single = new BoundedProofLru<number>(1);
    expect(single.maxAuxiliaryKeys).toBe(0);
    single.set('a', 1);
    single.set('b', 2);
    expect(single.get('a')).toBeUndefined();
    expect(single.get('b')).toBe(2);
    expect(single.stats().size).toBe(1);
    expect(single.stats().evictions).toBe(1);
    expect(single.auxiliaryKeyCount()).toBe(0);

    // Invalid maxEntries rejected
    expect(() => new BoundedProofCache<number>(0)).toThrow();
    expect(() => new BoundedProofCache<number>(-2)).toThrow();
    expect(() => new BoundedProofCache<number>(1.5)).toThrow();

    const dbA = new Database(':memory:');
    const dbB = new Database(':memory:');
    try {
      const cacheA = getSoloSnapshotProofCache(dbA);
      const cacheB = getSoloSnapshotProofCache(dbB);
      expect(cacheA).not.toBe(cacheB);
      expect(cacheA).toBe(getSoloSnapshotProofCache(dbA));
      expect(cacheA.maxEntries).toBe(SOLO_PROOF_CACHE_MAX_ENTRIES);
      expect(cacheA.maxAuxiliaryKeys).toBe(SOLO_PROOF_CACHE_MAX_AUXILIARY_KEYS);
    } finally {
      dbA.close();
      dbB.close();
    }
  });

  it('prevents the 0%-hit sequential scan cliff above capacity (513 and 520) while staying capped at 512', () => {
    for (const workingSetSize of [513, 520]) {
      const cache = new BoundedProofLru<number>(SOLO_PROOF_CACHE_MAX_ENTRIES);
      const runScan = () => {
        const before = cache.stats();
        for (let i = 1; i <= workingSetSize; i += 1) {
          const key = `k-${i}`;
          if (cache.get(key) === undefined) {
            cache.set(key, i);
          }
          expect(cache.stats().size).toBeLessThanOrEqual(
            SOLO_PROOF_CACHE_MAX_ENTRIES,
          );
        }
        const after = cache.stats();
        return {
          hits: after.hits - before.hits,
          misses: after.misses - before.misses,
          size: after.size,
        };
      };

      // Pass 1 cold populate, then Passes 2-5 must sustain high hit rate (no 0%-hit cliff)
      runScan();
      for (let pass = 2; pass <= 5; pass += 1) {
        const res = runScan();
        expect(res.size).toBeLessThanOrEqual(SOLO_PROOF_CACHE_MAX_ENTRIES);
        expect(res.hits / workingSetSize).toBeGreaterThanOrEqual(0.9);
      }
    }
  });

  it('retains frequently used proofs across one-off scan pollution and allows turnover after a workload switch', () => {
    const cache = new BoundedProofLru<number>(SOLO_PROOF_CACHE_MAX_ENTRIES);
    const scanPrefix = (prefix: string, count: number) => {
      const before = cache.stats();
      for (let i = 1; i <= count; i += 1) {
        const key = `${prefix}-${i}`;
        if (cache.get(key) === undefined) {
          cache.set(key, i);
        }
      }
      const after = cache.stats();
      return {
        hits: after.hits - before.hits,
        misses: after.misses - before.misses,
      };
    };

    // Warm hot working set A (200 entries, 3 passes)
    for (let p = 0; p < 3; p += 1) scanPrefix('hotA', 200);

    // One-off scan pollution B (520 entries > 512 capacity)
    scanPrefix('scanB', 520);

    // Hot set A must largely survive the one-off scan
    const afterPollution = scanPrefix('hotA', 200);
    expect(afterPollution.hits / 200).toBeGreaterThanOrEqual(0.9);
    expect(cache.stats().size).toBeLessThanOrEqual(
      SOLO_PROOF_CACHE_MAX_ENTRIES,
    );

    // Now heat A heavily (15 passes of 300), then switch permanently to C (300)
    const switchCache = new BoundedProofLru<number>(
      SOLO_PROOF_CACHE_MAX_ENTRIES,
    );
    const scanOn = (prefix: string, count: number) => {
      const before = switchCache.stats();
      for (let i = 1; i <= count; i += 1) {
        const key = `${prefix}-${i}`;
        if (switchCache.get(key) === undefined) {
          switchCache.set(key, i);
        }
      }
      const after = switchCache.stats();
      return after.hits - before.hits;
    };
    for (let p = 0; p < 15; p += 1) scanOn('oldA', 300);

    let peakHitRate = 0;
    for (let p = 1; p <= 20; p += 1) {
      const hits = scanOn('newC', 300);
      peakHitRate = Math.max(peakHitRate, hits / 300);
    }
    expect(peakHitRate).toBeGreaterThanOrEqual(0.95);
    expect(switchCache.stats().size).toBeLessThanOrEqual(
      SOLO_PROOF_CACHE_MAX_ENTRIES,
    );
  });

  function sha256Keys(prefix: string, count: number): string[] {
    const out: string[] = [];
    for (let i = 1; i <= count; i += 1) {
      out.push(createHash('sha256').update(`${prefix}:${i}`).digest('hex'));
    }
    return out;
  }

  function runKeyScan(
    cache: BoundedProofCache<number>,
    keys: readonly string[],
  ): { readonly hits: number; readonly misses: number; readonly rate: number } {
    const before = cache.stats();
    let maxSeenSize = 0;
    let maxSeenAux = 0;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (cache.get(key) === undefined) {
        cache.set(key, i);
      }
      const currentSize = cache.stats().size;
      const currentAux = cache.auxiliaryKeyCount();
      if (currentSize > maxSeenSize) maxSeenSize = currentSize;
      if (currentAux > maxSeenAux) maxSeenAux = currentAux;
    }
    expect(maxSeenSize).toBeLessThanOrEqual(cache.maxEntries);
    expect(maxSeenAux).toBeLessThanOrEqual(cache.maxAuxiliaryKeys);
    const after = cache.stats();
    const hits = after.hits - before.hits;
    const misses = after.misses - before.misses;
    return { hits, misses, rate: hits / Math.max(1, hits + misses) };
  }

  it('turns over cleanly on full-to-full 512->512 SHA-256 switches without sketch-collision livelock', () => {
    for (const seed of ['red-t0', 'red-t1', 'red-t2', 'red-t3', 'red-t4']) {
      const cache = new BoundedProofCache<number>(SOLO_PROOF_CACHE_MAX_ENTRIES);
      const oldKeys = sha256Keys(`${seed}-old`, SOLO_PROOF_CACHE_MAX_ENTRIES);
      const newKeys = sha256Keys(`${seed}-new`, SOLO_PROOF_CACHE_MAX_ENTRIES);

      for (let pass = 0; pass < 15; pass += 1) {
        runKeyScan(cache, oldKeys);
      }

      let lastRate = 0;
      for (let pass = 1; pass <= 20; pass += 1) {
        lastRate = runKeyScan(cache, newKeys).rate;
      }
      expect(lastRate).toBeGreaterThanOrEqual(0.95);
      expect(cache.stats().size).toBeLessThanOrEqual(
        SOLO_PROOF_CACHE_MAX_ENTRIES,
      );
    }
  });

  it('turns over cleanly on permanent switches from full 512 to >capacity SHA-256 streams (513, 520, 600, 1000, 2000)', () => {
    const cases: ReadonlyArray<readonly [number, number]> = [
      [513, 0.95],
      [520, 0.95],
      [600, 0.8],
      [1000, 0.48],
      [2000, 0.22],
    ];
    for (const [newSize, minExpectedRate] of cases) {
      const cache = new BoundedProofCache<number>(SOLO_PROOF_CACHE_MAX_ENTRIES);
      const oldKeys = sha256Keys(
        `oversize-old-${newSize}`,
        SOLO_PROOF_CACHE_MAX_ENTRIES,
      );
      const newKeys = sha256Keys(`oversize-new-${newSize}`, newSize);

      for (let pass = 0; pass < 15; pass += 1) {
        runKeyScan(cache, oldKeys);
      }

      let lastRate = 0;
      for (let pass = 1; pass <= 15; pass += 1) {
        lastRate = runKeyScan(cache, newKeys).rate;
      }
      expect(lastRate).toBeGreaterThanOrEqual(minExpectedRate);
      expect(cache.stats().size).toBeLessThanOrEqual(
        SOLO_PROOF_CACHE_MAX_ENTRIES,
      );
    }
  });

  it('turns over quickly on permanent switches from full 512 to small SHA-256 streams (2, 10, 20, 60) and survives junk scans', () => {
    for (const newSize of [2, 10, 20, 60]) {
      const cache = new BoundedProofCache<number>(SOLO_PROOF_CACHE_MAX_ENTRIES);
      const oldKeys = sha256Keys(
        `small-old-${newSize}`,
        SOLO_PROOF_CACHE_MAX_ENTRIES,
      );
      const newKeys = sha256Keys(`small-new-${newSize}`, newSize);

      for (let pass = 0; pass < 15; pass += 1) {
        runKeyScan(cache, oldKeys);
      }

      let lastRate = 0;
      for (let pass = 1; pass <= 10; pass += 1) {
        lastRate = runKeyScan(cache, newKeys).rate;
      }
      expect(lastRate).toBe(1);
    }

    // One-off 2000-key junk scan must neither pollute hot 512 nor block a subsequent 513/600/10 switch
    const hotKeys = sha256Keys('junk-hot', SOLO_PROOF_CACHE_MAX_ENTRIES);
    const junkKeys = sha256Keys('junk-oneoff', 2000);
    const pollutionCache = new BoundedProofCache<number>(
      SOLO_PROOF_CACHE_MAX_ENTRIES,
    );
    for (let p = 0; p < 3; p += 1) runKeyScan(pollutionCache, hotKeys);
    runKeyScan(pollutionCache, junkKeys);
    expect(runKeyScan(pollutionCache, hotKeys).rate).toBeGreaterThanOrEqual(
      0.95,
    );

    for (const [targetSize, minRate] of [
      [10, 0.95],
      [513, 0.95],
      [600, 0.8],
    ] as const) {
      const c = new BoundedProofCache<number>(SOLO_PROOF_CACHE_MAX_ENTRIES);
      for (let p = 0; p < 10; p += 1) runKeyScan(c, hotKeys);
      runKeyScan(c, junkKeys);
      const nextKeys = sha256Keys(`after-junk-${targetSize}`, targetSize);
      let lastRate = 0;
      for (let p = 1; p <= 15; p += 1) {
        lastRate = runKeyScan(c, nextKeys).rate;
      }
      expect(lastRate).toBeGreaterThanOrEqual(minRate);
    }
  });

  it('handles mixed multi-phase switches and never mutates stored proof objects', () => {
    const cache = new BoundedProofCache<number>(SOLO_PROOF_CACHE_MAX_ENTRIES);
    const phases: ReadonlyArray<readonly [string, number, number, number]> = [
      ['mp-512', 512, 8, 0.95],
      ['mp-600', 600, 10, 0.8],
      ['mp-20', 20, 8, 0.95],
      ['mp-513', 513, 10, 0.9],
      ['mp-512b', 512, 10, 0.95],
      ['mp-2', 2, 8, 0.95],
      ['mp-1000', 1000, 10, 0.48],
    ];
    for (const [prefix, size, passes, minRate] of phases) {
      const keys = sha256Keys(prefix, size);
      let lastRate = 0;
      for (let p = 0; p < passes; p += 1) {
        lastRate = runKeyScan(cache, keys).rate;
      }
      expect(lastRate).toBeGreaterThanOrEqual(minRate);
      expect(cache.stats().size).toBeLessThanOrEqual(
        SOLO_PROOF_CACHE_MAX_ENTRIES,
      );
    }

    const proofCache = new BoundedProofCache<{ readonly tag: string }>(4);
    const frozenProof = Object.freeze({ tag: 'immutable-proof' });
    const k = sha256Keys('proof-immut', 1)[0];
    proofCache.set(k, frozenProof);
    expect(proofCache.get(k)).toBe(frozenProof);
    expect(Object.isFrozen(proofCache.get(k))).toBe(true);
  });
});
