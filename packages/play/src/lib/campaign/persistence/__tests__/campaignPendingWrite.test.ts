/**
 * The pending-write marker and its load decision (the section 3 table).
 *
 * "Newer" is the server row `version` against the marker's `baseVersion`.
 * No row in this file reads a timestamp, and the first group pins that: the
 * decision input has no clock to read.
 */

import {
  decidePendingWrite,
  derivePendingWrite,
  lastEditSeq,
  parsePendingWrite,
  pendingWritesEqual,
  type IPendingWrite,
  type IPendingWriteDecisionInput,
  type IPendingWriteSource,
} from '../campaignPendingWrite';

const CAMPAIGN = 'campaign-1';
const INSTANCE = 'host-a';
const FLUSH_DIGEST = 'digest-of-our-flush';

const marker: IPendingWrite = {
  campaignId: CAMPAIGN,
  baseVersion: 7,
  editSeq: 3,
};

const flushed: IPendingWrite = {
  ...marker,
  flush: { baseVersion: 7, editSeq: 3, digest: FLUSH_DIGEST },
};

function decide(
  overrides: Partial<IPendingWriteDecisionInput> & {
    version?: number;
    instanceId?: string | null;
    recordCampaignId?: string;
  } = {},
) {
  const digestOf = overrides.digestOf ?? jest.fn(() => FLUSH_DIGEST);
  const decision = decidePendingWrite({
    marker,
    liveCampaignId: CAMPAIGN,
    liveIsCoop: false,
    cachedInstanceId: INSTANCE,
    editedBeforeLoad: false,
    localCopyMatchesFlush: () => true,
    localLedgerMatches: () => true,
    ...overrides,
    digestOf,
    record: {
      campaignId: overrides.recordCampaignId ?? CAMPAIGN,
      version: overrides.version ?? 7,
      instanceId:
        overrides.instanceId === undefined ? INSTANCE : overrides.instanceId,
    },
  });
  return { decision, digestOf };
}

describe('lastEditSeq', () => {
  it('continues after every delivery attempt recorded over an older copy', () => {
    const write = (editSeq: number) => ({ ...flushed.flush!, editSeq });
    expect(lastEditSeq(marker)).toBe(3);
    expect(lastEditSeq({ ...marker, flush: write(4) })).toBe(4);
    expect(lastEditSeq({ ...flushed, save: write(6) })).toBe(6);
    expect(
      lastEditSeq({
        ...flushed,
        save: write(5),
        earlier: [write(8), write(4)],
      }),
    ).toBe(8);
  });
});

describe('decidePendingWrite', () => {
  describe('nothing owed: existing behaviour', () => {
    it('has no marker', () => {
      expect(decide({ marker: null }).decision).toEqual({ kind: 'none' });
    });

    it("ignores another campaign's marker", () => {
      expect(
        decide({ marker: { ...marker, campaignId: 'someone-else' } }).decision,
      ).toEqual({ kind: 'none' });
    });

    it('ignores a marker when the live copy is another campaign', () => {
      expect(decide({ liveCampaignId: 'someone-else' }).decision).toEqual({
        kind: 'none',
      });
      expect(decide({ liveCampaignId: null }).decision).toEqual({
        kind: 'none',
      });
    });

    it('ignores a marker on a co-op copy, whose writer is the session', () => {
      expect(decide({ liveIsCoop: true }).decision).toEqual({ kind: 'none' });
    });

    it.each([7, 8])(
      'holds a copy the host still reviews at version %s, whatever the session',
      (version) => {
        const review = parsePendingWrite({ ...marker, review: true });
        for (const liveIsCoop of [true, false])
          expect(
            decide({ marker: review, liveIsCoop, version }).decision,
          ).toMatchObject({ kind: 'conflict', localBaseVersion: 7 });
      },
    );
  });

  describe('the server is still where the edits were built (local is newer)', () => {
    it('keeps the local copy and pushes at the marker token', () => {
      expect(decide({ version: 7 }).decision).toEqual({
        kind: 'keep-local',
        viaFlush: false,
      });
    });

    it('does so even when a flush was issued that never landed', () => {
      expect(decide({ marker: flushed, version: 7 }).decision).toEqual({
        kind: 'keep-local',
        viaFlush: false,
      });
    });
  });

  describe('our flush landed', () => {
    it('adopts clean when the flush carried every edit', () => {
      const { decision, digestOf } = decide({ marker: flushed, version: 8 });
      expect(decision).toEqual({ kind: 'adopt-flushed' });
      expect(digestOf).toHaveBeenCalledTimes(1);
    });

    it('keeps local and dirty when edits came after the flush', () => {
      const edited = { ...flushed, editSeq: 4 };
      expect(decide({ marker: edited, version: 8 }).decision).toEqual({
        kind: 'keep-local',
        viaFlush: true,
      });
    });

    it('checks the local copy even when the old edit counters agree', () => {
      const localCopyMatchesFlush = jest.fn(() => false);
      expect(
        decide({ marker: flushed, version: 8, localCopyMatchesFlush }).decision,
      ).toEqual({ kind: 'keep-local', viaFlush: true });
      expect(localCopyMatchesFlush).toHaveBeenCalledTimes(1);
    });

    it('does not compare the local copy until the server proves the flush landed', () => {
      const localCopyMatchesFlush = jest.fn(() => true);
      const { decision } = decide({
        marker: flushed,
        version: 8,
        digestOf: () => 'different-write',
        localCopyMatchesFlush,
      });
      expect(decision).toMatchObject({ kind: 'conflict' });
      expect(localCopyMatchesFlush).not.toHaveBeenCalled();
    });

    it('keeps local when this document edited before its first read landed', () => {
      expect(
        decide({ marker: flushed, version: 8, editedBeforeLoad: true })
          .decision,
      ).toEqual({ kind: 'keep-local', viaFlush: true });
    });
  });

  describe('anything else is a conflict: no push and no replace', () => {
    it.each([
      { version: 7, marker },
      { version: 8, marker: { ...flushed, editSeq: 4 } },
    ])(
      'holds a local copy missing a saved payment at version $version',
      (source) => {
        expect(
          decide({ ...source, localLedgerMatches: () => false }).decision,
        ).toEqual({
          kind: 'conflict',
          cause: 'ledger-diverged',
          localBaseVersion: 7,
        });
      },
    );

    it('refuses a version that merely LOOKS like our flush (digest mismatch)', () => {
      const { decision } = decide({
        marker: flushed,
        version: 8,
        digestOf: () => 'another-writers-envelope',
      });
      expect(decision).toEqual({
        kind: 'conflict',
        cause: 'version-moved',
        localBaseVersion: 7,
      });
    });

    it('refuses a version ahead of the base when no flush was issued', () => {
      expect(decide({ version: 8 }).decision).toMatchObject({
        kind: 'conflict',
        cause: 'version-moved',
      });
    });

    it('refuses a server that moved on by several writes', () => {
      expect(decide({ marker: flushed, version: 12 }).decision).toMatchObject({
        kind: 'conflict',
        cause: 'version-moved',
      });
    });

    it('refuses a rollback or restore (server version below the base)', () => {
      expect(decide({ version: 5 }).decision).toMatchObject({
        kind: 'conflict',
        cause: 'version-moved',
      });
    });

    it('refuses a different instance even at the very same version', () => {
      expect(decide({ version: 7, instanceId: 'host-b' }).decision).toEqual({
        kind: 'conflict',
        cause: 'instance-unproven',
        localBaseVersion: 7,
      });
    });

    it('refuses a copy that cannot say which instance it was built on', () => {
      expect(decide({ cachedInstanceId: null }).decision).toMatchObject({
        kind: 'conflict',
        cause: 'instance-unproven',
      });
      expect(decide({ instanceId: null }).decision).toMatchObject({
        kind: 'conflict',
        cause: 'instance-unproven',
      });
    });

    it('proves the instance before it trusts a matching digest', () => {
      const { decision, digestOf } = decide({
        marker: flushed,
        version: 8,
        instanceId: 'host-b',
      });
      expect(decision).toMatchObject({ cause: 'instance-unproven' });
      expect(digestOf).not.toHaveBeenCalled();
    });
  });

  it('only digests when a flush could have landed', () => {
    const { digestOf } = decide({ marker: flushed, version: 7 });
    expect(digestOf).not.toHaveBeenCalled();
    expect(decide({ version: 8 }).digestOf).not.toHaveBeenCalled();
  });

  it('holds an earlier payment even when this browser sent the very first save', () => {
    expect(
      decide({
        marker: {
          ...marker,
          baseVersion: 0,
          save: { baseVersion: 0, editSeq: 2, digest: FLUSH_DIGEST },
        },
        cachedInstanceId: null,
        version: 1,
        localLedgerMatches: () => false,
      }).decision,
    ).toMatchObject({ kind: 'conflict', cause: 'ledger-diverged' });
  });

  it('compares ledgers only when the local copy could be sent', () => {
    const localLedgerMatches = jest.fn(() => true);
    decide({ marker: null, localLedgerMatches });
    decide({ liveIsCoop: true, localLedgerMatches });
    decide({ version: 8, localLedgerMatches });
    decide({ marker: flushed, version: 8, localLedgerMatches });
    expect(localLedgerMatches).not.toHaveBeenCalled();
    decide({ localLedgerMatches });
    expect(localLedgerMatches).toHaveBeenCalledTimes(1);
  });
});

const source: IPendingWriteSource = {
  dirty: true,
  campaignId: CAMPAIGN,
  baseVersion: 7,
  editSeq: 3,
  legacyUnadopted: false,
  liveCampaignId: CAMPAIGN,
  liveIsCoop: false,
};

describe('derivePendingWrite', () => {
  it.each([null, 'second'])(
    'keeps unread solo edits while the wizard resets for %s',
    (campaignId) => {
      const unread = { ...source, campaignId, dirty: false };
      expect(derivePendingWrite(unread, flushed)).toBeUndefined();
      expect(derivePendingWrite(unread, null)).toBeNull();
      expect(
        derivePendingWrite({ ...unread, liveIsCoop: true }, flushed),
      ).toBeNull();
      expect(
        derivePendingWrite({ ...unread, legacyUnadopted: true }, flushed),
      ).toBeNull();
      expect(
        derivePendingWrite({ ...unread, liveCampaignId: 'elsewhere' }, flushed),
      ).toBeNull();
    },
  );

  it('writes {campaignId, baseVersion, editSeq} while dirty', () => {
    expect(derivePendingWrite(source, null)).toEqual(marker);
  });

  it('clears when the copy is clean', () => {
    expect(derivePendingWrite({ ...source, dirty: false }, flushed)).toBeNull();
  });

  it.each([
    ['co-op host or guest', { liveIsCoop: true }],
    ['unadopted legacy copy', { legacyUnadopted: true }],
    ['another campaign live', { liveCampaignId: 'someone-else' }],
    ['no campaign at all', { campaignId: null, liveCampaignId: null }],
  ])('writes none for a %s', (_name, patch) => {
    expect(derivePendingWrite({ ...source, ...patch }, marker)).toBeNull();
  });

  it('leaves an open review of a host alone until its campaign is clean', () => {
    const review = { ...marker, review: true as const };
    const host = { ...source, liveIsCoop: true };
    expect(derivePendingWrite(host, review)).toBeUndefined();
    // A page that has not read the campaign, or starts another one.
    for (const campaignId of [null, 'second'])
      expect(
        derivePendingWrite({ ...host, campaignId, dirty: false }, review),
      ).toBeUndefined();
    expect(derivePendingWrite({ ...host, dirty: false }, review)).toBeNull();
    expect(
      derivePendingWrite({ ...host, liveCampaignId: 'elsewhere' }, review),
    ).toBeNull();
  });

  it('leaves the stored marker alone until the document has read a row', () => {
    // A fresh document is dirty at baseVersion 0 until its first load lands;
    // deriving then would overwrite the previous document's real marker.
    expect(derivePendingWrite({ ...source, baseVersion: 0 }, marker)).toBe(
      undefined,
    );
  });

  it('claims the persisted cache base for a first edit before a read, without inventing a base', () => {
    expect(
      derivePendingWrite(
        { ...source, baseVersion: 0, cachedBaseVersion: 7 },
        null,
      ),
    ).toEqual(marker);
    expect(
      derivePendingWrite({ ...source, baseVersion: 0 }, null),
    ).toBeUndefined();
    expect(
      derivePendingWrite(
        { ...source, baseVersion: 0, cachedBaseVersion: 0 },
        null,
      ),
    ).toBeUndefined();
    expect(
      derivePendingWrite(
        { ...source, baseVersion: 0, cachedBaseVersion: 9 },
        marker,
      ),
    ).toBeUndefined();
  });

  it('infers the campaign from the live copy when the state has no id yet', () => {
    expect(derivePendingWrite({ ...source, campaignId: null }, null)).toEqual(
      marker,
    );
  });

  it('keeps flush evidence across later edits at the same base', () => {
    expect(derivePendingWrite({ ...source, editSeq: 4 }, flushed)).toEqual({
      ...flushed,
      editSeq: 4,
    });
  });

  it('drops flush evidence once a save or proven flush moved the base', () => {
    expect(derivePendingWrite({ ...source, baseVersion: 8 }, flushed)).toEqual({
      ...marker,
      baseVersion: 8,
    });
  });

  it('attaches the flush it is handed', () => {
    const flush = { baseVersion: 7, editSeq: 3, digest: FLUSH_DIGEST };
    expect(derivePendingWrite(source, null, { flush })).toEqual(flushed);
  });
});

describe('parsePendingWrite', () => {
  it('round-trips a marker, with and without flush evidence', () => {
    expect(parsePendingWrite(JSON.parse(JSON.stringify(marker)))).toEqual(
      marker,
    );
    expect(parsePendingWrite(JSON.parse(JSON.stringify(flushed)))).toEqual(
      flushed,
    );
  });

  it.each([
    ['null', null],
    ['a string', 'x'],
    ['no campaign id', { baseVersion: 1, editSeq: 1 }],
    ['an empty campaign id', { campaignId: '', baseVersion: 1, editSeq: 1 }],
    ['a fractional base', { campaignId: 'c', baseVersion: 1.5, editSeq: 1 }],
    [
      'a negative edit counter',
      { campaignId: 'c', baseVersion: 1, editSeq: -1 },
    ],
    ['a non-numeric base', { campaignId: 'c', baseVersion: '1', editSeq: 1 }],
  ])('treats %s as absent, not repaired', (_name, value) => {
    expect(parsePendingWrite(value)).toBeNull();
  });

  it('drops a malformed flush but keeps the marker (less evidence, never more)', () => {
    expect(
      parsePendingWrite({ ...marker, flush: { baseVersion: 7, digest: '' } }),
    ).toEqual(marker);
  });
});

describe('pendingWritesEqual', () => {
  it('compares every field including flush evidence', () => {
    expect(pendingWritesEqual(null, null)).toBe(true);
    expect(pendingWritesEqual(marker, null)).toBe(false);
    expect(pendingWritesEqual(marker, { ...marker })).toBe(true);
    expect(pendingWritesEqual(marker, flushed)).toBe(false);
    expect(
      pendingWritesEqual(flushed, {
        ...flushed,
        flush: { ...flushed.flush!, digest: 'other' },
      }),
    ).toBe(false);
  });
});

describe('an ordinary save whose answer the document never read', () => {
  const save = { baseVersion: 7, editSeq: 3, digest: 'digest-of-our-save' };
  const digestOf = () => save.digest;

  it('is adopted when it landed, also when the flush of the same edit lost', () => {
    const lost = { ...flushed, save };
    expect(decide({ marker: lost, version: 8, digestOf }).decision).toEqual({
      kind: 'adopt-flushed',
    });
  });

  it('keeps an edit made after it', () => {
    const edited = { ...marker, editSeq: 4, save };
    expect(decide({ marker: edited, version: 8, digestOf }).decision).toEqual({
      kind: 'keep-local',
      viaFlush: true,
    });
  });

  it("is a conflict when the row is another writer's", () => {
    const other = decide({
      marker: { ...marker, save },
      version: 8,
      digestOf: () => 'another digest',
    });
    expect(other.decision.kind).toBe('conflict');
  });

  it('survives storage', () => {
    const stored = JSON.parse(JSON.stringify({ ...marker, save }));
    expect(parsePendingWrite(stored)).toEqual({ ...marker, save });
  });
});

describe('every unanswered write against the base', () => {
  const sent = (n: number) => ({
    baseVersion: 7,
    editSeq: 3,
    digest: `write-${n}`,
  });
  const afterWrites = (count: number, kind: 'save' | 'flush' = 'save') => {
    let claim: IPendingWrite | null = null;
    for (let n = 1; n <= count; n += 1) {
      claim = derivePendingWrite(source, claim, { [kind]: sent(n) }) ?? null;
    }
    return claim!;
  };

  it.each(['save', 'flush'] as const)(
    'recognises a %s that a later one replaced',
    (kind) => {
      const claim = afterWrites(3, kind);
      expect(claim.earlier).toEqual([sent(1), sent(2)]);
      for (const n of [1, 2, 3]) {
        const digestOf = jest.fn(() => `write-${n}`);
        expect(
          decide({ marker: claim, version: 8, digestOf }).decision,
        ).toEqual({ kind: 'adopt-flushed' });
        expect(digestOf).toHaveBeenCalledTimes(1);
      }
    },
  );

  it("is still a conflict for another writer's row or a later version", () => {
    const claim = afterWrites(3);
    expect(
      decide({ marker: claim, version: 8, digestOf: () => 'another' }).decision,
    ).toMatchObject({ kind: 'conflict' });
    expect(
      decide({ marker: claim, version: 9, digestOf: () => 'write-1' }).decision,
    ).toMatchObject({ kind: 'conflict' });
  });

  it('keeps it across later edits and drops it when the base moves', () => {
    const claim = afterWrites(3);
    expect(derivePendingWrite({ ...source, editSeq: 4 }, claim)).toEqual({
      ...claim,
      editSeq: 4,
    });
    expect(derivePendingWrite({ ...source, baseVersion: 8 }, claim)).toEqual({
      ...marker,
      baseVersion: 8,
    });
  });

  it('holds 32 replaced writes: the first 16 and the last 16', () => {
    const claim = afterWrites(100);
    const digests = claim.earlier!.map((write) => write.digest);
    expect(digests).toHaveLength(32);
    expect(digests[0]).toBe('write-1');
    expect(digests[15]).toBe('write-16');
    expect(digests[16]).toBe('write-84');
    expect(digests[31]).toBe('write-99');
    expect(claim.save).toEqual(sent(100));
  });

  it('survives storage, and counts in equality', () => {
    const claim = afterWrites(3);
    const stored = parsePendingWrite(JSON.parse(JSON.stringify(claim)));
    expect(stored).toEqual(claim);
    expect(pendingWritesEqual(claim, stored)).toBe(true);
    expect(pendingWritesEqual(claim, { ...claim, earlier: [sent(1)] })).toBe(
      false,
    );
  });

  it.each([
    ['not a list', 'x', marker],
    ['a list of nothing readable', [null, { baseVersion: 7 }], marker],
    [
      'a list with one readable write',
      [{ ...sent(1), digest: '' }, sent(2)],
      { ...marker, earlier: [sent(2)] },
    ],
  ])('drops what is malformed in %s', (_name, earlier, expected) => {
    expect(parsePendingWrite({ ...marker, earlier })).toStrictEqual(expected);
  });
});

describe('edits made before the first server answer', () => {
  const first = { baseVersion: 0, editSeq: 2, digest: FLUSH_DIGEST };
  const pending = { ...marker, baseVersion: 0, save: first };
  const opening = { marker: pending, cachedInstanceId: null, version: 1 };

  it('can recover only the exact first save, without a prior server key', () => {
    expect(decide(opening).decision).toEqual({
      kind: 'keep-local',
      viaFlush: true,
    });
  });

  it.each([
    { digestOf: () => 'not-this-write' },
    { version: 2 },
    { instanceId: null },
    { version: 0 },
    { cachedInstanceId: 'other-host' },
    { marker: { ...pending, save: undefined } },
    { marker: { ...pending, baseVersion: 7 } },
  ])('holds the copy when a first save cannot be proved (%#)', (change) => {
    expect(decide({ ...opening, ...change }).decision).toMatchObject({
      kind: 'conflict',
    });
  });

  it('keeps the first request beside further edits and requests at base zero', () => {
    const unsaved = { ...source, baseVersion: 0 };
    const claim = derivePendingWrite(unsaved, null, { save: first });
    expect(claim).toEqual(pending);
    const again = { ...first, editSeq: 4, digest: 'later' };
    expect(
      derivePendingWrite({ ...unsaved, editSeq: 4 }, claim!, { save: again }),
    ).toEqual({ ...pending, editSeq: 4, save: again, earlier: [first] });
  });

  it('does not reclassify the first edit on a cached campaign as a new creation', () => {
    expect(
      derivePendingWrite(
        { ...source, baseVersion: 0, cachedBaseVersion: 7 },
        null,
        { save: first },
      ),
    ).toEqual(marker);
  });
});
