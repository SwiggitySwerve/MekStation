/**
 * The pending-write marker and the decision a reloaded document makes with it.
 *
 * A campaign edit only reaches the server after a 2 s debounce, and the
 * discard-time keepalive flush is best effort: a crash, a power loss, an
 * offline PUT, or a request the browser drops all leave the same state - a
 * browser copy that is NEWER than the server's, with `dirty` gone because
 * `dirty` is a fact about the document, not about the copy. Without more
 * evidence the load path saw a copy whose cache key equals the server's and
 * stamped it `saved`, or saw a diverged key and replaced the copy whole. Both
 * lose the edit silently.
 *
 * The marker is that evidence. It is written in the same task as the edit,
 * persisted WITH the copy it describes, and cleared only when the copy is
 * acknowledged. "Newer" is decided on the server row `version` against the
 * marker's `baseVersion`, never on a timestamp: a clock is never read, so
 * skewed clocks and several tabs cannot reorder anything.
 *
 * Pure on purpose. It reads no store, no clock and no network; the caller
 * supplies every fact and applies the verdict.
 */

/** What a write of ours sent: evidence, never an acknowledgement. */
export interface ISentWrite {
  /** The compare-and-swap token it was written against. */
  readonly baseVersion: number;
  /** The edit counter when it was sent. */
  readonly editSeq: number;
  /** Digest of the envelope it carried (`sentEnvelopeDigest`). */
  readonly digest: string;
}

/** The unsaved-edit claim a copy carries until a save acknowledges it. */
export interface IPendingWrite {
  readonly campaignId: string;
  /** The server row version the local edits were built on. */
  readonly baseVersion: number;
  /** The edit counter of this copy, which can precede a later attempted trade. */
  readonly editSeq: number;
  /** The last discard-time flush. */
  readonly flush?: ISentWrite;
  /**
   * The last ordinary save. A document that closes before it reads the answer
   * would otherwise take its own save for another writer's.
   */
  readonly save?: ISentWrite;
  /**
   * Writes against this base that a later one of their kind replaced above.
   * Each was sent, and any of them may be what the server row holds.
   */
  readonly earlier?: readonly ISentWrite[];
  /**
   * Only on a co-op host's copy, which has no other marker: another window left
   * it, the server has moved on, and the host has yet to choose between them.
   */
  readonly review?: true;
}

/**
 * The most replaced writes a marker holds: the first half and the last half.
 * A write no longer held can only be reported as a conflict.
 */
const EARLIER_WRITES_KEPT = 32;

/** The conflict reason a pending write that cannot be pushed reports. */
export const PENDING_WRITE_CONFLICT_REASON = 'local-edits-predate-server';

function isCounter(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function parseSentWrite(value: unknown): ISentWrite | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const sent = value as Partial<ISentWrite>;
  if (
    !isCounter(sent.baseVersion) ||
    !isCounter(sent.editSeq) ||
    typeof sent.digest !== 'string' ||
    sent.digest === ''
  ) {
    return undefined;
  }
  return {
    baseVersion: sent.baseVersion,
    editSeq: sent.editSeq,
    digest: sent.digest,
  };
}

/**
 * Validates a persisted marker. A malformed marker is ABSENT, never repaired
 * (a half-readable claim is not a weaker truth). A malformed `flush`, `save`
 * or `earlier` entry alone is dropped: with less evidence the decision can only
 * say "conflict", which is the safe direction.
 */
export function parsePendingWrite(value: unknown): IPendingWrite | null {
  if (typeof value !== 'object' || value === null) return null;
  const marker = value as Partial<IPendingWrite>;
  if (
    typeof marker.campaignId !== 'string' ||
    marker.campaignId === '' ||
    !isCounter(marker.baseVersion) ||
    !isCounter(marker.editSeq)
  ) {
    return null;
  }
  const flush = parseSentWrite(marker.flush);
  const save = parseSentWrite(marker.save);
  const earlier = (Array.isArray(marker.earlier) ? marker.earlier : [])
    .map(parseSentWrite)
    .filter((sent): sent is ISentWrite => sent !== undefined);
  return {
    campaignId: marker.campaignId,
    baseVersion: marker.baseVersion,
    editSeq: marker.editSeq,
    ...(flush ? { flush } : {}),
    ...(save ? { save } : {}),
    ...(earlier.length > 0 ? { earlier } : {}),
    ...(marker.review === true ? { review: true as const } : {}),
  };
}

function sentWritesEqual(a?: ISentWrite, b?: ISentWrite): boolean {
  return (
    a?.baseVersion === b?.baseVersion &&
    a?.editSeq === b?.editSeq &&
    a?.digest === b?.digest
  );
}

export function pendingWritesEqual(
  a: IPendingWrite | null,
  b: IPendingWrite | null,
): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.campaignId === b.campaignId &&
    a.baseVersion === b.baseVersion &&
    a.editSeq === b.editSeq &&
    a.review === b.review &&
    sentWritesEqual(a.flush, b.flush) &&
    sentWritesEqual(a.save, b.save) &&
    a.earlier?.length === b.earlier?.length &&
    (a.earlier ?? []).every((sent, i) => sentWritesEqual(sent, b.earlier?.[i]))
  );
}

/** The facts the marker is derived from; all read in the writer's own task. */
export interface IPendingWriteSource {
  readonly dirty: boolean;
  readonly campaignId: string | null;
  readonly baseVersion: number;
  /** Persisted copy base, used only for a first edit before any read completes. */
  readonly cachedBaseVersion?: number;
  readonly editSeq: number;
  readonly legacyUnadopted: boolean;
  readonly liveCampaignId: string | null;
  /** Host or guest: the session, not the PUT path, is that copy's writer. */
  readonly liveIsCoop: boolean;
}

/**
 * The marker for the current persistence state.
 *
 * - `null`: nothing is owed (clean), or this copy has no ordinary save to be
 *   behind on (co-op, unadopted legacy, another campaign's state).
 * - `undefined`: LEAVE the stored marker alone, always while a host's review is
 *   open: only a clean state of that campaign ends it. Also before the first
 *   read. Preserve
 *   an existing claim; a first edit without a claim may use the persisted cache
 *   base, but never manufacture a base when neither source exists.
 * - a marker otherwise. `flush`, `save` and `earlier` are kept only while they
 *   describe the same base: a base change means the row moved past them.
 */
export function derivePendingWrite(
  source: IPendingWriteSource,
  previous: IPendingWrite | null,
  sent: Pick<IPendingWrite, 'flush' | 'save'> = {},
): IPendingWrite | null | undefined {
  if (
    previous?.review &&
    previous.campaignId === source.liveCampaignId &&
    (source.dirty || source.campaignId !== previous.campaignId)
  )
    return undefined;
  if (!source.dirty) {
    // A wizard can reset the new page before it has read the stored campaign.
    // Its clean state says nothing about edits owed by that earlier copy.
    const unread =
      !source.liveIsCoop &&
      !source.legacyUnadopted &&
      previous !== null &&
      previous.campaignId === source.liveCampaignId &&
      previous.campaignId !== source.campaignId;
    return unread ? undefined : null;
  }
  const campaignId = source.campaignId ?? source.liveCampaignId;
  if (
    campaignId === null ||
    source.legacyUnadopted ||
    source.liveIsCoop ||
    (source.liveCampaignId !== null && source.liveCampaignId !== campaignId)
  ) {
    return null;
  }
  // An unread copy keeps its known base. Only an actual request to create
  // a new row can establish a base of zero, never a pre-load edit alone.
  const held = previous?.campaignId === campaignId ? previous : null;
  const creating =
    source.baseVersion === 0 &&
    source.cachedBaseVersion === undefined &&
    (!previous || held?.baseVersion === 0) &&
    (sent.save?.baseVersion === 0 ||
      sent.flush?.baseVersion === 0 ||
      held?.save?.baseVersion === 0 ||
      held?.flush?.baseVersion === 0);
  if (source.baseVersion <= 0 && previous !== null && !creating)
    return undefined;
  const baseVersion =
    source.baseVersion > 0 || creating
      ? source.baseVersion
      : source.cachedBaseVersion;
  if (baseVersion === undefined || (baseVersion <= 0 && !creating))
    return undefined;
  return withWriteEvidence(
    { campaignId, baseVersion, editSeq: source.editSeq },
    held,
    sent,
  );
}

/** The same bounded history serves explicit saves, edits and closing flushes. */
export function withWriteEvidence(
  {
    campaignId,
    baseVersion,
    editSeq,
  }: Pick<IPendingWrite, 'campaignId' | 'baseVersion' | 'editSeq'>,
  previous: IPendingWrite | null,
  sent: Pick<IPendingWrite, 'save' | 'flush'>,
): IPendingWrite {
  const held = previous?.campaignId === campaignId ? previous : null;
  const atBase = (write?: ISentWrite) =>
    write?.baseVersion === baseVersion ? write : undefined;
  const flush = atBase(sent.flush) ?? atBase(held?.flush);
  const save = atBase(sent.save) ?? atBase(held?.save);
  const replaced = (['flush', 'save'] as const)
    .filter(
      (kind) =>
        atBase(sent[kind]) && !sentWritesEqual(sent[kind], held?.[kind]),
    )
    .map((kind) => held?.[kind]);
  let earlier = [...(held?.earlier ?? []), ...replaced].filter(
    (write): write is ISentWrite => write?.baseVersion === baseVersion,
  );
  if (earlier.length > EARLIER_WRITES_KEPT) {
    const half = EARLIER_WRITES_KEPT / 2;
    earlier = [...earlier.slice(0, half), ...earlier.slice(-half)];
  }
  return {
    campaignId,
    baseVersion,
    editSeq,
    ...(flush ? { flush } : {}),
    ...(save ? { save } : {}),
    ...(earlier.length > 0 ? { earlier } : {}),
  };
}

export type PendingWriteConflictCause =
  /** The copy cannot prove which server instance it was built on. */
  | 'instance-unproven'
  /** The local copy would omit or rewrite a payment the server already holds. */
  | 'ledger-diverged'
  /** Another writer, a rollback or a restore moved the row. */
  | 'version-moved';

export type PendingWriteDecision =
  /** Nothing is owed here: existing load behaviour. */
  | { readonly kind: 'none' }
  /** The server holds a write of ours and nothing newer exists locally. */
  | { readonly kind: 'adopt-flushed' }
  /**
   * Keep the local copy, mark it dirty at `record.version` and arm the
   * ordinary save. `viaFlush` when the row is a write of our own (flush or
   * save) and the copy may hold more than it.
   */
  | { readonly kind: 'keep-local'; readonly viaFlush: boolean }
  /** No push and no replace; the user chooses. */
  | {
      readonly kind: 'conflict';
      readonly cause: PendingWriteConflictCause;
      readonly localBaseVersion: number;
    };

export interface IPendingWriteDecisionInput {
  readonly marker: IPendingWrite | null;
  readonly liveCampaignId: string | null;
  readonly liveIsCoop: boolean;
  /** `cachedCampaignKey.instanceId`: the instance the copy was built on. */
  readonly cachedInstanceId: string | null;
  readonly record: {
    readonly campaignId: string;
    readonly version: number;
    readonly instanceId?: string | null;
  };
  /** Lazy: only a marker with evidence at the right version needs it. */
  readonly digestOf: () => string;
  /** An edit this document made before its first read landed. */
  readonly editedBeforeLoad: boolean;
  /** An earlier document may have edited before adopting a token, leaving
   * the old marker intact. Check the copy only after proving our own write. */
  readonly localCopyMatchesFlush: () => boolean;
  /** Lazy: only check the stored payment history before keeping unsaved edits. */
  readonly localLedgerMatches: () => boolean;
}

function sentWrites(marker: IPendingWrite): ISentWrite[] {
  return [marker.flush, marker.save, ...(marker.earlier ?? [])].filter(
    (sent): sent is ISentWrite => sent !== undefined,
  );
}

/** A restored copy can predate a delivery that is still on its way to the
 * server. New edits must follow even that delivery's last attempt. */
export function lastEditSeq(marker: IPendingWrite): number {
  return sentWrites(marker).reduce(
    (last, sent) => Math.max(last, sent.editSeq),
    marker.editSeq,
  );
}

/** The write of ours that a server row at `version` is. Digests it only once. */
export function landedWrite(
  marker: IPendingWrite,
  version: number,
  digestOf: () => string,
): ISentWrite | undefined {
  // Only a write one version behind the row can be it.
  const possible = sentWrites(marker).filter(
    (sent) => version === sent.baseVersion + 1,
  );
  const digest = possible.length > 0 ? digestOf() : undefined;
  return possible.find((sent) => sent.digest === digest);
}

/** The section 3 decision table, in order. */
export function decidePendingWrite(
  input: IPendingWriteDecisionInput,
): PendingWriteDecision {
  const { marker, record } = input;
  if (
    marker === null ||
    marker.campaignId !== record.campaignId ||
    input.liveCampaignId !== marker.campaignId ||
    (input.liveIsCoop && !marker.review)
  ) {
    return { kind: 'none' };
  }
  if (marker.review) {
    return {
      kind: 'conflict',
      cause: 'version-moved',
      localBaseVersion: marker.baseVersion,
    };
  }
  // A creation has no server key yet. Only the first row with the exact
  // request digest below can establish that key. All other writes must
  // prove the same instance before their versions mean anything.
  const firstRow =
    marker.baseVersion === 0 &&
    input.cachedInstanceId === null &&
    !!record.instanceId &&
    record.version === 1;
  if (
    !firstRow &&
    (input.cachedInstanceId === null ||
      input.cachedInstanceId !== (record.instanceId ?? null))
  ) {
    return {
      kind: 'conflict',
      cause: 'instance-unproven',
      localBaseVersion: marker.baseVersion,
    };
  }
  const landed = landedWrite(marker, record.version, input.digestOf);
  if (
    landed &&
    marker.editSeq === landed.editSeq &&
    !input.editedBeforeLoad &&
    input.localCopyMatchesFlush()
  ) {
    return { kind: 'adopt-flushed' };
  }
  if (landed || record.version === marker.baseVersion) {
    // A previous browser may have undone a trade after losing its answer,
    // even if it then adopted the version of the server's accepted trade.
    return input.localLedgerMatches()
      ? { kind: 'keep-local', viaFlush: landed !== undefined }
      : {
          kind: 'conflict',
          cause: 'ledger-diverged',
          localBaseVersion: marker.baseVersion,
        };
  }
  return {
    kind: 'conflict',
    cause: 'version-moved',
    localBaseVersion: marker.baseVersion,
  };
}
