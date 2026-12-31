/**
 * Per-viewer delivery sequence: one counter per viewer, incremented once
 * per frame sent to them, unrelated to the authority sequence.
 *
 * WHY IT IS ASSIGNED AT SEND TIME, not at filter time. A frame that the
 * publication boundary omits, or that fog withholds, never reaches the
 * viewer and never consumes one of their numbers — that is what makes
 * the sequence gapless for them. Conversely a send that FAILS does
 * consume its number, and that is deliberate: the resulting hole is a
 * true signal that something was lost, which is precisely the signal
 * the authority sequence could never give.
 */

import { logger } from '@/utils/logger';
import { generateUUID } from '@/utils/uuid';

/**
 * Per-viewer unacked-frame cap.
 *
 * A healthy client acks the contiguous applied head within a handful
 * of frames. 64 is large enough that a brief hitch or one phase-advance
 * burst never isolates anyone, and small enough that a stalled viewer
 * cannot keep being handed live facts. It is a count of unacked frames,
 * not bytes: `socket.bufferedAmount` stays 0 on match traffic, so it
 * is not this bound. Infinity would never isolate.
 */
export const MAX_VIEWER_UNACKED = 64;

export type ViewerDeliveryPersist = {
  (playerId: string, deliverySequence: number, authoritySequence: number): void;
  /** Run `work` and store the rows it persists in one write at its end. */
  readonly together?: <T>(work: () => T) => T;
};

export type ViewerDeliveryRecordSlot = {
  readonly playerId: string;
  readonly deliverySequence: number;
  readonly authoritySequence: number;
};

export class ViewerDeliveryCursors {
  /**
   * Per viewer, the AUTHORITY sequence behind each frame they were
   * sent, in delivery order. The index IS the delivery sequence.
   *
   * Kept so a resuming client can name where it got to using only its
   * own numbering - it has no authority sequence to quote, which is the
   * whole point - while the server can still find what it missed.
   */
  private readonly delivered = new Map<string, number[]>();

  /**
   * First delivery sequence of each authority sequence in a `delivered`
   * list. Lists only grow or are replaced, so a lookup adds the entries
   * appended since the last one, and a replaced list drops its index.
   */
  private readonly firstDelivery = new WeakMap<
    readonly number[],
    { indexed: number; readonly byAuthority: Map<number, number> }
  >();

  /** Highest contiguous applied delivery sequence this viewer acked. */
  private readonly lastAcked = new Map<string, number>();

  /**
   * Viewers who hit the unacked bound. Isolated independently: one
   * stalled consumer must not freeze anyone else. An ack that brings
   * unacked back under the cap allows a replay from
   * firstMissedAuthoritySequence, as a reconnect gets; `resume` clears
   * the isolation once that replay has numbered what was missed.
   */
  private readonly isolated = new Set<string>();

  /**
   * Earliest authority sequence refused during isolation. Assigning stops
   * at the bound, so the delivered list does not grow and a walk of it
   * would claim the viewer is current. Remembering the first refused
   * event is what makes firstMissed start at the gap, not the live head.
   */
  private readonly isolationResume = new Map<string, number>();

  /**
   * Viewers numbered from zero again. Their stored rows describe the earlier
   * stream, so nothing more is stored: after a restart they are sent the
   * whole stream anyway.
   */
  private readonly unsaved = new Set<string>();

  /**
   * Viewers whose earlier numbers a restart did not find again or cannot use;
   * `null` stands for all. They are numbered anew under the same stream name,
   * so a number one of their tabs comes back with may name another event now.
   */
  private readonly lostNumbers = new Set<string | null>();

  /** Names the numbering `startAgain` began for everyone. */
  private restartMark: string | undefined;

  constructor(private readonly persist?: ViewerDeliveryPersist) {}

  /**
   * Take this viewer's next delivery sequence, recording which
   * authority event it carried. Call once per frame actually sent.
   *
   * THE single writer. Persist is best-effort: a throw must not block
   * the send. The durable copy is a resume optimization, not authority
   * — a missing row falls back to a full replay; a wrong row would
   * shift every later cursor.
   */
  assign(playerId: string, authoritySequence: number | null): number {
    const list = this.delivered.get(playerId) ?? [];
    const authority = authoritySequence ?? -1;
    list.push(authority);
    this.delivered.set(playerId, list);
    const deliverySequence = list.length - 1;
    if (authority >= 0 && this.isolationResume.get(playerId) === authority) {
      this.isolationResume.delete(playerId);
    }
    if (this.unsaved.has(playerId) || this.restartMark !== undefined)
      return deliverySequence;
    try {
      this.persist?.(playerId, deliverySequence, authority);
    } catch (error) {
      logger.warn(
        '[ViewerDeliveryCursors] persist failed; a missing row falls back to a full replay, which is safer than a shifted cursor',
        error,
      );
    }
    return deliverySequence;
  }

  /**
   * Run synchronous `work` and store every row it assigns in one write
   * when it returns. If that write fails, none of them is stored.
   */
  assignTogether<T>(work: () => T): T {
    return this.persist?.together ? this.persist.together(work) : work();
  }

  /**
   * Replace in-memory records from durable rows. A player whose
   * delivery sequences are not 0..n-1 is skipped: a hole would shift
   * later cursors, so no record (full replay) is the safe answer, and
   * their numbers count as lost.
   */
  loadFromRecords(records: readonly ViewerDeliveryRecordSlot[]): void {
    const byPlayer = new Map<string, ViewerDeliveryRecordSlot[]>();
    for (const record of records) {
      const list = byPlayer.get(record.playerId) ?? [];
      list.push(record);
      byPlayer.set(record.playerId, list);
    }
    for (const [playerId, entries] of Array.from(byPlayer.entries())) {
      entries.sort((a, b) => a.deliverySequence - b.deliverySequence);
      if (!isContiguousFromZero(entries)) {
        this.loseNumbers(playerId);
        continue;
      }
      this.delivered.set(
        playerId,
        entries.map((entry) => entry.authoritySequence),
      );
    }
  }

  /** The earlier numbers of this viewer, or of everyone, are not known. */
  loseNumbers(playerId: string | null): void {
    this.lostNumbers.add(playerId);
  }

  /** Whether a number from before the restart cannot be trusted. */
  hasLostNumbers(playerId: string): boolean {
    return this.lostNumbers.has(playerId) || this.lostNumbers.has(null);
  }

  /**
   * The delivery index already issued for this authority sequence, or
   * null when this viewer has never been sent that event.
   *
   * Replay uses this to reuse a number rather than call `assign` again:
   * a second assign for an event already in the record is the same
   * double-numbering defect as #1406 (two sockets splitting one
   * viewer's stream).
   */
  deliverySequenceOf(
    playerId: string,
    authoritySequence: number,
  ): number | null {
    const list = this.delivered.get(playerId);
    if (list === undefined) return null;
    let index = this.firstDelivery.get(list);
    if (index === undefined) {
      index = { indexed: 0, byAuthority: new Map() };
      this.firstDelivery.set(list, index);
    }
    for (const authority of list.slice(index.indexed)) {
      if (!index.byAuthority.has(authority))
        index.byAuthority.set(authority, index.indexed);
      index.indexed += 1;
    }
    return index.byAuthority.get(authoritySequence) ?? null;
  }

  /**
   * Read from the earliest authority event still owed. A sealed declaration
   * can be delivered after its lock, so the first missing delivery alone
   * doesn't necessarily cover the rest of the viewer's missing events.
   */
  firstMissedAuthoritySequence(
    playerId: string,
    cursor: number,
  ): number | null {
    const list = this.delivered.get(playerId) ?? [];
    let first = this.isolationResume.get(playerId) ?? Infinity;
    for (let index = cursor + 1; index < list.length; index += 1) {
      const authority = list[index];
      if (authority !== undefined && authority >= 0)
        first = Math.min(first, authority);
    }
    return first === Infinity ? null : first;
  }

  /** Omit already received events inside that authority interval. Invalid
   * or unknown cursors never suppress part of a full resynchronization. */
  heldThrough(
    playerId: string,
    cursor: number,
  ): ReadonlySet<number> | undefined {
    const list = this.delivered.get(playerId);
    if (!list || cursor < 0 || cursor >= list.length) return undefined;
    return new Set(list.slice(0, cursor + 1));
  }

  /**
   * Frames handed to this viewer that they have not acked.
   *
   * `issued - 1 - lastAcked` is the open window once a receipt exists
   * (delivery sequences are 0-based). Never-acked means the whole
   * issued list is still outstanding — that is how a silent client
   * trips the bound.
   */
  unacked(playerId: string): number {
    const issued = this.issued(playerId);
    const acked = this.lastAcked.get(playerId);
    if (acked === undefined) return issued;
    const pending = issued - 1 - acked;
    return pending > 0 ? pending : 0;
  }

  /** True from the first refusal until `resume`: no live event gets a number. */
  isIsolated(playerId: string): boolean {
    return this.isolated.has(playerId);
  }

  /** Whether an isolated viewer has confirmed enough to be sent the rest. */
  mayResume(playerId: string): boolean {
    return (
      this.isolated.has(playerId) && this.unacked(playerId) < MAX_VIEWER_UNACKED
    );
  }

  /**
   * End the isolation. Call after the replay of the missed events: a live
   * event numbered earlier would come before them in the viewer's stream.
   */
  resume(playerId: string): void {
    this.isolated.delete(playerId);
  }

  /**
   * Whether this viewer may be assigned one more live frame. THE place
   * the unacked bound is applied.
   *
   * A viewer already isolated is refused so issued stops growing. A
   * viewer whose unacked window just reached the cap is isolated and
   * refused from now on. The refused authority is remembered so a later
   * ack resumes from firstMissed, not from the live head. Other viewers
   * are not touched.
   */
  admit(playerId: string, authoritySequence: number | null): boolean {
    if (this.isolated.has(playerId)) {
      this.rememberIsolationResume(playerId, authoritySequence);
      return false;
    }
    if (this.unacked(playerId) >= MAX_VIEWER_UNACKED) {
      this.isolated.add(playerId);
      this.rememberIsolationResume(playerId, authoritySequence);
      return false;
    }
    return true;
  }

  /**
   * Record the contiguous applied receipt. Monotonic: a stale ack is a
   * no-op. It does not end an isolation, see `mayResume`.
   */
  acknowledge(playerId: string, deliverySequence: number): void {
    const previous = this.lastAcked.get(playerId);
    if (previous !== undefined && deliverySequence < previous) return;
    this.lastAcked.set(playerId, deliverySequence);
  }

  /**
   * Number every viewer from zero, whatever is stored for them. The mark is
   * new for each restart, so a tab that counts by an earlier numbering is
   * sent the whole stream. Nothing is stored: the rows of the earlier
   * numbering stay, and the next restart starts again too.
   */
  startAgain(): void {
    this.discardAll();
    this.restartMark = generateUUID();
  }

  /** The mark of the numbering `startAgain` began, if it is still in use. */
  numberingMark(): string | undefined {
    return this.restartMark;
  }

  /** How many frames this viewer has been sent. Test/observability. */
  issued(playerId: string): number {
    return (this.delivered.get(playerId) ?? []).length;
  }

  /**
   * Drop a viewer's counter.
   *
   * NOT called on disconnect: a reconnecting participant must not have
   * their stream renumbered from zero, or their cursor would point into
   * a different stream than the one they resume against. Called when
   * they are given another stream, sent whole from its start.
   */
  forget(playerId: string): void {
    this.unsaved.add(playerId);
    this.delivered.delete(playerId);
    this.lastAcked.delete(playerId);
    this.isolated.delete(playerId);
    this.isolationResume.delete(playerId);
  }

  private rememberIsolationResume(
    playerId: string,
    authoritySequence: number | null,
  ): void {
    if (authoritySequence === null || authoritySequence < 0) return;
    const earliest = this.isolationResume.get(playerId);
    if (earliest === undefined || authoritySequence < earliest) {
      this.isolationResume.set(playerId, authoritySequence);
    }
  }

  /**
   * Drop every viewer's counter. A rewind makes the old stream a
   * different history: resuming those numbers would replay superseded
   * frames, including hidden facts the new head no longer holds.
   */
  discardAll(): void {
    this.restartMark = undefined;
    this.lostNumbers.clear();
    this.unsaved.clear();
    this.delivered.clear();
    this.lastAcked.clear();
    this.isolated.clear();
    this.isolationResume.clear();
  }
}

function isContiguousFromZero(
  entries: readonly ViewerDeliveryRecordSlot[],
): boolean {
  if (entries.length === 0) return false;
  for (const [index, entry] of entries.entries()) {
    if (entry.deliverySequence !== index) return false;
  }
  return true;
}
