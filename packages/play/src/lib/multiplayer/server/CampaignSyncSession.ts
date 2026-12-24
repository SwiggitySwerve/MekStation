/**
 * CampaignSyncSession — campaign sync session lifecycle (CO1).
 *
 * Wraps a `CampaignMatchHost` with the join / resync / disconnect
 * lifecycle the guest mirror needs (design D6). It is the campaign-tier
 * analogue of the combat replay path (`ReplayStart` / `ReplayChunk` /
 * `ReplayEnd` followed by live `Event`s):
 *
 *   - `open` registers the campaign for sharing and issues or adopts a
 *     6-char room code (the `multiplayer-server` alphabet, excluding
 *     I/O/0/1).
 *   - `joinGuest` accepts a guest with the room code, sends a
 *     `CampaignSnapshotPublished` baseline, streams the campaign event
 *     log from sequence 0, then delivers live events as the host
 *     commits them.
 *   - `resyncGuest` reconnects a guest and streams ONLY the missing
 *     tail; when the gap is larger than `RESYNC_SNAPSHOT_GAP` the host
 *     sends a fresh snapshot and resumes live streaming from there.
 *   - `hostDisconnected` pauses the session — the guest mirror is
 *     frozen and stays read-only; no campaign-tier host migration.
 *   - `evaluateScenarioLaunch` decides whether PROGRESSION (not
 *     delivery) may happen: active branch, completed correction saga,
 *     verified replacement artifacts, then every retained participant
 *     acknowledging the campaign's current revision.
 *
 * Socket wiring lives in `bindCampaignSyncConnection`: it passes the
 * verified playerId into `joinMember` / `joinGuest` / `resyncGuest`,
 * records `CampaignAck` frames via `noteParticipantAcknowledged`, and
 * consults `evaluateScenarioLaunch` before committing `AdvanceDay`.
 */

import type { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { projectCampaignForViewer } from '@/lib/campaign/sync/campaignViewerProjection';
import { generateRoomCode, normalizeRoomCode } from '@/lib/p2p/roomCodes';
import { nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import { replayCampaignMissionLaunches } from './campaignMissionLaunchReplay';
import { CampaignPauseSignal } from './CampaignPauseSignal';
import {
  evaluateCampaignProgressionClauses,
  PROGRESSION_BLOCKED_BEHIND,
  type CampaignProgressionGate,
  type ICampaignParticipantConvergence,
  type ICampaignProgressionReaders,
} from './CampaignProgressionGate';
import {
  createCampaignViewerWireGate,
  type ICampaignViewerWireGate,
} from './campaignViewerWireGate';
import {
  campaignScopeAdmits,
  type ICampaignWireViewer,
} from './campaignWireScopeBoundary';
import { ProgressionAckWait } from './progressionAckWait';

/**
 * The resync gap threshold. When a reconnecting guest is more than this
 * many events behind the current log, the host sends a fresh
 * `CampaignSnapshotPublished` baseline instead of streaming the whole
 * tail (design D6 / spec scenario "Large-gap resync receives a fresh
 * snapshot"). Sized small so the contract is easy to exercise in tests;
 * a production deploy can tune it.
 */
export const RESYNC_SNAPSHOT_GAP = 50;

/**
 * A guest connection's event sink. The session pushes campaign events
 * (replay tail + live) into it. The WebSocket upgrade handler wires one
 * sink per socket; tests wire a buffer.
 */
export type CampaignGuestSink = (event: ICampaignEvent) => void;

/** The outcome of a guest join. */
export interface ICampaignJoinResult {
  /** True when the room code resolved and the join was accepted. */
  readonly ok: boolean;
  /**
   * The baseline + replay events delivered to the guest, in ascending
   * sequence order. Empty when `ok` is false. The first event is always
   * a `CampaignSnapshotPublished` baseline.
   */
  readonly delivered: readonly ICampaignEvent[];
  /** Unsubscribe handle for the guest's live-event subscription. */
  readonly disconnect: () => void;
}

/** What recording a participant's acknowledgement did. */
export type CampaignAckOutcome =
  | 'applied'
  | 'stale'
  | 'unknown-participant'
  | 'ahead-of-delivery'
  | 'invalid-revision';

/**
 * What the session knows about one retained participant.
 *
 * `delivered` is the highest revision this session has actually HANDED
 * them; `acknowledged` is the highest they have reported applying. Held
 * in ONE record rather than in two maps so they cannot be seeded
 * independently or drift apart.
 *
 * Invariant: `acknowledged <= delivered <= the committed head`. The
 * first half is enforced by the ack guards; the second by the fact that
 * the only thing which raises `delivered` is a frame this session
 * pushed, and every such frame is already committed.
 */
interface IRetainedParticipant {
  readonly acknowledged: number;
  readonly delivered: number;
  /** The latest event of those that the viewer was shown. */
  readonly sent: number;
}

/** The outcome of a guest resync. */
export interface ICampaignResyncResult {
  /** True when the resync was accepted. */
  readonly ok: boolean;
  /**
   * The events streamed to the guest to catch it up — either the
   * missing tail, or a fresh snapshot followed by the post-snapshot
   * tail when the gap was too large.
   */
  readonly delivered: readonly ICampaignEvent[];
  /** True when a fresh snapshot was sent (large-gap path). */
  readonly snapshotted: boolean;
  /** Unsubscribe handle for the guest's live-event subscription. */
  readonly disconnect: () => void;
}

export class CampaignSyncSession {
  private readonly host: CampaignMatchHost;
  private readonly matchId: string;
  private roomCode: string | null = null;
  private readonly pause = new CampaignPauseSignal();
  onPauseChanged = this.pause.onChange;
  /**
   * How many GM connections are currently attached.
   *
   * A COUNT rather than a flag, because the GM can hold more than one
   * at a time - a second tab, or a reconnect that lands before the old
   * socket's close is processed. With a flag, closing either one paused
   * a session the GM was still sitting in.
   */
  private gmConnections = 0;
  /**
   * Whether `open` has run. Tracked separately from `roomCode` because
   * an open session may legitimately hold no invite, and `roomCode`
   * alone cannot tell "opened without one" from "not opened yet" —
   * conflating them would re-run `open` and mint a fresh code for a
   * campaign whose invite had expired.
   */
  private opened = false;
  /**
   * Retained participants, keyed to what each has been sent and what
   * each has acknowledged applying.
   *
   * A MAP rather than a set of converged/not flags, because the gate has
   * to be able to NAME who it is waiting for. It is also the retained
   * set itself: a participant is in here because they were admitted, and
   * an audited GM removal is what takes them out.
   *
   * NOTHING REMOVES ANYONE TODAY — 9.3's audited-removal command does
   * not exist. That is not merely incomplete, it is a precondition on
   * wiring this gate: a participant who leaves and never returns stays
   * retained and behind, so every subsequent launch is refused for the
   * life of the process. Removal has to land before, or with, the
   * socket wiring — never after it.
   *
   * Held in memory, so a rebuilt session starts with it empty and blocks
   * nobody until participants rejoin. That is the honest statement of
   * what this process knows — a durable retained roster is 9.1's schema
   * work, and a stored roster that disagreed with who is actually here
   * would block launches on ghosts.
   */
  private readonly retained = new Map<string, IRetainedParticipant>();
  /**
   * Live detaches currently held, keyed by the participant they deliver
   * to, so a committed removal can close the socket ALREADY IN THE ROOM
   * rather than only forgetting the seat.
   *
   * Separate from `retained` because the two answer different questions.
   * `retained` is convergence bookkeeping, and the launch gate that
   * reads it is deliberately not consulted anywhere on the delivery
   * path — so deleting from it was never going to stop delivery. This
   * map IS the delivery path's handle on a participant.
   *
   * A SET per participant, not one function: the same participant can
   * legitimately hold more than one live attachment at a time — a second
   * tab, or a reconnect that lands before the old socket's close is
   * processed, the same case `gmConnections` counts for the GM. Keeping
   * only the newest would leave the older one delivering, which is the
   * exact failure this map exists to end.
   *
   * Only IDENTIFIED attachments are held: an unnamed sink is something
   * no removal event can name, so registering it would put a row in here
   * that nothing could ever drain.
   */
  private readonly liveByParticipant = new Map<string, Set<() => void>>();
  /**
   * The receipt arm's live application views, keyed by participant: each
   * probe answers whether that view still owes its participant an
   * acknowledgement of work it holds. The receipt arm never joins through
   * `joinMember`, so `retained` has no row for it to read.
   */
  private readonly applicationViews = new Map<string, Set<() => boolean>>();
  private readonly progressionAckWait = new ProgressionAckWait();
  private readonly progressionReaders: ICampaignProgressionReaders | undefined;

  constructor(
    host: CampaignMatchHost,
    options: {
      readonly matchId?: string;
      readonly progressionReaders?: ICampaignProgressionReaders;
    } = {},
  ) {
    this.host = host;
    this.matchId = options.matchId ?? host.campaignId;
    this.progressionReaders = options.progressionReaders;
  }

  /**
   * Open the campaign for co-op. Commits the baseline snapshot through
   * the host, registers the campaign for sharing, and issues or adopts
   * a 6-char room code. Returns the issued code. Idempotent — a second
   * `open` returns the already-issued code.
   */
  open = async (roomCode?: string): Promise<string> => {
    if (this.roomCode !== null) {
      return this.roomCode;
    }
    await this.ensureHostOpen();
    // Room code: same alphabet as `multiplayer-server` (I/O/0/1
    // excluded - `generateRoomCode` already enforces it).
    this.roomCode = roomCode ? normalizeRoomCode(roomCode) : generateRoomCode();
    return this.roomCode;
  };

  /**
   * Open a campaign whose invite has ALREADY expired - the state a
   * campaign is in after its match launched and the store cleared the
   * code (`clearRoomCode`).
   *
   * Deliberately a separate entry point rather than a nullable argument
   * to `open`, because `open` always ends with a LIVE invite: minting
   * one here would let rehydrating a launched campaign re-open the door
   * that launching closed. Members still join through `joinMember`;
   * newcomers presenting the old code do not.
   */
  openWithoutInvite = async (): Promise<void> => {
    await this.ensureHostOpen();
  };

  /**
   * Commit the baseline `CampaignSnapshotPublished` as sequence 0 so
   * the log always opens with a replayable baseline. Idempotent, and
   * tracked by `opened` rather than by `roomCode` so an invite-less
   * session still counts as open.
   */
  private ensureHostOpen = async (): Promise<void> => {
    if (this.opened) return;
    await this.host.open();
    this.opened = true;
  };

  /** The issued room code, or `null` before `open`. */
  getRoomCode = (): string | null => {
    return this.roomCode;
  };

  /** Whether the session is paused (host disconnected). */
  isPaused = this.pause.isPaused;

  /**
   * The GM's connection arrived. Clears a pause left by their previous
   * one dropping.
   *
   * Only the GM's own reconnection resumes: the caller decides who this
   * is by comparing the connection's VERIFIED principal to the
   * registered host, so a tactical player cannot reach this by claiming
   * to be one.
   */
  noteGmConnected = (): void => {
    this.gmConnections += 1;
    this.pause.setPaused(false);
  };

  /**
   * The GM's connection dropped. The session pauses; nobody is promoted.
   *
   * Distinct from `hostDisconnected`, which is TERMINAL - it closes the
   * host, so nothing can resume afterwards. This is the recoverable
   * case: authority stays with the absent GM and waits for them, which
   * is the whole point of not promoting anyone.
   *
   * A no-op when no GM connection is attached, so a stray close from a
   * connection that never held GM authority cannot pause the session.
   */
  /**
   * Pause a session that is being rebuilt rather than created - after a
   * restart, or after the registry evicted it.
   *
   * This is what makes the GM-loss pause survive a process restart, and
   * it does so WITHOUT a stored flag. A stored flag can disagree with
   * reality; this cannot, because it states the reality directly: a
   * rebuilt session has no GM connection attached, so the GM is absent,
   * so the campaign is paused. Their next connection clears it.
   *
   * A freshly CREATED session does not call this. The GM is the one
   * creating it and their socket follows immediately, and starting that
   * case paused would refuse a guest who arrives in between.
   */
  pauseUntilGmReturns = (): void => {
    this.pause.setPaused(true);
  };

  noteGmDisconnected = (): void => {
    if (this.gmConnections === 0) return;
    this.gmConnections -= 1;
    // Paused only when the LAST one goes. The GM is absent when none of
    // their connections remain, not when one of several closes.
    if (this.gmConnections === 0) this.pause.setPaused(true);
  };

  /**
   * Accept a guest joining with a room code. On success the session:
   *   1. delivers a fresh `CampaignSnapshotPublished` baseline,
   *   2. streams the campaign event log from sequence 0,
   *   3. subscribes the guest's sink for live events.
   *
   * The baseline is delivered FIRST so a guest can seed its mirror
   * before any incremental event lands (spec scenario "Guest join
   * receives a baseline then the log").
   *
   * A wrong room code rejects with `ok: false` and delivers nothing.
   */
  /** The wire viewer for a sink: its proven participant, and whether that is the GM. */
  private wireViewer(participantId?: string): ICampaignWireViewer {
    return {
      participantId: participantId ?? null,
      isGm:
        participantId !== undefined &&
        participantId === this.host.getHostPlayerId(),
    };
  }

  /**
   * The single wire application point (umbrella 11.1 and 12.1, U94): every
   * campaign log frame for one recipient passes this gate BEFORE
   * serialization. It withholds a frame whose scope the recipient is not
   * admitted to, and a full-state `CampaignSnapshotPublished` that
   * `campaignBaselineReachesViewer` refuses - the law the join baseline
   * and the grant arm apply. The latch that law reads is seeded by the
   * caller from the campaign log (`seed`: the events before each snapshot's
   * sequence) and set by every frame the gate itself withholds.
   *
   * Withheld frames still advance delivery bookkeeping: `noteDelivered`
   * runs for every settled frame regardless of admission, and
   * deliberately: a participant will never receive a fact the gate holds
   * back, and convergence must not wait forever on it (the 11.1 trade-off
   * owned by the delegated delivery-epoch change; recorded in the
   * receipts). It runs when a frame is settled, after the sink took it,
   * so the ack guard never accepts a frame that was not yet sent.
   */
  private admitToWire(
    sink: CampaignGuestSink,
    participantId: string | undefined,
  ): ICampaignViewerWireGate {
    return createCampaignViewerWireGate(
      this.wireViewer(participantId),
      sink,
      (event, sent) => {
        if (participantId !== undefined) {
          this.noteDelivered(participantId, event.sequence, sent);
        }
      },
    );
  }

  /**
   * The ONE live-delivery attach point (finding #12, delivery
   * unification). Every join arm — the host connection, a rejoining
   * member, and the room-code guest served through grants — registers
   * its socket sink here, so which arm admitted a client can no longer
   * decide whether a committed event reaches them. Before this, the
   * host arm subscribed an UNSCOPED sink directly on the host and the
   * grant arm subscribed projection wakeups that pushed no raw frames;
   * a committed command could then reach one arm's clients and not
   * another's, which is exactly the live failure the finding recorded.
   *
   * Admission runs per recipient through `admitToWire` (the GM viewer
   * admits every scope and every baseline, so host delivery is unchanged
   * in content). Delivery bookkeeping advances regardless of admission —
   * the recorded 11.1 trade-off: a withheld fact must not make
   * convergence wait forever.
   *
   * Subscribes first, then reads the campaign log once and seeds the
   * gate's latch from it, so a full-state checkpoint published later (the
   * live host adopting a PUT save, `adoptSavedCheckpoint`) is judged
   * against everything this viewer was withheld before attaching. A
   * snapshot published before that read returns waits, with every frame
   * after it, until the seed settles them in order. A failed read seeds the
   * latch as set: frames keep flowing, no full-state snapshot reaches a
   * restricted viewer.
   */
  attachLiveParticipant = (
    rawSink: CampaignGuestSink,
    participantId?: string,
  ): (() => void) => {
    const gate = this.admitToWire(rawSink, participantId);
    const detach = this.subscribeLive(gate, participantId);
    void this.host
      .getEventLog()
      .getCampaignEvents(0)
      .then(
        (history) => gate.seed(history),
        (error: unknown) => {
          logger.warn(
            'campaign live attach could not read the log to seed its baseline latch',
            error,
          );
          gate.seed(null);
        },
      );
    return detach;
  };

  /**
   * Subscribe `gate` to the host's committed events and register the
   * detach under the participant. `joinMember` and `resyncGuest` pass the
   * gate their hydration already seeded and stepped, so its latch carries
   * on from the frames they streamed.
   */
  private subscribeLive(
    gate: ICampaignViewerWireGate,
    participantId: string | undefined,
  ): () => void {
    const unsubscribe = this.host.subscribe((event) => gate.offer(event));
    if (participantId === undefined) return unsubscribe;

    // Registered under the participant so a committed removal can find
    // it. The returned detach DEREGISTERS ITSELF as well as
    // unsubscribing: the caller's own cleanup (the socket's
    // `cleanupFns`, run on disconnect) is the normal way this ends, and
    // without the deregistration every reconnect would leave a dead
    // entry behind for a removal to drain.
    const attached = this.liveByParticipant.get(participantId) ?? new Set();
    const detach = (): void => {
      attached.delete(detach);
      if (attached.size === 0) this.liveByParticipant.delete(participantId);
      unsubscribe();
      // A waiting progression re-judges now: a participant who left is no
      // longer in flight, so it is refused without sitting out the wait.
      this.progressionAckWait.notify();
    };
    attached.add(detach);
    this.liveByParticipant.set(participantId, attached);
    return detach;
  }

  /**
   * Retain a participant whose BASELINE was hydrated outside this
   * session - the grant arm, whose snapshot is the scoped projection
   * rather than the session baseline. Seeded converged at the revision
   * their hydration reflects, exactly as `joinMember` seeds its own
   * members; without this the launch gate never waited on grant-arm
   * clients at all (the bookkeeping half of finding #12), so they could
   * be arbitrarily far behind while progression read as converged.
   *
   * Never the GM, for the same reason `joinMember` refuses to retain
   * them. Plain assignment, for `joinMember`'s rehydration reason.
   */
  retainHydratedParticipant = (
    participantId: string,
    revision: number,
  ): void => {
    if (participantId === this.host.getHostPlayerId()) return;
    this.retained.set(participantId, {
      acknowledged: revision,
      delivered: revision,
      sent: revision,
    });
  };

  joinGuest = async (
    roomCode: string,
    sink: CampaignGuestSink,
    participantId?: string,
  ): Promise<ICampaignJoinResult> => {
    if (
      this.roomCode === null ||
      normalizeRoomCode(roomCode) !== this.roomCode
    ) {
      return { ok: false, delivered: [], disconnect: () => {} };
    }
    return this.joinMember(sink, participantId);
  };

  /**
   * Admit a participant whose right to be here was established
   * elsewhere — a durable campaign-session membership — and hydrate
   * them exactly as an invited guest.
   *
   * Separate from `joinGuest` because the invite and the membership
   * answer different questions. Expressing the member path in terms of
   * the invite made expiring the invite lock out the people already
   * inside, which is the opposite of what expiry is for.
   *
   * Refuses on a session that never opened, or one paused by the host
   * leaving: there is no live campaign to hydrate from, and that is a
   * different answer from "you are not a member".
   *
   * `participantId` — when the caller has PROVED who this is — retains
   * the participant for the progression gate, and makes this connection
   * the thing that records what they were delivered. Omitting it
   * hydrates exactly as before and retains nobody, so an unidentified
   * sink can never become something a launch waits on.
   */
  joinMember = async (
    rawSink: CampaignGuestSink,
    participantId?: string,
    lastSeq?: number,
  ): Promise<ICampaignJoinResult> => {
    // A rejoin from a sequence the log holds, no further back than
    // `RESYNC_SNAPSHOT_GAP`, gets the events after it and no baseline. It
    // only reads, so a paused session serves it too.
    const gap =
      lastSeq === undefined
        ? undefined
        : (await this.currentRevision()) - lastSeq;
    const resume =
      gap !== undefined && gap >= 0 && gap <= RESYNC_SNAPSHOT_GAP
        ? lastSeq
        : undefined;
    if (!this.opened || (resume === undefined && this.isPaused())) {
      return { ok: false, delivered: [], disconnect: () => {} };
    }
    const gate = this.admitToWire(rawSink, participantId);

    const delivered: ICampaignEvent[] = [];
    const buffered: ICampaignEvent[] = [];
    const liveUnsub = this.host.subscribe((event) => buffered.push(event));
    const revision = resume ?? (await this.currentRevision());
    const history = await this.host.getEventLog().getCampaignEvents(0);
    gate.seed(history);
    if (resume === undefined) {
      const baseline = this.buildBaselineEvent(
        revision,
        participantId,
        history,
      );
      delivered.push(baseline);
      // Already projected for this viewer and not a log event: the gate
      // does not step on it.
      rawSink(baseline);
      const viewer = this.wireViewer(participantId);
      replayCampaignMissionLaunches(
        history,
        revision,
        (scope) => campaignScopeAdmits(scope, viewer),
        rawSink,
        delivered,
      );
    } else if (
      participantId !== undefined &&
      participantId !== this.host.getHostPlayerId()
    ) {
      // Retained before the tail, so each frame moves its marks.
      this.retained.set(participantId, {
        acknowledged: resume,
        delivered: resume,
        sent: resume,
      });
    }

    // The highest revision this join actually handed the participant.
    // The baseline IS `revision`; the tail can carry more when the host
    // commits while we are reading it.
    let deliveredRevision = revision;
    const seen = new Set<number>();
    const tail = await this.host.getEventLog().getCampaignEvents(revision + 1);
    for (const event of [...tail, ...buffered]) {
      if (event.sequence <= revision || seen.has(event.sequence)) continue;
      seen.add(event.sequence);
      delivered.push(event);
      gate.offer(event);
      if (event.sequence > deliveredRevision)
        deliveredRevision = event.sequence;
    }
    liveUnsub();

    if (
      resume === undefined &&
      participantId !== undefined &&
      participantId !== this.host.getHostPlayerId()
    ) {
      // A member is converged the moment they are hydrated: the baseline
      // they were handed IS `revision`, so seeding here rather than at
      // their first acknowledgement stops someone who just walked in from
      // blocking a launch they are not behind on. AFTER the frames rather
      // than before them, so a sink that throws part-way leaves nobody
      // retained-and-converged for a hydration that never completed.
      //
      // Plain assignment, not a max: a re-join reads the CURRENT head
      // and the head never falls, so rehydration can only raise this.
      // Guarding a fall that cannot happen made a bad value permanent.
      //
      // Never the GM: since the delivery unification the host arm
      // hydrates through this method too, and retaining the campaign's
      // own authority would gate the GM's next command on the GM's
      // acknowledgement of their previous one - the authority waiting
      // for itself.
      this.retained.set(participantId, {
        acknowledged: revision,
        delivered: deliveredRevision,
        sent: deliveredRevision,
      });
    }

    const unsubscribe = this.subscribeLive(gate, participantId);

    return { ok: true, delivered, disconnect: unsubscribe };
  };

  /**
   * Resync a reconnecting guest from its last-received sequence.
   *
   *   - Small gap: stream only events with `sequence > lastSeq` (spec
   *     scenario "Guest resync streams only the missing tail").
   *   - Large gap (`> RESYNC_SNAPSHOT_GAP` events behind): send a fresh
   *     `CampaignSnapshotPublished` baseline, then resume live streaming
   *     from after it (spec scenario "Large-gap resync receives a fresh
   *     snapshot").
   *
   * `participantId` — when the caller has PROVED who this is — raises
   * their delivered watermark for the frames this path actually streams.
   * Omitting it leaves the watermark where the previous connection
   * stopped, so an acknowledgement of the tail is refused
   * `ahead-of-delivery`. This path does not reseed `acknowledged`: a
   * reconnecting participant stays behind until they ack the tail.
   */
  resyncGuest = async (
    lastSeq: number,
    rawSink: CampaignGuestSink,
    participantId?: string,
  ): Promise<ICampaignResyncResult> => {
    const gate = this.admitToWire(rawSink, participantId);
    if (this.roomCode === null) {
      return {
        ok: false,
        delivered: [],
        snapshotted: false,
        disconnect: () => {},
      };
    }

    const highest = await this.host.getEventLog().nextSequence();
    const gap = highest - 1 - lastSeq;
    const delivered: ICampaignEvent[] = [];

    if (gap > RESYNC_SNAPSHOT_GAP) {
      // Buffer before choosing the baseline cut, just as joinMember does.
      const buffered: ICampaignEvent[] = [];
      const liveUnsub = this.host.subscribe((event) => buffered.push(event));
      try {
        const revision = await this.currentRevision();
        const history = await this.host.getEventLog().getCampaignEvents(0);
        const baseline = this.buildBaselineEvent(
          revision,
          participantId,
          history,
        );
        gate.seed(history);
        delivered.push(baseline);
        rawSink(baseline);
        if (participantId !== undefined) {
          this.noteDelivered(participantId, revision, true);
        }
        const viewer = this.wireViewer(participantId);
        replayCampaignMissionLaunches(
          history,
          revision,
          (scope) => campaignScopeAdmits(scope, viewer),
          rawSink,
          delivered,
        );
        const seen = new Set<number>();
        const tail = await this.host
          .getEventLog()
          .getCampaignEvents(revision + 1);
        for (const event of [...tail, ...buffered]) {
          if (event.sequence <= revision || seen.has(event.sequence)) continue;
          seen.add(event.sequence);
          delivered.push(event);
          gate.offer(event);
        }
        return {
          ok: true,
          delivered,
          snapshotted: true,
          disconnect: this.subscribeLive(gate, participantId),
        };
      } finally {
        liveUnsub();
      }
    }

    // Small-gap path — stream only the missing tail (sequence > lastSeq).
    // The whole log is read so the gate's latch sees what this viewer was
    // withheld before lastSeq; only the tail is offered.
    const history = await this.host.getEventLog().getCampaignEvents(0);
    gate.seed(history);
    for (const event of history) {
      if (event.sequence <= lastSeq) continue;
      delivered.push(event);
      gate.offer(event);
    }
    const unsubscribe = this.subscribeLive(gate, participantId);
    return { ok: true, delivered, snapshotted: false, disconnect: unsubscribe };
  };

  /**
   * Raise a retained participant's delivered watermark. Called after an
   * event is offered to an identified sink. `sent` is false when the
   * viewer may not see it: it can never be acknowledged, so a participant
   * who has acknowledged everything sent to them counts as caught up.
   *
   * A no-op for someone not retained: an unidentified sink and a departed
   * participant both have no ledger row to raise, and inventing one here
   * would put somebody into the set a launch waits on without anybody
   * having admitted them.
   *
   * No monotonic clamp, because a fall cannot happen: the host commits
   * sequences in ascending order and this only ever sees the sequence it
   * was just handed, so a second connection for the same participant
   * re-sets the same number rather than a lower one. A clamp here would
   * be unreachable code that no test could ever turn red — which is the
   * shape of the `Math.max` this file used to carry.
   */
  private noteDelivered = (
    participantId: string,
    sequence: number,
    sent: boolean,
  ): void => {
    const entry = this.retained.get(participantId);
    if (entry === undefined) return;
    const caughtUp = !sent && entry.acknowledged >= entry.sent;
    this.retained.set(participantId, {
      acknowledged: caughtUp ? sequence : entry.acknowledged,
      delivered: sequence,
      sent: sent ? sequence : entry.sent,
    });
    if (caughtUp) this.progressionAckWait.notify();
  };

  /**
   * Record that a retained participant has applied campaign revision
   * `revision`. Monotonic — a late frame from a superseded connection
   * cannot un-converge a participant who has already caught up.
   *
   * Refused in three cases, each of which would otherwise turn the
   * launch gate into advice:
   *
   *   - `unknown-participant` — the caller is not in the retained set, so
   *     a stranger cannot add themselves to the set a launch waits on.
   *   - `invalid-revision` — the claim is not a revision number at all.
   *     `NaN` is the case that matters: every comparison against it is
   *     false, so without this check it slipped BOTH remaining guards,
   *     was stored, and then compared false against the required
   *     revision forever — a participant who had acknowledged nothing
   *     read as permanently converged, and no rejoin could repair it.
   *   - `ahead-of-delivery` — the claim runs past the highest revision
   *     this session actually HANDED that participant.
   *
   * The ceiling is the per-participant watermark, not the commit head,
   * and the name is honest again because of it. Against the head — which
   * is what it checked while still called `ahead-of-delivery` — a
   * participant this session had sent nothing at all converged by naming
   * a number every client knows. Delivery is the strongest fact a server
   * has: it can witness what it sent, never what a client applied. The
   * watermark is always at or below the head, so this subsumes the old
   * check rather than sitting beside it.
   *
   * The caller is responsible for having PROVED the participant's
   * identity first; this records a cursor, it does not authorize one.
   */
  noteParticipantAcknowledged = (
    participantId: string,
    revision: number,
  ): CampaignAckOutcome => {
    const entry = this.retained.get(participantId);
    if (entry === undefined) return 'unknown-participant';
    if (!Number.isInteger(revision) || revision < 0) return 'invalid-revision';
    if (revision > entry.delivered) return 'ahead-of-delivery';
    if (revision <= entry.acknowledged) return 'stale';
    // Nothing after the last event sent can be acknowledged by name.
    const acknowledged = revision >= entry.sent ? entry.delivered : revision;
    this.retained.set(participantId, { ...entry, acknowledged });
    this.progressionAckWait.notify();
    return 'applied';
  };

  /**
   * Register a receipt-arm application view for `participantId`. `owes`
   * answers whether the view holds work its participant has yet to
   * acknowledge; the returned function deregisters it. Either way a
   * waiting progression re-judges.
   */
  trackApplicationView = (
    participantId: string,
    owes: () => boolean,
  ): (() => void) => {
    const views = this.applicationViews.get(participantId) ?? new Set();
    views.add(owes);
    this.applicationViews.set(participantId, views);
    return () => {
      views.delete(owes);
      if (views.size === 0) this.applicationViews.delete(participantId);
      this.progressionAckWait.notify();
    };
  };

  /**
   * A receipt-arm acknowledgement reached its end - committed, or refused,
   * found stale or abandoned - so its view no longer owes it; a waiter
   * re-judges now.
   */
  noteApplicationSettled = (): void => {
    this.progressionAckWait.notify();
  };

  /**
   * The ONE progression evaluation step both doors share - the legacy
   * gate (`evaluateScenarioLaunch`) and the guarded durable launch view.
   * `evaluate` runs the caller's gate; `behindOf` names the participants
   * a verdict refuses for being behind. When every one of them has the
   * head in flight - handed to a live connection, not yet acknowledged -
   * this waits for those acknowledgements (`progressionAckWait.ts`);
   * otherwise, and when the wait runs out, the verdict comes back as is.
   * A `duplicate` of a command already committed never waits (master
   * ruling 3): its answer stays the one it got before the wait existed.
   */
  evaluateProgression = async <T>(
    evaluate: () => Promise<T>,
    behindOf: (verdict: T) => readonly string[] | null,
    duplicate: boolean,
  ): Promise<T> =>
    duplicate
      ? evaluate()
      : this.progressionAckWait.evaluate({
          evaluate,
          behindOf,
          inFlight: this.acknowledgementInFlight,
        });

  /**
   * Legacy arm: live, handed the head, and short of it. Receipt arm: a
   * live application view still owes it an acknowledgement.
   */
  private acknowledgementInFlight = async (
    participantId: string,
  ): Promise<boolean> => {
    for (const owes of this.applicationViews.get(participantId) ?? []) {
      if (owes()) return true;
    }
    const entry = this.retained.get(participantId);
    if (entry === undefined || !this.liveByParticipant.has(participantId)) {
      return false;
    }
    const head = await this.currentRevision();
    return entry.delivered >= head && entry.acknowledged < head;
  };

  /**
   * Apply an already-committed audited removal to the convergence set
   * AND to live delivery.
   *
   * The removal event is the authority: callers cannot name a participant
   * directly, which keeps retained-set mutation coupled to the append-only
   * audit record. Deleting a missing entry is intentionally idempotent so a
   * recovery pass can heal a commit-before-revocation crash window.
   *
   * Both halves, because revocation that closed only the durable doors
   * left the socket already in the room delivering: every later scoped
   * read and every rejoin was refused, while a removed participant who
   * simply did not disconnect went on receiving committed campaign
   * facts. Forgetting the seat is not the same act as detaching the
   * sink, and `retained` never was the delivery gate.
   *
   * This does NOT close the socket — the session holds sinks, not
   * sockets, so it can stop delivering and cannot send a typed close.
   * A removed member's connection goes quiet and is refused by name on
   * its next authenticated frame.
   */
  /** Whether this participant has a live view of the session right now. */
  isParticipantAttached = (participantId: string): boolean =>
    this.liveByParticipant.has(participantId) ||
    this.applicationViews.has(participantId);

  applyCommittedParticipantRemoval = (
    event: ICampaignEvent<'ParticipantRemoved'>,
  ): void => {
    const { participantId } = event.payload;
    this.retained.delete(participantId);
    const attached = this.liveByParticipant.get(participantId);
    if (attached === undefined) return;
    // Copied before draining: each detach removes itself from this set,
    // and mutating it under its own iteration is what makes a
    // second-tab case skip an attachment.
    for (const detach of Array.from(attached)) detach();
    this.liveByParticipant.delete(participantId);
  };

  /**
   * Decide whether the campaign may progress to the next scenario.
   *
   * Committed events keep flowing to whoever can take them — this gate
   * is deliberately not consulted anywhere on the delivery path — but a
   * scenario launch requires every RETAINED participant to have reached
   * the campaign's current revision, and the refusal names them so the
   * reason is showable rather than a disabled button with no
   * explanation.
   *
   * What actually blocks is narrower than "reconnecting or behind": a
   * participant who reconnects through `joinMember` is re-hydrated at
   * the current head and so converges with no acknowledgement at all.
   * What blocks is a participant who is ABSENT while the campaign moves
   * on, or present and short of the head.
   *
   * Extra clauses (active branch, completed saga, verified replacement
   * artifacts) run first when readers are injected. Convergence stays
   * last so a campaign that is still replacing an outcome cannot hide
   * behind a "everyone caught up" answer, and so existing behind rows
   * keep their meaning once those clauses pass.
   *
   * It does not consult `paused` or `opened`, so it returns `ok` on a
   * session whose GM has gone — the GM-loss refusal is its own guard
   * (`refusedWhilePaused` in `bindCampaignSyncConnection.ts`, umbrella
   * 9.3) and duplicating it here would give two places to keep in step.
   * A caller must apply BOTH.
   *
   * The required revision is read LIVE from the log head rather than
   * cached, for the same reason `getParticipationRecords` filters
   * against current roster state: a stored copy is a claim that has to
   * be kept in step with reality, and this states the reality directly.
   *
   * WIRING — the revision the acknowledgement carries must live in the
   * log-head number space this gate reads (`nextSequence() - 1`). The
   * two sources that do are the baseline event's `payload.revision`
   * handed back by `joinMember`, and the `sequence` of each campaign
   * event the client then applies. `ICampaignHostRegistryEntry.revision`
   * — and so the `revision` captured by
   * `captureCampaignConnectionBaseline` — is NOT one: it is sampled once
   * at registration and only `advanceRevision` moves it, which no
   * production code calls (`campaignParticipationFreshness.ts` records
   * the same fact for participation admission). Feeding the gate that
   * number refuses every launch from the first committed event onward.
   */
  evaluateScenarioLaunch = async (): Promise<CampaignProgressionGate> => {
    const requiredRevision = await this.currentRevision();
    const clauseRefusal = evaluateCampaignProgressionClauses({
      campaignId: this.host.campaignId,
      requiredRevision,
      readers: this.progressionReaders,
    });
    if (clauseRefusal !== null) return clauseRefusal;
    const behind: ICampaignParticipantConvergence[] = [];
    this.retained.forEach((entry, participantId) => {
      if (entry.acknowledged < requiredRevision) {
        behind.push({
          participantId,
          acknowledgedRevision: entry.acknowledged,
        });
      }
    });
    if (behind.length === 0) return { ok: true, requiredRevision };
    return {
      ok: false,
      reason: PROGRESSION_BLOCKED_BEHIND,
      requiredRevision,
      behind,
    };
  };

  /**
   * The participants who have applied everything, for a caller outside
   * the socket: the GM, whose own commands are never waited for, and every
   * retained participant at the head, after the same wait for
   * acknowledgements in flight.
   */
  convergedParticipants = async (): Promise<ReadonlySet<string>> => {
    const gate = await this.evaluateProgression(
      this.evaluateScenarioLaunch,
      (verdict) =>
        verdict.ok ? null : verdict.behind.map((row) => row.participantId),
      false,
    );
    const converged = new Set([
      this.host.getHostPlayerId(),
      ...Array.from(this.retained.keys()),
    ]);
    if (!gate.ok) {
      for (const row of gate.behind) converged.delete(row.participantId);
    }
    return converged;
  };

  /**
   * The highest sequence the host has committed — the campaign's current
   * revision. `nextSequence` is the NEXT number to be handed out, so the
   * committed head is one below it, floored at 0 for a log that has not
   * opened yet.
   */
  private currentRevision = async (): Promise<number> => {
    return Math.max(0, (await this.host.getEventLog().nextSequence()) - 1);
  };

  /**
   * The host disconnected. The session pauses: the room code stops
   * resolving for new joins, the host is closed (rejecting any further
   * intent with `session-closed`), and the guest mirror — already
   * read-only — is frozen. No campaign-tier host migration (design D6).
   */
  hostDisconnected = (): void => {
    this.pause.setPaused(true);
    this.roomCode = null;
    this.host.close();
  };

  /**
   * Build the framing `CampaignSnapshotPublished` event delivered as a
   * guest's baseline, PROJECTED for the viewer receiving it (umbrella
   * 12.1). The framing `sequence` is `-1` so it is unambiguously a
   * baseline frame and can never collide with a real log event
   * (sequence 0+) — the guest's `applySnapshot` adopts the payload
   * wholesale regardless of sequence.
   *
   * This used to serialize `host.buildSnapshotPayload()` — the FULL
   * folded authoritative state — to every admitted viewer. The 11.1
   * boundary filters EVENTS, so a gm-scoped fact was withheld from a
   * player's live stream and then handed to them anyway, folded into the
   * baseline they hydrate from: the withheld fact's EFFECT arrived even
   * though the fact did not. `projectCampaignStreamForGrant` had already
   * reasoned this through for the grant arm; this is the legacy arm
   * joining it on the shared contract rather than keeping a second
   * policy.
   *
   * Only the STATE is projected. `matchId` and `revision` stay as they
   * were: the legacy client resumes by that number and the ack gate
   * reads it, and replacing the journal sequence with delivery-space
   * numbering is the deferral recorded in `campaignWireScopeBoundary`,
   * owned elsewhere. Narrowing the state does not touch it.
   *
   * `savedThrough` is the revision the campaign's saved row includes
   * (2.3.61): a host whose row is behind `revision` reads "Unsaved
   * changes" after the fold rather than "Saved".
   */
  private buildBaselineEvent(
    revision: number,
    participantId: string | undefined,
    events: readonly ICampaignEvent[],
  ): ICampaignEvent<'CampaignSnapshotPublished'> {
    const viewer = this.wireViewer(participantId);
    // `events` is the whole log, not the host's cached state: the fold has
    // to be of the events this viewer may see, and only the log carries
    // scopes.
    const projection = projectCampaignForViewer(
      this.host.campaignId,
      events,
      (scope) => campaignScopeAdmits(scope, viewer),
    );
    return freezeCampaignEvent({
      type: 'CampaignSnapshotPublished',
      sequence: -1,
      campaignId: this.host.campaignId,
      ts: nowIso(),
      authorPlayerId: this.host.getHostPlayerId(),
      // The baseline of what THIS viewer may see. A viewer admitted to
      // every scope folds the whole log, which is the host's own state.
      scope: 'campaign',
      payload: {
        state: projection.state,
        matchId: this.matchId,
        revision,
        savedThrough: this.host.savedThroughAt(revision),
      },
    });
  }
}
