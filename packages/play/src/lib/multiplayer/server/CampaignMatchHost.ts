/**
 * CampaignMatchHost — the campaign-tier server-authoritative host.
 *
 * The campaign analogue of `ServerMatchHost`. Where `ServerMatchHost`
 * owns one match's authoritative `GameSession` and arbitrates combat
 * intents, `CampaignMatchHost` owns one campaign's authoritative ledger
 * state and arbitrates campaign intents — hiring, contracts, spends,
 * salvage, day advancement.
 *
 * It runs the exact `intent → validate → commit → broadcast` loop:
 *
 *   1. reject if the session is closed,
 *   2. reject if the intent is malformed (zod parse),
 *   3. validate the intent against current authoritative state
 *      (balance / standing / salvage — `validateCampaignIntent`),
 *   4. on success, apply the mutation to authoritative state and derive
 *      the resulting `ICampaignEvent`(s),
 *   5. append each event to the campaign event log (transactional,
 *      ascending gap-free sequence),
 *   6. broadcast each event to all connected clients.
 *
 * A rejected intent mutates nothing and returns a typed
 * rejection (`code: 'INVALID_CAMPAIGN_INTENT'`); the
 * connection stays open so the guest can correct and retry — the same
 * contract `ServerMatchHostIntent` uses for combat.
 *
 * The host is the SINGLE WRITER of its process. Another server process on the
 * same database can still write to the log, so every commit names the position
 * this state was built from and is refused when the log has moved on. The host
 * then takes over and publishes what it missed. Host-initiated events (a
 * host clicking "advance day") and guest-intent-derived events both go
 * through the one `commitEvents` path, so the log is always totally ordered
 * with no gaps — the `IMatchStore` transactional-append guarantee, reused
 * for the campaign tier (risk mitigation).
 */

import type {
  CampaignRosterChangeKind,
  ICampaignHostBatchDoors,
  ICampaignRosterUnitChange,
} from '@/lib/multiplayer/server/campaignHostDoors';
import type { ICampaignIntentCommandIdentity } from '@/lib/multiplayer/server/campaignIntentIdentity';
import type {
  ICampaignIntentContext,
  UnsequencedCampaignEvent,
} from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  CampaignHostCommand,
  CampaignIntentResult,
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { ICoopBattleConsequences } from '@/types/campaign/CoopBattleConsequences';

import {
  applyCampaignEvent,
  replayCampaignEvents,
} from '@/lib/campaign/sync/applyCampaignEvent';
import { CampaignEventLog } from '@/lib/campaign/sync/campaignEventLog';
import { computeCampaignStateDigest } from '@/lib/campaign/sync/campaignStateDigest';
import {
  CampaignProjectionDivergenceError,
  type ICampaignEventStore,
} from '@/lib/campaign/sync/ICampaignEventStore';
import { replayCommittedIntent } from '@/lib/multiplayer/server/campaignIntentIdentity';
import { CampaignSavedThrough } from '@/lib/multiplayer/server/campaignSavedThrough';
import { logger } from '@/utils/logger';

import type {
  CampaignCommitOutcome,
  ICampaignBatchCommitHost,
} from './campaignHostBatchCommit';

import {
  commitCampaignEventBatch,
  throwCommitFailure,
} from './campaignHostBatchCommit';
import {
  chooseMissionForceLocked,
  type ICampaignMatchHostLockedContext,
  announceMissionLaunchedLocked,
  applyHostIntentLocked,
  applyRosterUnitChangeLocked,
  creditSalvagePoolLocked,
  openLocked,
  resultOfDoor,
  type MissionForceResult,
} from './CampaignMatchHost.doors';
import {
  commitCampaignOutcomeConsequences,
  type CampaignOutcomeConsequenceResult,
} from './CampaignMatchHostOutcomeInbox';

/**
 * A connected campaign-sync client. The host broadcasts every committed
 * campaign event to each subscriber. The WebSocket upgrade handler
 * registers one subscriber per socket; tests register a buffer.
 */
export type CampaignEventSubscriber = (event: ICampaignEvent) => void;

/** Called with events this host did not commit itself; see `onTakeOver`. */
type TakeOverListener = (events: readonly ICampaignEvent[]) => void;

/** Events of a failed save or another writer in the log, which nobody has heard. */
interface IUnheardEvents {
  /** The sequence of the first one. */
  readonly from: number;
  /** A receipt already witnessed this many events, even if a later read is short. */
  readonly minimum?: number;
  /** Another writer's, so this host's state still stands up to `from`. */
  readonly foreign?: true;
  /** The save returned, so whoever ran it has verified them. */
  readonly verified: boolean;
  /** Retries the host has started by itself. */
  retries: number;
  /** Reads that contradicted the recorded digest. */
  mismatches: number;
}

/** What a read of the log gives a host. */
interface ILogRead {
  readonly state: ICampaignAuthoritativeState;
  /** The sequence after the last event the state surely includes. */
  readonly sequence: number;
  /** What to publish. */
  readonly events: readonly ICampaignEvent[];
}

/** The host's own retries: the first after this, each later one after twice as long. */
export const REREAD_FIRST_MS = 250;
export const REREAD_MAX_MS = 30_000;
/** A log that contradicts its digest this often is wrong, not badly read. */
const REREAD_MISMATCH_LIMIT = 5;

/** Construction input for a `CampaignMatchHost`. */
export interface ICampaignMatchHostOptions {
  /** Campaign id this host owns. */
  readonly campaignId: string;
  /** The host player's id — stamped as `authorPlayerId` on host events. */
  readonly hostPlayerId: string;
  /** The campaign event log store the host appends to. */
  readonly eventStore: ICampaignEventStore;
  /**
   * The campaign's starting authoritative state. The host commits a
   * `CampaignSnapshotPublished` baseline from this on `open`, so the
   * log always begins with a replayable baseline.
   */
  readonly initialState: ICampaignAuthoritativeState;
  /**
   * The authority's market reader (K14b). Absent means this host holds no
   * market, and every `HireOffer` is refused `offer-source-unavailable`.
   */
  readonly intentContext?: ICampaignIntentContext;
  /**
   * Whether the campaign is journal-native, so every committed command
   * rewrites its saved row. Read per question, because a cutover can
   * change it. Absent means snapshot authority.
   */
  readonly isJournalNative?: () => boolean;
}

export class CampaignMatchHost {
  public readonly campaignId: string;
  private readonly hostPlayerId: string;
  private readonly log: CampaignEventLog;
  private readonly eventStore: ICampaignEventStore;
  /** The market reader this host validates a `HireOffer` with, if any. */
  public readonly intentContext: ICampaignIntentContext | undefined;
  /** The host's authoritative campaign state — the single source of truth. */
  private state: ICampaignAuthoritativeState;
  /** The sequence after the last event `state` includes; 0 for the seed. */
  private stateSequence = 0;
  private readonly subscribers = new Set<CampaignEventSubscriber>();
  private readonly takeOverListeners = new Set<TakeOverListener>();
  private closed = false;
  /** True once `open` has committed the baseline snapshot. */
  private opened = false;
  /**
   * True after a committed batch's applied digest diverged from its
   * expected digest. The projection was rebuilt from the journal;
   * the flag is diagnostic — it records that a divergence occurred.
   */
  private divergenceDetected = false;
  /**
   * True while the log may hold a commit this state does not. No door works
   * on such a state: the next one reads the log again first, or fails.
   */
  private stateIsStale = false;
  /** What to publish once the log can be read again and proves it. */
  private unheard: IUnheardEvents | null = null;
  private rereadTimer: ReturnType<typeof setTimeout> | null = null;
  /** Who waits for the end of `unheard`; see `onceCaughtUp`. */
  private readonly catchUps = new Set<(caughtUp: boolean) => void>();
  /**
   * The single-writer lock, as a promise chain.
   *
   * `commitEventsAsBatch` claims the next sequence across an `await`, and
   * validation reads `this.state` before it, so two doors in flight
   * resolve the same base AND validate against the same pre-state. The
   * comment at the collision throw already called this host a single
   * writer; this is where that stops being an assumption.
   *
   * A chain rather than an explicit queue because there is no priority or
   * cancellation to express - the same idiom the persistence store uses
   * to serialize its writes.
   */
  private commitChain: Promise<unknown> = Promise.resolve();
  /**
   * Depth of the held lock. Only doors take it; `commitEvents` asserts on
   * it. A lock reachable without being held is a lock with a hole, and
   * the assert is what makes the single-writer claim enforced rather than
   * remembered.
   */
  private lockDepth = 0;
  /** Doors running or waiting for the lock. */
  private openDoors = 0;
  /** The log revision the campaign's saved row includes (2.3.61). */
  private readonly savedThrough: CampaignSavedThrough;

  constructor(options: ICampaignMatchHostOptions) {
    this.campaignId = options.campaignId;
    this.hostPlayerId = options.hostPlayerId;
    this.eventStore = options.eventStore;
    this.intentContext = options.intentContext;
    this.log = new CampaignEventLog(options.campaignId, options.eventStore);
    this.state = options.initialState;
    this.savedThrough = new CampaignSavedThrough(options.isJournalNative);
  }

  /** Diagnostic: whether a projection divergence has ever been detected. */
  hasDetectedDivergence = (): boolean => {
    return this.divergenceDetected;
  };

  /**
   * Run one door's whole critical section - validate AND commit - with
   * nothing else from this host interleaved.
   *
   * The SPAN matters more than the lock. A mutex around the commit alone
   * fixes the sequence numbering and leaves the ledger race untouched,
   * because two intents validated against the same pre-state are both
   * approved before either of them appends.
   *
   * The chain is rejection-proof: a door that throws must not wedge every
   * later door behind a permanently rejected promise.
   */
  /**
   * Run a MULTI-DOOR body as one critical section.
   *
   * A post-battle reconcile is three doors describing one battle. Walked
   * through the public doors it is three critical sections with two gaps,
   * and a racing writer lands in a gap: a mirror observed the payout
   * applied and the salvage missing. The body is handed the UNLOCKED
   * bodies rather than the public doors - see `campaignHostDoors` for
   * why a re-entrant depth counter would be a hole, not a fix.
   *
   * The host catches up with its log first, so what the body asks before it
   * commits (a seat, a pause, the balance) is asked about the current state.
   */
  runBatchExclusive = <T>(
    work: (doors: ICampaignHostBatchDoors) => Promise<T>,
  ): Promise<T> =>
    this.runExclusive(async () => {
      await this.catchUp();
      return work(this.batchDoors());
    });

  /**
   * Run `work` in the same queue without reading the log, so that a log which
   * cannot be read or proved does not stop it. `work` gets no doors and must
   * not judge anything by `getState`.
   */
  runWithoutLog = <T>(work: () => Promise<T>): Promise<T> => this.enqueue(work);

  private batchDoors(): ICampaignHostBatchDoors {
    const ctx = this.doorContext();
    // The body has asked its guards by now. An order another writer adds
    // after that is not taken over here: the append then loses the race.
    const guarded: ICampaignMatchHostLockedContext = {
      ...ctx,
      catchUp: async (receipt) => {
        if (receipt) await ctx.catchUp(receipt);
      },
    };
    return {
      applyHostIntent: async (intent) =>
        resultOfDoor(await applyHostIntentLocked(guarded, intent)),
      creditSalvagePool: (value) => creditSalvagePoolLocked(ctx, value),
      applyRosterUnitChange: (campaignId, change, unit) =>
        applyRosterUnitChangeLocked(ctx, campaignId, change, unit),
    };
  }

  private doorContext(): ICampaignMatchHostLockedContext {
    return {
      campaignId: this.campaignId,
      hostPlayerId: this.hostPlayerId,
      eventStore: this.eventStore,
      intentContext: this.intentContext,
      isOpened: () => this.opened,
      isClosed: () => this.closed,
      recoverExistingState: async () => {
        const { state, sequence } = await this.readLog();
        this.state = state;
        this.stateSequence = sequence;
      },
      catchUp: this.catchUp,
      markOpened: () => {
        this.opened = true;
      },
      readState: () => this.state,
      nextSequence: () => this.log.nextSequence(),
      commitEvents: (events, identity) => this.commitEvents(events, identity),
    };
  }

  private runExclusive<T>(work: () => Promise<T>): Promise<T> {
    return this.enqueue(() =>
      this.stateIsStale && !this.closed
        ? this.rereadState().then(work)
        : work(),
    );
  }

  /** The lock alone. */
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const queued = this.commitChain.then(() => {
      this.lockDepth += 1;
      return work().finally(() => {
        this.lockDepth -= 1;
      });
    });
    this.openDoors += 1;
    this.commitChain = queued
      .catch(() => undefined)
      .finally(() => {
        this.openDoors -= 1;
      });
    return queued;
  }

  /**
   * The state of the whole log, with nothing to publish. The position is read
   * first: an event that lands in between is read again later, never passed over.
   */
  private async readLog(): Promise<ILogRead> {
    const sequence = await this.log.nextSequence();
    return { state: await this.log.reconstructState(), sequence, events: [] };
  }

  /**
   * Take over what another writer added to the log since this state, and
   * publish it once proved. Costs one read of the head when nothing was added.
   * A receipt already answers the caller. A short read must still be retried,
   * but cannot turn that answer into a refusal. Only under the lock.
   */
  private catchUp: ICampaignBatchCommitHost['catchUp'] = async (receipt) => {
    if (this.closed) return;
    const minimum =
      receipt &&
      ('events' in receipt
        ? (receipt.events.at(-1)?.sequence ?? -1) + 1
        : receipt.lastStreamRevision);
    if (minimum !== undefined) {
      if (minimum <= this.stateSequence) return;
    } else if (
      (await this.log.nextSequence()) === this.stateSequence ||
      this.closed
    ) {
      return;
    }
    this.stateIsStale = true;
    this.unheard ??= {
      from: this.stateSequence,
      minimum,
      foreign: true,
      verified: false,
      retries: 0,
      mismatches: 0,
    };
    // rereadState arms the retry and keeps new commands behind it on failure.
    if (receipt) await this.rereadState().catch(() => undefined);
    else await this.rereadState();
  };

  /**
   * Take over what another writer saved while no door runs here. Reads only
   * the head when there is nothing. A door catches up by itself and a failed
   * read has its own retry, so both are left alone.
   */
  followLog = async (): Promise<void> => {
    if (this.closed || this.stateIsStale || this.isWorking()) return;
    if ((await this.log.nextSequence()) > this.stateSequence)
      await this.runExclusive(this.catchUp);
  };

  /**
   * Take the state from the log, and publish what a failed save left there
   * once it is proved. A throw leaves the state stale; with events unheard it
   * also starts the host's own retry.
   */
  private async rereadState(): Promise<void> {
    const { unheard } = this;
    let read: ILogRead;
    try {
      read = await (unheard ? this.readUnheard(unheard) : this.readLog());
      this.announceTakeOver(read.events);
    } catch (error) {
      if (unheard) this.rereadLater(unheard, error);
      throw error;
    }
    if (this.closed) return;
    this.state = read.state;
    this.stateSequence = read.sequence;
    this.stateIsStale = false;
    // Before publishing: a listener that throws must not bring them back.
    this.forgetUnheard();
    try {
      this.publishAll(read.events);
    } catch (error) {
      // Not the fault of whoever holds the lock now.
      logger.error(
        `[campaign-host] a listener failed campaignId=${this.campaignId}`,
        error,
      );
    }
    this.endCatchUps(true);
  }

  /**
   * The log's events from `from` on and the state after them. The whole log
   * is replayed for it, unless they are another writer's: those are folded
   * onto this host's state, until that once contradicts a digest. Throws for
   * a log read back short of its head, and for one that does not replay to a
   * digest recorded in it. A store with digests must prove the final event
   * before the host can adopt the state. Older stores can only replay it.
   */
  private async readUnheard({
    from,
    minimum = from,
    foreign,
    verified,
    mismatches,
  }: IUnheardEvents): Promise<ILogRead> {
    const start = foreign && mismatches === 0 ? from : 0;
    const head = await this.log.nextSequence();
    const log = await this.log.getCampaignEvents(start);
    if (
      start + log.length < Math.max(from, head, minimum) ||
      log.some((event, index) => event.sequence !== start + index)
    ) {
      throw new Error('The campaign log was not read back whole');
    }
    const events = log.slice(from - start);
    let state =
      // From 0 the state here is only the seed, which is not in the log.
      start > 0
        ? this.state
        : replayCampaignEvents(this.campaignId, log.slice(0, from));
    let proved = true;
    for (const event of events) {
      state = applyCampaignEvent(state, event);
      if (verified) continue;
      const recorded =
        (await this.eventStore.getRecordedStateDigest?.(
          this.campaignId,
          event.sequence,
        )) ?? null;
      proved = recorded !== null;
      if (recorded === null) continue;
      const applied = computeCampaignStateDigest(state);
      if (applied !== recorded) {
        throw new CampaignProjectionDivergenceError(
          this.campaignId,
          recorded,
          applied,
        );
      }
    }
    if (!proved) {
      // A short head and a short log can agree in the middle of one command.
      // Keep the old state and retry until we can prove the whole command.
      if (this.eventStore.getRecordedStateDigest) {
        throw new Error('The final campaign event could not be verified');
      }
      logger.warn(
        `[campaign-host] unproved events not published campaignId=${this.campaignId} from=${from}`,
      );
    }
    return {
      state,
      sequence: start + log.length,
      events: proved ? events : [],
    };
  }

  /**
   * Read the log again after a while, unless the host is closed or the log
   * keeps contradicting its digest. Every door still tries once by itself.
   */
  private rereadLater(unheard: IUnheardEvents, error: unknown): void {
    if (this.closed) return;
    if (error instanceof CampaignProjectionDivergenceError) {
      unheard.mismatches += 1;
      if (unheard.mismatches === REREAD_MISMATCH_LIMIT) {
        logger.error(
          `[campaign-host] the log contradicts its digest, no orders taken campaignId=${this.campaignId}`,
          error,
        );
        this.endCatchUps(false);
      }
      if (unheard.mismatches >= REREAD_MISMATCH_LIMIT) return;
    }
    if (this.rereadTimer !== null) return;
    const timer = setTimeout(
      () => {
        this.rereadTimer = null;
        // Taking the lock reads the log. A failure has set the next timer.
        this.runExclusive(async () => undefined).catch(() => undefined);
      },
      Math.min(REREAD_FIRST_MS * 2 ** unheard.retries, REREAD_MAX_MS),
    );
    // Node only: a browser's timer is a number.
    (timer as Partial<NodeJS.Timeout>).unref?.();
    this.rereadTimer = timer;
    unheard.retries += 1;
  }

  private forgetUnheard(): void {
    this.unheard = null;
    if (this.rereadTimer !== null) clearTimeout(this.rereadTimer);
    this.rereadTimer = null;
  }

  private endCatchUps(caughtUp: boolean): void {
    const waiting = Array.from(this.catchUps);
    this.catchUps.clear();
    waiting.forEach((listener) => listener(caughtUp));
  }

  /**
   * Whether a failed save may have left events in the log that the host has
   * not read back yet. Until it has, no door works.
   */
  isCatchingUp = (): boolean => this.unheard !== null;

  /**
   * Calls `listener` once: true when the host has read its log again and
   * published what it proved, false when it stops trying by itself. `close`
   * drops it. Returns the way to take it back, or null when the host is not
   * trying (any more), so that nothing would ever call it.
   */
  onceCaughtUp = (
    listener: (caughtUp: boolean) => void,
  ): (() => void) | null => {
    if (
      this.closed ||
      !this.unheard ||
      this.unheard.mismatches >= REREAD_MISMATCH_LIMIT
    )
      return null;
    this.catchUps.add(listener);
    return () => {
      this.catchUps.delete(listener);
    };
  };

  // Lifecycle

  /**
   * Open the shared campaign: commit a `CampaignSnapshotPublished`
   * baseline as sequence 0 so the log always opens with a replayable
   * whole-state event. Idempotent — calling `open` twice is a no-op.
   *
   * `CampaignSyncSession` calls this when a host opens a campaign for
   * co-op; it then issues the room code.
   */
  open = async (): Promise<void> =>
    this.runExclusive(async () => {
      await openLocked(this.doorContext());
      this.savedThrough.noteOpened(await this.headRevision());
    });

  /**
   * Close the campaign session. Idempotent. After close, every intent
   * is rejected with `reason: 'session-closed'` and no event commits —
   * the host-disconnect "session pauses, mirror frozen" contract.
   */
  close = (): void => {
    this.closed = true;
    this.subscribers.clear();
    this.catchUps.clear();
    this.takeOverListeners.clear();
    this.forgetUnheard();
  };

  /** Whether a door is running or waiting for the lock. */
  isWorking = (): boolean => this.openDoors > 0;

  /**
   * Resolves once no door runs or waits, those asked for meanwhile included.
   * `close` does not stop the door that is running, which can still write to
   * the log; whoever opens the next host waits for this first. Takes no lock,
   * so a door that waits for its caller waits for ever.
   */
  whenIdle = async (): Promise<void> => {
    while (this.isWorking()) await this.commitChain;
  };

  /** Whether `close` has run. */
  isClosed = (): boolean => {
    return this.closed;
  };

  // Subscriptions

  /**
   * Register a subscriber for committed campaign events. Returns an
   * unsubscribe function. The campaign analogue of `attachSocket` —
   * `CampaignSyncSession` wires one subscriber per connected client.
   */
  subscribe = (subscriber: CampaignEventSubscriber): (() => void) => {
    this.subscribers.add(subscriber);
    return () => {
      this.subscribers.delete(subscriber);
    };
  };

  /**
   * Hear of events another writer saved, before this host takes them over and
   * any subscriber hears them. Called under the lock. A throw leaves them all
   * in the log for the next read. Until `close`.
   */
  onTakeOver = (listener: TakeOverListener): void => {
    this.takeOverListeners.add(listener);
  };

  private announceTakeOver(events: readonly ICampaignEvent[]): void {
    if (events.length === 0) return;
    this.takeOverListeners.forEach((listener) => listener(events));
  }

  // Authoritative state access

  /**
   * The host's current authoritative campaign state. A defensive copy
   * is unnecessary because `ICampaignAuthoritativeState` is treated as
   * immutable everywhere — the host only ever replaces it wholesale.
   */
  getState = (): ICampaignAuthoritativeState => {
    return this.state;
  };

  getHostPlayerId = (): string => {
    return this.hostPlayerId;
  };

  hasCombatOutcomeInbox = (): boolean =>
    this.eventStore.appendCombatOutcomeBatch !== undefined;

  /**
   * Commit one terminal combat outcome's campaign consequences through the
   * durable inbox. A duplicate returns its prior receipt path without
   * touching projection or fan-out; a different version is a typed conflict.
   * `refused` is asked once under the lock about an outcome not accepted yet.
   */
  commitCombatOutcomeConsequences = async (
    consequences: ICoopBattleConsequences,
    refused?: () => boolean,
  ): Promise<CampaignOutcomeConsequenceResult> =>
    // FINDING #77: this is a writer door like any other. It never goes
    // through `commitEvents`, so the lock-held assert cannot see it, and
    // it reads `nextSequence()` across an await exactly like the doors
    // the serializer already covers. It is reachable only on an
    // inbox-capable store, which is why no row caught it until one was
    // written against a real journal store.
    this.runExclusive(() =>
      commitCampaignOutcomeConsequences(
        {
          ...this.batchHost(),
          hostPlayerId: this.hostPlayerId,
          eventStore: this.eventStore,
          isClosed: this.isClosed,
        },
        consequences,
        refused,
      ),
    );

  /** Server-only producer: consume a persisted receipt after releasing the create lock. */
  announceMissionLaunched = (
    meta: IMatchMeta,
  ): Promise<readonly ICampaignEvent[]> =>
    this.runExclusive(() =>
      announceMissionLaunchedLocked(this.doorContext(), meta),
    );

  /** Record which force a player brings to a mission; see `missionForces`. */
  chooseMissionForce = (
    input: Parameters<typeof chooseMissionForceLocked>[2],
  ): Promise<MissionForceResult> =>
    this.runExclusive(() =>
      chooseMissionForceLocked(
        this.doorContext(),
        () => this.log.getCampaignEvents(0),
        input,
      ),
    );

  /** The campaign event log facade — for the sync-session replay path. */
  getEventLog = (): CampaignEventLog => {
    return this.log;
  };

  /**
   * The log revision the campaign's saved row includes while the log is at
   * `revision` (2.3.61), which the baseline a (re)connecting host folds
   * carries. See `CampaignSavedThrough` for how each authority answers.
   */
  savedThroughAt = (revision: number): number => this.savedThrough.at(revision);

  // Intent handling — validate / commit / broadcast

  /**
   * Whether `intent` has already committed under its identity, so the host
   * doors would answer it by replay (or as a conflicting reuse of its id).
   * The same receipt read those doors run; outside the lock, read only.
   */
  hasCommittedIntent = async (intent: CampaignHostCommand): Promise<boolean> =>
    (await replayCommittedIntent(this.campaignId, this.eventStore, intent)) !==
    null;

  /**
   * The answer of the commit of `intent`, or null when the log holds none. For
   * a caller that holds the lock and whose own commit of it threw. The host
   * catches up with its log first, so what was saved is applied and published
   * before anybody is told. Throws while the log cannot be read.
   */
  committedAnswer = async (
    intent: CampaignHostCommand,
  ): Promise<CampaignIntentResult | null> => {
    if (this.lockDepth === 0) {
      throw new Error('committedAnswer reached without the lock held');
    }
    if (this.stateIsStale && !this.closed) await this.rereadState();
    const answer = await replayCommittedIntent(
      this.campaignId,
      this.eventStore,
      intent,
    );
    if (answer?.ok) await this.catchUp(answer);
    return answer;
  };

  /**
   * Commit one intent: closed-check, replay by intent id, validation against
   * the authoritative state, commit, and a broadcast to every subscriber
   * before returning. Takes a typed intent, so what arrives off the wire is
   * parsed before it gets here. Guest proposals come through the GM arbiter,
   * and the host-only ApplyGmIntervention (a GM funds correction) comes here
   * too.
   */
  applyHostIntent = async (
    intent: CampaignHostCommand,
  ): Promise<CampaignIntentResult> =>
    this.runExclusive(async () =>
      resultOfDoor(await applyHostIntentLocked(this.doorContext(), intent)),
    );

  /**
   * Adopt the host browser's whole-campaign save (roadmap unit U96).
   *
   * Runs `save` (the item route's record write, which appends a
   * `CampaignSnapshotPublished` checkpoint on a journal-native campaign)
   * under this host's single-writer lock, so no host command validates or
   * commits between the checkpoint and its adoption. Then reads every event
   * the log gained after this host's state, folds each into
   * the host's state with `applyCampaignEvent` (a snapshot replaces the
   * state with its payload) and publishes each to the subscribers, so the
   * guests receive the checkpoint as a snapshot frame and the next command
   * builds on it. A save that appended nothing changes nothing here.
   * Returns what `save` returned. A listener that throws keeps no later event
   * from anybody; its error is thrown at the end.
   *
   * A throw from `save` propagates. What it appended by then stays in the log,
   * so the state is read again from there, and the events are published only
   * when the log replays to the digest recorded with them. While it does not,
   * or cannot be read, the host takes no order and tries again by itself. When
   * `save` returned and only the read after it failed, a second read that
   * works gives the normal answer.
   *
   * When `landed` says the save was written, the saved row now holds what
   * the host's envelope held: the log through `foldSequence` (2.3.61). A
   * save that names no fold sequence holds what the row already did.
   */
  adoptSavedCheckpoint = <T>(
    save: () => Promise<T>,
    foldSequence?: number,
    landed: (saved: T) => boolean = () => true,
  ): Promise<T> =>
    this.runExclusive(async () => {
      await this.catchUp();
      const before = this.stateSequence;
      let settled: { saved: T; appended: readonly ICampaignEvent[] };
      let returned: { readonly saved: T } | null = null;
      try {
        const saved = await save();
        returned = { saved };
        // A replacement host can already be writing to the same log.
        // Its events never belong to the closed session's frozen mirror.
        if (this.closed) return saved;
        const head = await this.log.nextSequence();
        if (landed(saved)) {
          this.savedThrough.noteSaved(foldSequence, Math.max(0, head - 1));
        }
        const appended = await this.log.getCampaignEvents(before);
        if (this.closed) return saved;
        if (before + appended.length < head) {
          throw new Error('The campaign log was not read back whole');
        }
        this.announceTakeOver(appended);
        this.state = appended.reduce(applyCampaignEvent, this.state);
        this.stateSequence = before + appended.length;
        settled = { saved, appended };
      } catch (error) {
        if (
          !this.closed &&
          (await this.log.nextSequence().catch(() => null)) !== before
        ) {
          this.divergenceDetected = true;
          this.stateIsStale = true;
          this.unheard = {
            from: before,
            verified: returned !== null,
            retries: 0,
            mismatches: 0,
          };
          // Failing here too leaves the state stale for the next door.
          await this.rereadState().catch(() => undefined);
          if (returned && !this.stateIsStale) return returned.saved;
        }
        throw error;
      }
      this.publishAll(settled.appended);
      return settled.saved;
    });

  /**
   * Credit the campaign salvage pool — a host-authoritative
   * reconciliation event.
   *
   * Post-battle reconciliation needs to GROW the salvage pool (a battle
   * yields salvage / a mission payout). The guest intent set only
   * DRAWS from the pool (`AllocateSalvage`); a credit is not a guest
   * action — it is a host-authoritative consequence of a resolved
   * encounter. This method commits a `SalvageAllocated` event whose
   * `poolRemaining` is the pool AFTER adding `value`, so both mirrors
   * see the larger pool.
   *
   * `value` must be positive; a non-positive credit is a no-op rejection
   * so reconciliation never emits an empty event.
   */
  creditSalvagePool = async (value: number): Promise<CampaignIntentResult> =>
    this.runExclusive(() => creditSalvagePoolLocked(this.doorContext(), value));

  /**
   * Commit a `RosterUnitChanged` event under host authority — a
   * post-battle reconciliation consequence.
   *
   * A co-op battle damages or destroys roster units; the change is a
   * host-authoritative fact, not a guest intent. This commits the event
   * through the single commit path so both mirrors converge on the
   * post-battle roster.
   */
  applyRosterUnitChange = async (
    campaignId: string,
    change: CampaignRosterChangeKind,
    unit: ICampaignRosterUnitChange,
  ): Promise<CampaignIntentResult> =>
    this.runExclusive(() =>
      applyRosterUnitChangeLocked(this.doorContext(), campaignId, change, unit),
    );

  /**
   * Test-only: commit through the single real path. The scope table's
   * anticipated GM-hidden facts have no production producer yet, and
   * the wire scope boundary must be proven against the REAL commit,
   * hydration, and live fan-out - not a mock. Same seam family as
   * _setApplyCommittedForTests.
   */
  _commitEventsForTests = async (
    events: readonly UnsequencedCampaignEvent[],
  ): Promise<readonly ICampaignEvent[]> =>
    this.runExclusive(async () => {
      await this.catchUp();
      const outcome = await this.commitEvents(events);
      if (outcome.kind === 'lost-race') {
        // A test seam has no caller to hand a refusal to, and an empty
        // array would read as "committed nothing".
        throw new Error('commit lost a race to another writer');
      }
      return outcome.kind === 'committed'
        ? outcome.events
        : throwCommitFailure(outcome);
    });

  /**
   * The single commit path. Every event — host-initiated and
   * guest-intent-derived — flows through here, so the campaign event
   * log is always totally ordered with no gaps.
   *
   * The command→append pipeline: stamp one contiguous
   * sequence run, derive the whole batch's expected post-state digest
   * BEFORE commit, append batch + digest atomically, re-apply the
   * committed batch to the live projection, verify the applied digest —
   * and only then fan out. On divergence the host publishes no success,
   * rebuilds the projection from the durable journal, and never deletes
   * or compensates the committed batch.
   */
  private async commitEvents(
    events: readonly UnsequencedCampaignEvent[],
    identity?: ICampaignIntentCommandIdentity,
  ): Promise<CampaignCommitOutcome> {
    // The enforcement of the single-writer claim the collision throw
    // below already asserts. Reaching a commit without the lock means a
    // door was added that forgot to take it, and the symptom would
    // otherwise be an intermittent sequence collision in production
    // rather than a failure here.
    if (this.lockDepth === 0) {
      throw new Error(
        'CampaignMatchHost.commitEvents reached without the single-writer lock held',
      );
    }
    const outcome = await commitCampaignEventBatch(
      this.batchHost(),
      events,
      this.eventStore.appendCommandBatch,
      identity,
    );
    // A dropped answer may hide a successful write. Recover it even when
    // nobody sends another order. The first event is this very state.
    if (outcome.kind === 'commit-uncertain' && outcome.from > 0) {
      this.stateIsStale = true;
      this.unheard = {
        from: outcome.from,
        verified: false,
        retries: 0,
        mismatches: 0,
      };
      this.rereadLater(this.unheard, outcome.error);
    }
    return outcome;
  }

  /** The highest committed sequence (0 for an empty log). */
  async headRevision(): Promise<number> {
    return Math.max(0, (await this.log.nextSequence()) - 1);
  }

  /** Fan one committed event out to every subscriber; a throw starves none. */
  private publish(event: ICampaignEvent): void {
    this.publishAll([event]);
  }

  /** The same for committed events in order; errors are thrown at the end. */
  private publishAll(events: readonly ICampaignEvent[]): void {
    const errors: unknown[] = [];
    for (const event of events) {
      this.subscribers.forEach((subscriber) => {
        try {
          subscriber(event);
        } catch (error) {
          errors.push(error);
        }
      });
    }
    if (errors.length > 0) {
      throw errors.length === 1 ? errors[0] : new AggregateError(errors);
    }
  }

  /** What the batch pipeline reads and moves, named once. */
  private batchHost(): ICampaignBatchCommitHost {
    return {
      campaignId: this.campaignId,
      nextSequence: () => this.log.nextSequence(),
      stateSequence: () => this.stateSequence,
      readState: () => this.state,
      writeState: (state, sequence) => {
        this.state = state;
        this.stateSequence = sequence;
        this.stateIsStale = false;
        // A commit at this position proves that a failed one left nothing.
        this.forgetUnheard();
      },
      catchUp: this.catchUp,
      rebuildState: () => this.log.reconstructState(),
      markDivergence: () => {
        this.divergenceDetected = true;
        this.stateIsStale = true;
      },
      publish: (event) => this.publish(event),
    };
  }
}
