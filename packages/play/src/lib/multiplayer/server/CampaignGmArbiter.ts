/**
 * CampaignGmArbiter — the host-as-GM arbitration layer (CO2).
 *
 * `CampaignMatchHost` (CO1) runs the campaign-tier
 * `intent → validate → commit → broadcast` loop. CO2 builds the
 * gameplay *authority model* on top of it: the host is the campaign
 * Game Master, and a guest campaign action is an `IGuestProposal` the
 * GM arbitrates — it does NOT commit until the GM resolves it with an
 * `approve` `GmDecision`.
 *
 * This arbiter wraps a `CampaignMatchHost` and provides:
 *
 *   - `submitProposal(rawProposal)` — the GUEST-facing path. The arbiter
 *     parses the proposal, runs CO1's mechanical validation FIRST
 *     (the floor in both modes), then:
 *       - `auto-approve` mode: commits immediately via the host;
 *       - `host-review` mode: queues the proposal as `pending` and
 *         returns without committing.
 *     A proposal that fails CO1 validation is `mechanically-rejected`
 *     before it ever reaches the host's review queue.
 *
 *   - `decide(proposalId, decision)` — the HOST-facing path for
 *     `host-review` mode. An `approve` commits the queued proposal's
 *     CO1 intent; a `veto` resolves it with a typed `PROPOSAL_VETOED`
 *     and commits nothing.
 *
 *   - `getPendingProposals()` — the host GM review surface's data
 *     source: the queue of proposals awaiting a decision.
 *
 * The arbiter introduces NO new transport — proposals and decisions ride
 * the CO1 campaign event-broadcast channel; an approved proposal's
 * commit goes through the host's single `applyHostIntent` path so the
 * campaign event log stays totally ordered.
 */

import type {
  CampaignIntentResult,
  ICampaignAuthoritativeState,
} from '@/types/campaign/CampaignSync';
import type { ICampaignMechanicalRejection } from '@/types/campaign/CampaignSync';
import type {
  GmArbitrationMode,
  GmDecision,
  GuestProposalResult,
  IGuestProposal,
} from '@/types/campaign/CoopCampaign';

import { PRODUCTION_PROPOSAL_TIMEOUT_MS } from '@/lib/multiplayer/server/campaignGmArbiterTimeout';
import { loadStarMapFor } from '@/lib/multiplayer/server/CampaignMatchHost.doors';
import { validateCampaignIntent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import {
  CAMPAIGN_STALE_HEAD,
  INVALID_CAMPAIGN_INTENT,
} from '@/types/campaign/CampaignSync';
import { toProposalVetoError } from '@/types/campaign/CoopCampaign';
import { parseGuestProposal } from '@/types/campaign/coopCampaignSchemas';
import { logger } from '@/utils/logger';

import type { ICampaignHostBatchDoors } from './campaignHostDoors';

import {
  REREAD_FIRST_MS,
  REREAD_MAX_MS,
  type CampaignMatchHost,
} from './CampaignMatchHost';
import { CampaignProposalLifecycles } from './campaignProposalLifecycle';

export { PRODUCTION_PROPOSAL_TIMEOUT_MS } from '@/lib/multiplayer/server/campaignGmArbiterTimeout';

import {
  describeProposalEffect,
  relevantStandingFor,
} from '@/lib/multiplayer/server/campaignGmProposalContext';

// Pending proposal — the host review queue entry

/**
 * A guest proposal that passed CO1 mechanical validation in
 * `host-review` mode and is waiting for the host's `approve` / `veto`.
 *
 * It carries the campaign context the host GM review surface needs to
 * decide — current balance, the relevant faction standing, and a
 * human-readable roster effect (spec "Host GM Review Surface").
 */
export interface IPendingProposal {
  /** The guest proposal awaiting a decision. */
  readonly proposal: IGuestProposal;
  /** The C-bill balance at the time the proposal entered the queue. */
  readonly balanceAtSubmit: number;
  /**
   * The relevant faction standing for the proposal, when the proposal's
   * intent targets a faction (an `AcceptContract`); `null` otherwise.
   */
  readonly relevantStanding: number | null;
  /** A human-readable summary of the proposal's roster/ledger effect. */
  readonly effectSummary: string;
}

// Arbiter notification

/**
 * A listener notified when the pending-proposal queue changes — added,
 * removed (approved / vetoed). The host GM review surface subscribes to
 * re-render its list. The arbiter introduces no transport; this is a
 * local in-process observer, the analogue of `CampaignMatchHost`'s
 * subscriber set.
 */
export type PendingProposalListener = (
  pending: readonly IPendingProposal[],
) => void;

/**
 * Notified when a queued proposal reaches a terminal result without
 * going through `decide()`: the auto-veto timeout, or a save that could
 * only be confirmed later. The binder and the runtime session already tell
 * the guest via `CampaignDecision` / result waiters; they subscribe here so
 * both use those same paths instead of discarding the result.
 */
export type ProposalResolvedListener = (result: GuestProposalResult) => void;

// Arbiter

/**
 * Options for `CampaignGmArbiter`. `proposalTimeoutMs` is how long a
 * `host-review` proposal may sit `pending` before the auto-veto; `0` disables it.
 */
export interface ICampaignGmArbiterOptions {
  readonly proposalTimeoutMs?: number;
}

/**
 * How an approved intent is committed: the host's own door, or the one its
 * `runBatchExclusive` hands to a caller that already holds the lock.
 */
type CommitDoor = ICampaignHostBatchDoors['applyHostIntent'];

export class CampaignGmArbiter {
  private readonly host: CampaignMatchHost;
  /** The GM arbitration mode for this campaign. */
  private readonly mode: GmArbitrationMode;

  /**
   * The mode, readable so the socket layer can tell whether submitting
   * a proposal COMMITS (auto-approve) or merely queues (host-review) -
   * the progression gate must run before the commit, wherever it is.
   */
  get arbitrationMode(): GmArbitrationMode {
    return this.mode;
  }
  /** The phase of every proposal submitted here, by id. */
  private readonly proposals =
    new CampaignProposalLifecycles<IPendingProposal>();
  private readonly closedListeners = new Set<() => void>();
  private readonly listeners = new Set<PendingProposalListener>();
  private readonly resolvedListeners = new Set<ProposalResolvedListener>();
  /** How long a proposal may stay `pending` before the auto-veto; 0 disables. */
  private readonly timeoutMs: number;
  private closed = false;

  /** Transport checks this immediately before submit, without an intervening await. */
  hasSubmittedProposal = (proposalId: string): boolean =>
    !this.closed && this.proposals.has(proposalId);

  constructor(
    host: CampaignMatchHost,
    mode: GmArbitrationMode,
    options: ICampaignGmArbiterOptions = {},
  ) {
    this.host = host;
    this.mode = mode;
    this.timeoutMs =
      options.proposalTimeoutMs ?? PRODUCTION_PROPOSAL_TIMEOUT_MS;
  }

  /**
   * The armed auto-veto interval, `PRODUCTION_PROPOSAL_TIMEOUT_MS` unless
   * told otherwise; 0 means the watchdog is off.
   */
  get proposalTimeoutMs(): number {
    return this.timeoutMs;
  }

  // Pending-proposal queue (host GM review surface data source)

  /**
   * The proposals awaiting a host decision, in submission order. Empty
   * in `auto-approve` mode (a passing proposal commits immediately and
   * never queues). This is the host GM review surface's data source.
   */
  getPendingProposals = (): readonly IPendingProposal[] => {
    return this.proposals.waiting();
  };

  /**
   * Register a listener for pending-queue changes. Returns an
   * unsubscribe function. The host GM review surface wires one.
   */
  subscribePending = (listener: PendingProposalListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * Subscribe to terminal results that did not go through `decide()`
   * (the auto-veto timeout). Returns an unsubscribe function.
   */
  subscribeResolved = (listener: ProposalResolvedListener): (() => void) => {
    this.resolvedListeners.add(listener);
    return () => {
      this.resolvedListeners.delete(listener);
    };
  };

  /** Local callers awaiting admission or commit must also hear closure. */
  subscribeClosed = (listener: () => void): (() => void) => {
    if (this.closed) {
      listener();
      return () => undefined;
    }
    this.closedListeners.add(listener);
    return () => {
      this.closedListeners.delete(listener);
    };
  };

  /**
   * Drop every armed auto-veto timer. A closed host must not leave a
   * timeout handle that keeps the process alive.
   */
  close = (): void => {
    if (this.closed) return;
    this.closed = true;
    const pending = this.getPendingProposals();
    for (const entry of pending) {
      this.proposals.move(entry.proposal.proposalId, 'close');
    }
    for (const entry of pending) {
      this.notifyResolved({
        status: 'mechanically-rejected',
        proposalId: entry.proposal.proposalId,
        code: INVALID_CAMPAIGN_INTENT,
        reason: 'session-closed',
      });
    }
    this.notifyPending();
    this.closedListeners.forEach((listener) => listener());
    this.closedListeners.clear();
  };

  // Guest-facing path — submit a proposal

  /**
   * Submit a guest proposal for GM arbitration — the guest-facing path.
   *
   * `rawProposal` is typed `unknown` because it arrives off the wire: the
   * malformed-check is a real zod parse. The sequence:
   *
   *   1. parse — a malformed proposal is `mechanically-rejected` with
   *      `reason: 'malformed-intent'`;
   *   2. CO1 mechanical validation runs FIRST against the host's CURRENT
   *      authoritative state — a failing proposal is
   *      `mechanically-rejected` before any host review;
   *   3. mode branch:
   *        - `auto-approve` — commit immediately through the host, return
   *          `committed`;
   *        - `host-review` — queue as `pending`, return `pending`.
   *
   * A vetoed / pending proposal commits nothing. Only an approved
   * proposal proceeds to CO1's commit-and-broadcast.
   */
  submitProposal = async (
    rawProposal: unknown,
    commit: CommitDoor = this.host.applyHostIntent,
  ): Promise<GuestProposalResult> => {
    // Step 1 — parse the proposal envelope (and its wrapped intent).
    const proposal = parseGuestProposal(rawProposal);
    if (proposal === null) {
      // A malformed proposal carries no proposalId to correlate; use the
      // wire candidate's id when present so the guest UI can still clear
      // the right pending indicator.
      const proposalId = readProposalId(rawProposal);
      return {
        status: 'mechanically-rejected',
        proposalId,
        code: INVALID_CAMPAIGN_INTENT,
        reason: 'malformed-intent',
      };
    }

    // The pre-check reads the same star map the commit doors do. Loaded before
    // the checks below, so nothing yields between them and the queue.
    await loadStarMapFor(proposal.intent);
    // An order that the log already holds was approved in an earlier life of
    // this session. It is answered from its receipt, not judged again. While
    // the log cannot be read this throws and takes no id, so that the sender
    // asks again: the state here can already include the order.
    const isSaved = await this.host.hasCommittedIntent(proposal.intent);

    // Reserve before an auto-approved commit can yield. Keep the id
    // after resolution so a replay cannot commit a different intent under it.
    if (this.closed || !this.proposals.reserve(proposal.proposalId)) {
      return {
        status: 'mechanically-rejected',
        proposalId: proposal.proposalId,
        code: INVALID_CAMPAIGN_INTENT,
        reason: this.closed ? 'session-closed' : 'malformed-intent',
      };
    }

    // Step 2 — CO1 mechanical validation FIRST (the floor in
    // BOTH modes). The check runs against the host's CURRENT
    // authoritative state, never any figure the guest included.
    const state = this.host.getState();
    const mechanical = isSaved
      ? ({ ok: true } as const)
      : this.runMechanicalCheck(proposal, state);
    if (!mechanical.ok) {
      this.proposals.move(proposal.proposalId, 'refuse');
      return {
        status: 'mechanically-rejected',
        proposalId: proposal.proposalId,
        code: mechanical.code,
        reason: mechanical.reason,
      };
    }

    // Step 3 — mode branch.
    if (this.mode === 'auto-approve' || isSaved) {
      this.proposals.move(proposal.proposalId, 'commit');
      return this.commitProposal(this.reviewEntry(proposal, state), commit);
    }

    // `host-review` — queue the proposal with the campaign context the
    // host needs to decide; do NOT commit.
    return this.enqueue(this.reviewEntry(proposal, state), 'queue');
  };

  // Host-facing path — decide a queued proposal

  /**
   * Resolve a queued `host-review` proposal — the host-facing path.
   *
   *   - `approve` — re-validates the proposal against the host's CURRENT
   *     state (it may have drifted since the proposal queued — another
   *     spend may have landed) and commits the CO1 intent. A proposal
   *     that no longer passes validation resolves `mechanically-rejected`
   *     rather than committing a ledger-breaking event.
   *   - `veto` — resolves the proposal with a typed `PROPOSAL_VETOED`
   *     and commits nothing.
   *
   * A proposal whose earlier commit is `unconfirmed` is looked up in the log
   * first: one that was saved answers `committed`, whatever the decision.
   *
   * Returns `null` when no proposal with that id is queued (a stale or
   * duplicate decision), and `pending` when it still waits because the log
   * cannot say whether it was saved.
   */
  decide = async (
    proposalId: string,
    decision: GmDecision,
    commit: CommitDoor = this.host.applyHostIntent,
  ): Promise<GuestProposalResult | null> => {
    // The proposal leaves the queue regardless of the decision.
    const before = this.proposals.move(proposalId, decision);
    const entry = before?.waiting;
    if (entry === undefined) {
      return null;
    }
    this.notifyPending();
    const known =
      before?.phase === 'unconfirmed'
        ? await this.readBack(entry, commit)
        : null;
    if (known !== null) return known;

    if (decision === 'veto') {
      this.proposals.move(proposalId, 'answered');
      return {
        status: 'vetoed',
        proposalId,
        error: toProposalVetoError(proposalId),
      };
    }

    // `approve` — commit through the host. The host re-runs CO1
    // validation against its CURRENT state, so an approval that would
    // break the ledger invariant (the balance moved while the proposal
    // sat in the queue) still resolves as a mechanical rejection.
    return this.commitProposal(entry, commit);
  };

  /**
   * Auto-veto a proposal that has sat in `pending` longer than
   * `proposalTimeoutMs`. Unlike `decide()`,
   * the rejection envelope carries `reason: 'host-review-timeout'` so the
   * guest UI can label the badge "host didn't respond" rather than
   * "host said no". The proposal is removed from the queue, timer cleared,
   * and listeners notified.
   *
   * Returns `null` when no proposal with that id is queued (already
   * resolved by the host, or the timer fired twice), and for an
   * `unconfirmed` one, which may have been saved.
   */
  autoVetoForTimeout = (proposalId: string): GuestProposalResult | null => {
    if (this.proposals.move(proposalId, 'timeout') === null) {
      return null;
    }
    this.notifyPending();
    const result: GuestProposalResult = {
      status: 'vetoed',
      proposalId,
      error: {
        ok: false,
        code: toProposalVetoError(proposalId).code,
        proposalId,
        reason: 'host-review-timeout',
      },
    };
    this.notifyResolved(result);
    return result;
  };

  /**
   * Run CO1's mechanical validation for a proposal's wrapped intent
   * without committing anything. Pure — it reuses the same
   * `validateCampaignIntent` function the host commit path uses, so the
   * `host-review` pre-check and the eventual commit can never disagree
   * on what "mechanically valid" means.
   */
  private runMechanicalCheck(
    proposal: IGuestProposal,
    state: ICampaignAuthoritativeState,
  ): ICampaignMechanicalRejection | { ok: true } {
    // The host's own market reader, so the pre-check judges a HireOffer
    // against the same offer the commit will.
    const validation = validateCampaignIntent(
      proposal.intent,
      state,
      proposal.proposingPlayerId,
      proposal.ts,
      undefined,
      this.host.intentContext,
    );
    return validation;
  }

  /**
   * Commit an approved proposal's CO1 intent through the host. The host
   * re-runs CO1 validation against its CURRENT state, so a stale
   * approval resolves as `mechanically-rejected` rather than committing
   * a ledger-breaking event.
   *
   * `commit` is the host's `applyHostIntent` — the GM is the single
   * campaign-write authority, so an approved guest intent is
   * committed under the host's authority.
   *
   * A commit that throws is answered from the log, never from the error.
   */
  private async commitProposal(
    entry: IPendingProposal,
    commit: CommitDoor,
  ): Promise<GuestProposalResult> {
    const { proposal } = entry;
    let result: CampaignIntentResult;
    try {
      result = await commit(proposal.intent);
    } catch (error) {
      logger.error(
        `[campaign-arbiter] a commit threw proposalId=${proposal.proposalId}`,
        error,
      );
      return (await this.readBack(entry, commit)) ?? this.notSaved(proposal);
    }
    return this.answer(proposal, result);
  }

  /**
   * What the log says about a commit that threw: its result when it was saved,
   * null when it was not. While the log cannot be read the proposal waits for
   * the GM again; the same intent id keeps a second approval from paying twice.
   *
   * Asked under the host's lock. A `commit` other than the host's own door
   * means the caller holds that lock already.
   */
  private async readBack(
    entry: IPendingProposal,
    commit: CommitDoor = this.host.applyHostIntent,
  ): Promise<GuestProposalResult | null> {
    const { proposal } = entry;
    const read = () => this.host.committedAnswer(proposal.intent);
    try {
      const saved = await (commit === this.host.applyHostIntent
        ? this.host.runBatchExclusive(read)
        : read());
      return saved && this.answer(proposal, saved);
    } catch (error) {
      if (!this.closed) return this.enqueue(entry, 'unread');
      // Nobody is left to decide it again.
      this.proposals.move(proposal.proposalId, 'answered');
      throw error;
    }
  }

  /**
   * Reads the log again for an `unconfirmed` proposal, at the host's own
   * growing intervals, until it says what became of it. The proposal stays in
   * the GM's queue meanwhile; a decision made there first answers it instead.
   */
  private confirmLater(
    entry: IPendingProposal,
    delay = REREAD_FIRST_MS,
  ): ReturnType<typeof setTimeout> {
    const { proposal } = entry;
    const { proposalId, intent } = proposal;
    const waits = () => this.proposals.phaseOf(proposalId) === 'unconfirmed';
    const timer = setTimeout(() => {
      this.host
        .runBatchExclusive(() => this.host.committedAnswer(intent))
        .then(
          (saved) => {
            if (!waits()) return;
            const result = saved
              ? this.answer(proposal, saved)
              : this.notSaved(proposal);
            this.notifyPending();
            this.notifyResolved(result);
          },
          () => {
            if (!waits()) return;
            this.proposals.move(proposalId, 'unread', {
              waiting: entry,
              timer: this.confirmLater(
                entry,
                Math.min(delay * 2, REREAD_MAX_MS),
              ),
            });
          },
        )
        .catch((error: unknown) =>
          logger.error('[campaign-arbiter] a listener failed', error),
        );
    }, delay);
    // Node only: a browser's timer is a number.
    (timer as Partial<NodeJS.Timeout>).unref?.();
    return timer;
  }

  private notSaved(proposal: IGuestProposal): GuestProposalResult {
    return this.answer(proposal, {
      ok: false,
      code: INVALID_CAMPAIGN_INTENT,
      reason: 'not-saved',
    });
  }

  private answer(
    proposal: IGuestProposal,
    result: CampaignIntentResult,
  ): GuestProposalResult {
    this.proposals.move(proposal.proposalId, 'answered');
    return this.proposalResult(proposal, result);
  }

  private proposalResult(
    proposal: IGuestProposal,
    result: CampaignIntentResult,
  ): GuestProposalResult {
    if (result.ok) {
      return {
        status: 'committed',
        proposalId: proposal.proposalId,
        events: result.events,
      };
    }
    if (result.code === CAMPAIGN_STALE_HEAD) {
      // The proposal was fine; the head moved under it. Calling that a
      // mechanical rejection would send the GM off to fix something that
      // needs no fixing.
      return {
        status: 'stale-head',
        proposalId: proposal.proposalId,
        refusal: result,
      };
    }
    return {
      status: 'mechanically-rejected',
      proposalId: proposal.proposalId,
      code: result.code,
      reason: result.reason,
    };
  }

  /**
   * A proposal with the campaign context the host needs to decide
   * (spec "Host GM Review Surface").
   */
  private reviewEntry(
    proposal: IGuestProposal,
    state: ICampaignAuthoritativeState,
  ): IPendingProposal {
    return {
      proposal,
      balanceAtSubmit: state.balance,
      relevantStanding: relevantStandingFor(proposal, state),
      effectSummary: describeProposalEffect(proposal),
    };
  }

  /**
   * Put a proposal in the host review queue, with a timer of its own: the
   * auto-veto, or for an unread save the next look at the log.
   */
  private enqueue(
    waiting: IPendingProposal,
    event: 'queue' | 'unread',
  ): GuestProposalResult {
    const { proposalId } = waiting.proposal;
    this.proposals.move(proposalId, event, {
      waiting,
      timer:
        event === 'unread'
          ? this.confirmLater(waiting)
          : this.armTimeout(proposalId),
    });
    this.notifyPending();
    return { status: 'pending', proposalId };
  }

  /**
   * Arm the auto-veto timer. The arbiter fires its own callback rather
   * than going through `decide()`
   * so the resulting rejection carries `reason: 'host-review-timeout'`
   * (distinguishable in the guest UI). 0 means "no timeout" — preserves
   * legacy behavior for callers that opt out.
   */
  private armTimeout(
    proposalId: string,
  ): ReturnType<typeof setTimeout> | undefined {
    if (this.timeoutMs <= 0) return undefined;
    const timer = setTimeout(() => {
      this.autoVetoForTimeout(proposalId);
    }, this.timeoutMs);
    // Node-only: don't keep the event loop alive for an idle timer.
    // (Browser builds get a no-op; jsdom respects setTimeout's return.)
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      (timer as { unref: () => void }).unref();
    }
    return timer;
  }

  /** Notify every pending-queue listener with the current snapshot. */
  private notifyPending(): void {
    const snapshot = this.getPendingProposals();
    this.listeners.forEach((listener) => {
      listener(snapshot);
    });
  }

  /** Tell subscribers a timeout (or other non-decide) result landed. */
  private notifyResolved(result: GuestProposalResult): void {
    this.resolvedListeners.forEach((listener) => {
      listener(result);
    });
  }
}

/**
 * Best-effort read of a `proposalId` off a malformed wire candidate, so a
 * `mechanically-rejected` result for an unparseable proposal can still
 * carry a correlation id for the guest's pending indicator.
 */
function readProposalId(candidate: unknown): string {
  if (
    typeof candidate === 'object' &&
    candidate !== null &&
    'proposalId' in candidate &&
    typeof (candidate as { proposalId: unknown }).proposalId === 'string'
  ) {
    return (candidate as { proposalId: string }).proposalId;
  }
  return 'malformed-proposal';
}
