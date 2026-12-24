/**
 * CampaignMatchHost — the campaign-tier server-authoritative host (CO1).
 *
 * The campaign analogue of `ServerMatchHost`. Where `ServerMatchHost`
 * owns one match's authoritative `GameSession` and arbitrates combat
 * intents, `CampaignMatchHost` owns one campaign's authoritative ledger
 * state and arbitrates campaign intents — hiring, contracts, spends,
 * salvage, day advancement.
 *
 * It runs the exact `intent → validate → commit → broadcast` loop the
 * Council's DP2 decision mandated (design D1, D4):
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
 * `ICampaignIntentError` (`code: 'INVALID_CAMPAIGN_INTENT'`); the
 * connection stays open so the guest can correct and retry — the same
 * contract `ServerMatchHostIntent` uses for combat.
 *
 * The host is the SINGLE WRITER. Host-initiated events (a host clicking
 * "advance day") and guest-intent-derived events both go through the
 * one `commitEvents` path, so the log is always totally ordered with no
 * gaps — the `IMatchStore` transactional-append guarantee, reused for
 * the campaign tier (design D2 / risk mitigation).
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
  ICampaignIntentError,
  ICampaignSnapshotPublishedPayload,
} from '@/types/campaign/CampaignSync';
import type { ICoopBattleConsequences } from '@/types/campaign/CoopBattleConsequences';

import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import { CampaignEventLog } from '@/lib/campaign/sync/campaignEventLog';
import {
  CAMPAIGN_APPEND_CONTROLS_UNSUPPORTED,
  type ICampaignEventStore,
} from '@/lib/campaign/sync/ICampaignEventStore';
import {
  campaignIntentIdentityDeps,
  intentCommandIdentity,
  replayCommittedIntent,
} from '@/lib/multiplayer/server/campaignIntentIdentity';
import { CampaignSavedThrough } from '@/lib/multiplayer/server/campaignSavedThrough';

import type {
  CampaignCommitOutcome,
  ICampaignBatchCommitHost,
  ICampaignCommitControls,
} from './campaignHostBatchCommit';

import {
  commitCampaignEventBatch,
  commitCampaignEventsInSequence,
  throwCommitFailure,
} from './campaignHostBatchCommit';
import {
  chooseMissionForceLocked,
  type CampaignDoorOutcome,
  type ICampaignMatchHostLockedContext,
  announceMissionLaunchedLocked,
  applyHostIntentLocked,
  applyRosterUnitChangeLocked,
  creditSalvagePoolLocked,
  handleIntentLocked,
  openLocked,
  resultOfDoor,
  type MissionForceResult,
} from './CampaignMatchHost.doors';
import {
  commitCampaignOutcomeConsequences,
  outcomeInboxHostFrom,
  type CampaignOutcomeConsequenceResult,
} from './CampaignMatchHostOutcomeInbox';

/**
 * A connected campaign-sync client. The host broadcasts every committed
 * campaign event to each subscriber. The WebSocket upgrade handler
 * registers one subscriber per socket; tests register a buffer.
 */
export type CampaignEventSubscriber = (event: ICampaignEvent) => void;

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
   * rewrites its saved row (U35e). Read per question, because a cutover can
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
  private readonly subscribers = new Set<CampaignEventSubscriber>();
  private closed = false;
  /** True once `open` has committed the baseline snapshot. */
  private opened = false;
  /**
   * True after a committed batch's applied digest diverged from its
   * expected digest (D10). The projection was rebuilt from the journal;
   * the flag is diagnostic — it records that a divergence occurred.
   */
  private divergenceDetected = false;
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
   * Run a MULTI-DOOR body as one critical section (finding #78).
   *
   * A post-battle reconcile is three doors describing one battle. Walked
   * through the public doors it is three critical sections with two gaps,
   * and a racing writer lands in a gap: a mirror observed the payout
   * applied and the salvage missing. The body is handed the UNLOCKED
   * bodies rather than the public doors - see `campaignHostDoors` for
   * why a re-entrant depth counter would be a hole, not a fix.
   */
  runBatchExclusive = <T>(
    work: (doors: ICampaignHostBatchDoors) => Promise<T>,
  ): Promise<T> => this.runExclusive(() => work(this.batchDoors()));

  private batchDoors(): ICampaignHostBatchDoors {
    const ctx = this.doorContext();
    return {
      applyHostIntent: async (intent) =>
        resultOfDoor(await applyHostIntentLocked(ctx, intent)),
      creditSalvagePool: (value, reason) =>
        creditSalvagePoolLocked(ctx, value, reason),
      applyRosterUnitChange: (campaignId, change, unit, intentTag) =>
        applyRosterUnitChangeLocked(ctx, campaignId, change, unit, intentTag),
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
        this.state = await this.log.reconstructState();
      },
      markOpened: () => {
        this.opened = true;
      },
      readState: () => this.state,
      nextSequence: () => this.log.nextSequence(),
      commitEvents: (events, identity, controls) =>
        this.commitEvents(events, identity, controls),
    };
  }

  private runExclusive<T>(work: () => Promise<T>): Promise<T> {
    const queued = this.commitChain.then(() => {
      this.lockDepth += 1;
      return work().finally(() => {
        this.lockDepth -= 1;
      });
    });
    this.commitChain = queued.catch(() => undefined);
    return queued;
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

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
   * the host-disconnect "session pauses, mirror frozen" contract
   * (design D6).
   */
  close = (): void => {
    this.closed = true;
    this.subscribers.clear();
  };

  /** Whether `close` has run. */
  isClosed = (): boolean => {
    return this.closed;
  };

  // ---------------------------------------------------------------------------
  // Subscriptions
  // ---------------------------------------------------------------------------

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

  /** Number of currently-subscribed clients. Test/observability. */
  subscriberCount = (): number => {
    return this.subscribers.size;
  };

  // ---------------------------------------------------------------------------
  // Authoritative state access
  // ---------------------------------------------------------------------------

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
   */
  commitCombatOutcomeConsequences = async (
    consequences: ICoopBattleConsequences,
  ): Promise<CampaignOutcomeConsequenceResult> =>
    // FINDING #77: this is a writer door like any other. It never goes
    // through `commitEvents`, so the lock-held assert cannot see it, and
    // it reads `nextSequence()` across an await exactly like the doors
    // the serializer already covers. It is reachable only on an
    // inbox-capable store, which is why no row caught it until one was
    // written against a real journal store.
    this.runExclusive(() =>
      commitCampaignOutcomeConsequences(
        outcomeInboxHostFrom(
          this.batchHost(),
          this.hostPlayerId,
          this.eventStore,
        ),
        consequences,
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
   * Build a fresh `CampaignSnapshotPublished` payload from the host's
   * CURRENT authoritative state. The sync session sends this as the
   * baseline a joining (or large-gap-resyncing) guest seeds from.
   */
  buildSnapshotPayload = (): ICampaignSnapshotPublishedPayload => {
    return { state: this.state };
  };

  /**
   * The log revision the campaign's saved row includes while the log is at
   * `revision` (2.3.61), which the baseline a (re)connecting host folds
   * carries. See `CampaignSavedThrough` for how each authority answers.
   */
  savedThroughAt = (revision: number): number => this.savedThrough.at(revision);

  // ---------------------------------------------------------------------------
  // Intent handling — validate / commit / broadcast
  // ---------------------------------------------------------------------------

  /**
   * Process one campaign intent through the closed-check, malformed-
   * check, validate, commit, broadcast sequence (design D4).
   *
   * `rawIntent` is typed `unknown` because it arrives off the wire — the
   * malformed-check is a real zod parse, not a type assertion. A
   * structurally-invalid envelope is rejected with
   * `reason: 'malformed-intent'` before any state is touched.
   *
   * Returns a `CampaignIntentResult`: on success the committed (and now
   * sequenced) events; on rejection the typed error. The host also
   * broadcasts the committed events to every subscriber before
   * returning, so a test can assert on either the return value or the
   * subscriber buffer.
   */
  handleIntent = async (rawIntent: unknown): Promise<CampaignIntentResult> =>
    this.runExclusive(() => handleIntentLocked(this.doorContext(), rawIntent));

  /**
   * Whether `intent` has already committed under its identity, so the host
   * doors would answer it by replay (or as a conflicting reuse of its id).
   * The same receipt read those doors run; outside the lock, read only.
   */
  hasCommittedIntent = async (intent: CampaignHostCommand): Promise<boolean> =>
    (await replayCommittedIntent(
      campaignIntentIdentityDeps(this.campaignId, this.eventStore),
      intent,
    )) !== null;

  /**
   * Convenience for the host's OWN actions (e.g. a host UI clicking
   * "advance day"). Takes an `ICampaignIntent` directly — it is already
   * trusted, so the malformed-check is skipped, but it still runs the
   * authoritative-state validation so a host action that breaks the
   * ledger invariant (over-spend) is rejected just like a guest's. It
   * also takes the host-only ApplyGmIntervention (a GM funds correction).
   */
  applyHostIntent = async (
    intent: CampaignHostCommand,
  ): Promise<CampaignIntentResult> =>
    this.runExclusive(async () =>
      resultOfDoor(await applyHostIntentLocked(this.doorContext(), intent)),
    );

  /**
   * P2CG1B: `applyHostIntent` with server-only controls (no production
   * caller yet), answering with the classified outcome. `afterRelease` runs
   * once after the lock is released; its failure hides no other failure.
   */
  applyHostIntentWithControls = async (
    intent: CampaignHostCommand,
    controls: ICampaignCommitControls,
  ): Promise<CampaignDoorOutcome> => {
    const settled = await this.runExclusive(() =>
      applyHostIntentLocked(this.doorContext(), intent, controls),
    ).then(
      (outcome) => ({ outcome }),
      (error: unknown) => ({ error }),
    );
    let cleanupError: { readonly error: unknown } | undefined;
    try {
      controls.afterRelease?.();
    } catch (error) {
      cleanupError = { error };
    }
    if ('error' in settled) {
      throw cleanupError === undefined
        ? settled.error
        : new AggregateError([settled.error, cleanupError.error]);
    }
    const { outcome } = settled;
    if (cleanupError === undefined) return outcome;
    if (outcome.kind === 'committed') {
      return {
        kind: 'committed-unsettled',
        commandId:
          intentCommandIdentity(this.campaignId, intent)?.commandId ?? null,
        events: outcome.events,
        errors: [cleanupError.error],
      };
    }
    if (outcome.kind === 'committed-unsettled') {
      return { ...outcome, errors: [...outcome.errors, cleanupError.error] };
    }
    throw new AggregateError([cleanupError.error], 'Door cleanup failed', {
      cause: outcome,
    });
  };

  /**
   * Adopt the host browser's whole-campaign save (roadmap unit U96).
   *
   * Runs `save` (the item route's record write, which appends a
   * `CampaignSnapshotPublished` checkpoint on a journal-native campaign)
   * under this host's single-writer lock, so no host command validates or
   * commits between the checkpoint and its adoption. Then reads every event
   * the log gained from the sequence it had before `save`, folds each into
   * the host's state with `applyCampaignEvent` (a snapshot replaces the
   * state with its payload) and publishes each to the subscribers, so the
   * guests receive the checkpoint as a snapshot frame and the next command
   * builds on it. A save that appended nothing changes nothing here.
   * Returns what `save` returned; a throw from `save` propagates.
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
      const before = await this.log.nextSequence();
      const saved = await save();
      const appended = await this.log.getCampaignEvents(before);
      for (const event of appended) {
        this.state = applyCampaignEvent(this.state, event);
        this.publish(event);
      }
      if (landed(saved)) {
        this.savedThrough.noteSaved(foldSequence, await this.headRevision());
      }
      return saved;
    });

  /**
   * Credit the campaign salvage pool — a host-authoritative
   * reconciliation event (CO2 design D8).
   *
   * Post-battle reconciliation needs to GROW the salvage pool (a battle
   * yields salvage / a mission payout). CO1's guest intent set only
   * DRAWS from the pool (`AllocateSalvage`); a credit is not a guest
   * action — it is a host-authoritative consequence of a resolved
   * encounter. This method commits a `SalvageAllocated` event whose
   * `poolRemaining` is the pool AFTER adding `value`, so both mirrors
   * see the larger pool.
   *
   * `value` must be positive; a non-positive credit is a no-op rejection
   * so reconciliation never emits an empty event.
   */
  creditSalvagePool = async (
    value: number,
    reason: string,
  ): Promise<CampaignIntentResult> =>
    this.runExclusive(() =>
      creditSalvagePoolLocked(this.doorContext(), value, reason),
    );

  /**
   * Commit a `RosterUnitChanged` event under host authority — a
   * post-battle reconciliation consequence (CO2 design D8).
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
    intentTag: string,
  ): Promise<CampaignIntentResult> =>
    this.runExclusive(() =>
      applyRosterUnitChangeLocked(
        this.doorContext(),
        campaignId,
        change,
        unit,
        intentTag,
      ),
    );

  /**
   * Build the typed error envelope for a rejected intent, carrying the
   * originating `intentId` for guest-side correlation. The transport
   * layer (`CampaignSyncSession`) sends this to the originating client.
   */
  static toIntentError(
    intentId: string,
    rejection: Extract<CampaignIntentResult, { ok: false }>,
  ): ICampaignIntentError {
    // Spread rather than rebuild: the stale-head arm carries a head and
    // a recovery action, and picking fields by hand is how they got
    // dropped on the way to the wire in the first place.
    return { ...rejection, intentId };
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  /**
   * The single commit path. Every event — host-initiated and
   * guest-intent-derived — flows through here, so the campaign event
   * log is always totally ordered with no gaps (design D2 risk
   * mitigation).
   *
   * For each unsequenced event: stamp the next sequence from the log,
   * append it (transactional — a collision throws), advance the host's
   * authoritative state through the shared `applyCampaignEvent` reducer,
   * and broadcast it. Sequence assignment is awaited per-event so two
   * events in one batch get consecutive numbers.
   */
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

  private async commitEvents(
    events: readonly UnsequencedCampaignEvent[],
    identity?: ICampaignIntentCommandIdentity,
    controls?: ICampaignCommitControls,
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
    const { guard, onCommitted, onNotCommitted } = controls ?? {};
    if (
      guard !== undefined ||
      onCommitted !== undefined ||
      onNotCommitted !== undefined
    ) {
      const appendControlled = this.eventStore.appendControlledCommandBatch;
      // Fail closed before any event, the per-event fallback included.
      if (appendControlled === undefined) {
        const reason = CAMPAIGN_APPEND_CONTROLS_UNSUPPORTED;
        return { kind: 'refused', refusal: { kind: 'refused', reason } };
      }
      return commitCampaignEventBatch(
        this.batchHost(),
        events,
        (campaignId, input) =>
          appendControlled(campaignId, input, {
            guard,
            onCommitted,
            onNotCommitted,
          }),
        identity,
      );
    }
    if (this.eventStore.appendCommandBatch) {
      return commitCampaignEventBatch(
        this.batchHost(),
        events,
        this.eventStore.appendCommandBatch,
        identity,
      );
    }
    return commitCampaignEventsInSequence(
      this.batchHost(),
      (event) => this.log.append(event),
      events,
    );
  }

  /**
   * The D10 command→append pipeline (task 1.2), taken when the store is
   * batch-capable (journal-backed): stamp one contiguous sequence run,
   * derive the whole batch's expected post-state digest BEFORE commit,
   * append batch + digest atomically, re-apply the committed batch to the
   * live projection, verify the applied digest — and only then fan out.
   * On divergence the host publishes no success, rebuilds the projection
   * from the durable journal, and never deletes or compensates the
   * committed batch.
   */
  /** The highest committed sequence (0 for an empty log). */
  private async headRevision(): Promise<number> {
    return Math.max(0, (await this.log.nextSequence()) - 1);
  }

  /** Fan one committed event out to every subscriber; a throw starves none. */
  private publish(event: ICampaignEvent): void {
    const errors: unknown[] = [];
    this.subscribers.forEach((subscriber) => {
      try {
        subscriber(event);
      } catch (error) {
        errors.push(error);
      }
    });
    if (errors.length > 0) {
      throw errors.length === 1 ? errors[0] : new AggregateError(errors);
    }
  }

  /** The five things the batch pipeline reads and moves, named once. */
  private batchHost(): ICampaignBatchCommitHost {
    return {
      campaignId: this.campaignId,
      nextSequence: () => this.log.nextSequence(),
      readState: () => this.state,
      writeState: (state) => {
        this.state = state;
      },
      rebuildState: () => this.log.reconstructState(),
      markDivergence: () => {
        this.divergenceDetected = true;
      },
      publish: (event) => this.publish(event),
    };
  }
}
