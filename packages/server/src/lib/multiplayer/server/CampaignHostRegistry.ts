import type { ICampaignParticipationRecord } from '@/lib/campaign/coop/campaignForceRecords';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { GmArbitrationMode } from '@/types/campaign/CoopCampaign';
import type { MissionHostChoices } from '@/types/multiplayer/Protocol';

import { sourceRowMarketIntentContext } from '@/lib/campaign/authority/campaignSourceMarketContext';
import {
  foldMissionForces,
  missionForcesOf,
  missionParticipation,
  type MissionForces,
} from '@/lib/campaign/coop/missionForces';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignReads';
import {
  listActiveCampaignSessionParticipants,
  listCampaignSeats,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  readCampaignSessionState,
  writeCampaignSessionActiveBranch,
  writeCampaignSessionReadinessRevision,
} from '@/services/campaignPersistence/CampaignSessionStateStore';
import { isDeletedCampaign } from '@/services/campaignPersistence/campaignTraces';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { parseCampaignCoopSnapshot } from '@/types/campaign/campaignCoopSnapshot';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

function sqliteReady(): boolean {
  return getSQLiteService().isInitialized();
}

import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';

import { CampaignGmArbiter } from '@/lib/multiplayer/server/CampaignGmArbiter';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import {
  participationIsFresh,
  savedCampaignStaysHome,
} from '@/lib/multiplayer/server/campaignParticipationFreshness';
import { CampaignSyncSession } from '@/lib/multiplayer/server/CampaignSyncSession';
import { isMatchNotFound } from '@/lib/multiplayer/server/IMatchStore';

import type { CampaignEventStoreDurability } from './getCampaignEventStore';

import { createDurableCampaignProgressionReaders } from './campaignProgressionReaders.durable';
import { selectCampaignEventStore } from './getCampaignEventStore';
import {
  getDefaultMatchStore,
  openDatabaseOfDurableMatches,
} from './getDefaultMatchStore';

const MAX_RECONCILED_BATTLE_IDS = 2048;

/** The campaign was stored here and has been deleted, so it has no host. */
class CampaignDeletedError extends Error {
  constructor() {
    super('This campaign was deleted, so it cannot be hosted.');
  }
}

/** How long a session with nobody connected stays in memory. */
export const IDLE_SESSION_MS = 30 * 60 * 1000;

/** How often a host somebody is connected to looks for another process's orders. */
export const FOLLOW_LOG_MS = 1000;

export type EndCampaignSessionResult =
  | 'ended'
  | 'battle-in-progress'
  | 'battle-not-recorded';

export const BATTLE_NOT_RECORDED =
  'The last battle could not be recorded on this campaign. Check that the campaign can be saved, then try again.';

const HOSTED = {
  CAMPAIGN_ALREADY_HOSTED:
    'This campaign is already open for other players. Go on in that session, or end it first.',
  CAMPAIGN_BATTLE_IN_PROGRESS:
    'A battle from an earlier session of this campaign is still being fought. Finish it first.',
  CAMPAIGN_BATTLE_NOT_RECORDED: BATTLE_NOT_RECORDED,
} as const;

/** Another session of the campaign keeps this one from opening. */
export class CampaignHostedError extends Error {
  constructor(readonly code: keyof typeof HOSTED) {
    super(HOSTED[code]);
    this.name = 'CampaignHostedError';
  }
}

/** By name: the registry can come from another module graph than the caller. */
export function isCampaignHosted(error: unknown): error is CampaignHostedError {
  return error instanceof Error && error.name === 'CampaignHostedError';
}

/**
 * Whether the creation of a stored co-op session was finished; see
 * `coopOpensWithSeat`. A seat that was revoked since still says that it was.
 */
function wasOpened(
  { coopOpensWithSeat, matchId }: IMatchMeta,
  campaignId: string,
): boolean {
  return (
    !coopOpensWithSeat ||
    listCampaignSeats(campaignId).some(
      ({ seat, sessionId }) => seat === 'gm' && sessionId === matchId,
    )
  );
}

export interface ICampaignHostRegistrationSnapshot {
  readonly campaignId: string;
  readonly hostPlayerId: string;
  /** The invite, or `null` to register with it already expired. */
  readonly roomCode: string | null;
  readonly state: ICampaignAuthoritativeState;
  readonly revision?: number;
  readonly arbitrationMode?: GmArbitrationMode;
}

export interface ICampaignHostRegistryEntry {
  readonly matchId: string;
  readonly campaignId: string;
  /** The invite this entry opened with, or `null` once expired. */
  readonly roomCode: string | null;
  readonly revision: number;
  /** Null means the genesis/default branch. */
  readonly activeBranch: string | null;
  readonly hostPlayerId: string;
  readonly host: CampaignMatchHost;
  readonly syncSession: CampaignSyncSession;
  readonly arbiter: CampaignGmArbiter;
  /**
   * Which log this campaign's events are actually going to. Exposed so a
   * diagnostic or recovery path cannot mistake a dev process's ephemeral
   * adapter for authority it can rebuild from.
   */
  readonly eventStoreDurability: CampaignEventStoreDurability;
  /**
   * Who brings which force to the mission, read from the campaign's record;
   * see `missionForces`.
   */
  readonly getParticipationRecords: (
    missionId: string,
  ) => readonly ICampaignParticipationRecord[];
  /**
   * What the host chose for a mission's battle, while this session runs. The
   * host's page holds the choices and says them again when it connects.
   */
  readonly getHostChoices: (missionId: string) => MissionHostChoices;
  /** Returns whether they changed, or are the first of a battle. */
  readonly setHostChoices: (
    missionId: string,
    choices: MissionHostChoices,
  ) => boolean;
  /** For a mission just launched: its next battle has its own choices. */
  readonly forgetHostChoices: (missionId: string) => void;
  readonly advanceRevision: (next: number) => void;
  readonly setActiveBranch: (next: string | null) => void;
  readonly hasReconciledBattle: (matchId: string) => boolean;
  readonly recordReconciledBattle: (matchId: string) => void;
  /** Undo a record whose reconcile then failed, so a retry is admitted. */
  readonly clearReconciledBattle: (matchId: string) => void;
  /**
   * Count one connection in. The returned release counts it out, once; the
   * session is let go IDLE_SESSION_MS after the last one left.
   */
  readonly connect: () => () => void;
  /**
   * Hear that the host ended this session, before its host closes, or with a
   * `refusal` that the campaign takes no co-op for now; see `stopUnsettled`.
   */
  readonly subscribeEnded: (listener: (refusal?: string) => void) => () => void;
  readonly close: () => void;
}

class CampaignHostRegistryEntry implements ICampaignHostRegistryEntry {
  readonly matchId: string;
  readonly campaignId: string;
  readonly roomCode: string | null;
  readonly hostPlayerId: string;
  readonly host: CampaignMatchHost;
  readonly syncSession: CampaignSyncSession;
  readonly arbiter: CampaignGmArbiter;
  readonly eventStoreDurability: CampaignEventStoreDurability;

  private missionForces: MissionForces;
  private currentRevision: number;
  private currentActiveBranch: string | null;
  private readonly hostChoices = new Map<string, MissionHostChoices>();
  private readonly reconciledBattleIds = new Set<string>();
  private readonly endedListeners = new Set<(refusal?: string) => void>();
  private connections = 0;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private followTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onIdle: () => void;

  constructor(input: {
    readonly matchId: string;
    readonly roomCode: string | null;
    readonly revision: number;
    readonly activeBranch: string | null;
    readonly host: CampaignMatchHost;
    readonly syncSession: CampaignSyncSession;
    readonly arbiter: CampaignGmArbiter;
    readonly eventStoreDurability: CampaignEventStoreDurability;
    readonly events: readonly ICampaignEvent[];
    readonly onIdle: () => void;
  }) {
    this.matchId = input.matchId;
    this.roomCode = input.roomCode;
    this.currentRevision = input.revision;
    this.currentActiveBranch = input.activeBranch;
    this.host = input.host;
    this.syncSession = input.syncSession;
    this.arbiter = input.arbiter;
    this.eventStoreDurability = input.eventStoreDurability;
    this.onIdle = input.onIdle;
    this.campaignId = input.host.campaignId;
    this.hostPlayerId = input.host.getHostPlayerId();
    this.missionForces = missionForcesOf(input.events);
    this.host.subscribe((event) => {
      this.missionForces = foldMissionForces(this.missionForces, event);
    });
  }

  get revision(): number {
    return this.currentRevision;
  }

  get activeBranch(): string | null {
    return this.currentActiveBranch;
  }

  getParticipationRecords = (
    missionId: string,
  ): readonly ICampaignParticipationRecord[] => {
    // Filtered against CURRENT roster state, not against what was true
    // when the choice was made. A player who picked a lance and then
    // lost a mech to it is no longer ready, and saying so here rather
    // than storing a flag means no invalidation path can forget to.
    const { rosterUnits, forceUnits } = this.host.getState();
    const staysHome = savedCampaignStaysHome(this.campaignId);
    return missionParticipation({
      picks: this.missionForces,
      missionId,
      matchId: this.matchId,
      gameMasterId: this.hostPlayerId,
      forceUnits: forceUnits ?? {},
    }).filter((record) =>
      participationIsFresh(record, rosterUnits ?? {}, staysHome),
    );
  };

  getHostChoices = (missionId: string): MissionHostChoices =>
    this.hostChoices.get(missionId) ?? {};

  setHostChoices = (
    missionId: string,
    { ground, climate, hidden, battleId, later }: MissionHostChoices,
  ): boolean => {
    const before = this.hostChoices.get(missionId);
    this.hostChoices.set(missionId, {
      ground,
      climate,
      hidden,
      battleId,
      later,
    });
    return (
      !before ||
      before.ground !== ground ||
      before.climate !== climate ||
      before.hidden !== hidden ||
      before.battleId !== battleId ||
      JSON.stringify(before.later) !== JSON.stringify(later)
    );
  };

  forgetHostChoices = (missionId: string): void => {
    this.hostChoices.delete(missionId);
  };

  advanceRevision = (next: number): void => {
    if (!Number.isInteger(next) || next <= this.currentRevision) {
      throw new Error('Campaign snapshot revision is stale');
    }
    if (sqliteReady()) {
      writeCampaignSessionReadinessRevision({
        campaignId: this.campaignId,
        sessionId: this.matchId,
        readinessRevision: next,
      });
    }
    this.currentRevision = next;
  };

  setActiveBranch = (next: string | null): void => {
    if (next !== null && next.trim() === '') {
      throw new Error('Campaign active branch is empty');
    }
    if (sqliteReady()) {
      writeCampaignSessionActiveBranch({
        campaignId: this.campaignId,
        sessionId: this.matchId,
        activeBranch: next,
      });
    }
    this.currentActiveBranch = next;
  };

  hasReconciledBattle = (matchId: string): boolean =>
    this.reconciledBattleIds.has(matchId);

  recordReconciledBattle = (matchId: string): void => {
    this.reconciledBattleIds.add(matchId);
    while (this.reconciledBattleIds.size > MAX_RECONCILED_BATTLE_IDS) {
      const oldest = this.reconciledBattleIds.values().next().value;
      if (oldest === undefined) break;
      this.reconciledBattleIds.delete(oldest);
    }
  };

  clearReconciledBattle = (matchId: string): void => {
    this.reconciledBattleIds.delete(matchId);
  };

  connect = (): (() => void) => {
    this.connections += 1;
    this.stopIdleTimer();
    if (this.followTimer === null) this.follow();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.connections -= 1;
      if (this.isUnattended()) this.stopFollowing();
      this.startIdleTimer();
    };
  };

  subscribeEnded = (listener: (refusal?: string) => void): (() => void) => {
    this.endedListeners.add(listener);
    return () => {
      this.endedListeners.delete(listener);
    };
  };

  announceEnded = (refusal?: string): void => {
    Array.from(this.endedListeners).forEach((listener) => listener(refusal));
  };

  isUnattended = (): boolean => this.connections === 0;

  /** Start the idle wait over, unless somebody is connected or it closed. */
  startIdleTimer = (): void => {
    this.stopIdleTimer();
    if (!this.isUnattended() || this.host.isClosed()) return;
    this.idleTimer = setTimeout(this.onIdle, IDLE_SESSION_MS);
    // jsdom's timers are numbers; Node's must not hold the process open.
    if (typeof this.idleTimer === 'object') this.idleTimer.unref();
  };

  private stopIdleTimer(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  /**
   * Look into the log again and again, each time FOLLOW_LOG_MS after the last
   * look was done. A log in memory has no second process.
   */
  private follow(): void {
    if (this.host.isClosed() || this.eventStoreDurability !== 'journal') return;
    const timer = setTimeout(() => {
      void this.host
        .followLog()
        .catch(() => undefined)
        .then(() => {
          if (this.followTimer === timer) this.follow();
        });
    }, FOLLOW_LOG_MS);
    if (typeof timer === 'object') timer.unref();
    this.followTimer = timer;
  }

  private stopFollowing(): void {
    if (this.followTimer !== null) clearTimeout(this.followTimer);
    this.followTimer = null;
  }

  close = (): void => {
    this.stopIdleTimer();
    this.stopFollowing();
    this.endedListeners.clear();
    this.arbiter.close();
    this.host.close();
    this.reconciledBattleIds.clear();
  };
}

interface IOpenOptions {
  readonly rebuilt?: boolean;
  /**
   * Checks the campaign in the opening's turn, before its host exists, so no
   * save or delete comes between. What it returns makes the session count: it
   * runs last, when the host is ready and before anybody can find it. When
   * either throws, nobody ever does.
   */
  readonly prepare?: () => Promise<(() => void) | undefined>;
}

interface IRoomEnd {
  users: number;
  writes: number;
  ended: boolean;
}

export class CampaignHostRegistry {
  private readonly endingIdle = new Set<string>();
  /** Only rooms with an attachment or an end in flight. */
  private readonly roomEnds = new Map<string, IRoomEnd>();
  /** Campaigns a new session is being created for; see `reserveStart`. */
  private readonly starting = new Set<string>();
  private readonly entries = new Map<string, CampaignHostRegistryEntry>();
  private readonly inFlight = new Map<
    string,
    Promise<ICampaignHostRegistryEntry | null>
  >();
  /** Each campaign's last turn, while one is under way; see `inTurn`. */
  private readonly turns = new Map<string, Promise<void>>();
  /** Until the hosts let go of, per campaign, have finished their orders. */
  private readonly finishing = new Map<string, Promise<void>>();
  private readonly matchStore?: IMatchStore;

  constructor(deps: { readonly matchStore?: IMatchStore } = {}) {
    this.matchStore = deps.matchStore;
  }

  /**
   * Runs `work` alone among a campaign's turns, in the order asked. A host
   * opens in one, because it reads the log before `liveEntryFor` can find it:
   * whoever writes the log outside a host's own doors decides that there is no
   * host, and writes, in one turn. Under a host's lock a turn may be asked for;
   * within a turn, neither another turn nor the lock of a host in the registry.
   */
  inTurn = async <T>(
    campaignId: string,
    work: () => Promise<T>,
  ): Promise<T> => {
    const before = this.turns.get(campaignId);
    let finish = (): void => undefined;
    const turn = new Promise<void>((resolve) => {
      finish = resolve;
    });
    this.turns.set(campaignId, turn);
    try {
      await before;
      return await work();
    } finally {
      finish();
      if (this.turns.get(campaignId) === turn) this.turns.delete(campaignId);
    }
  };

  /**
   * `inTurn` for whoever opens a host or writes with none: first a host that
   * was let go of finishes the order it is on, which it can still write to the
   * log. Not under a host's lock, nor within a turn: that order can itself be
   * waiting for a turn. One let go of before this turn came is waited for too.
   */
  inTurnAfterHosts = async <T>(
    campaignId: string,
    work: () => Promise<T>,
  ): Promise<T> => {
    for (;;) {
      await this.finishing.get(campaignId);
      const done = await this.inTurn(campaignId, async () =>
        this.finishing.has(campaignId) ? null : { value: await work() },
      );
      if (done) return done.value;
    }
  };

  register = (
    matchId: string,
    snapshot: ICampaignHostRegistrationSnapshot,
    options: IOpenOptions = {},
  ): Promise<ICampaignHostRegistryEntry> =>
    this.inTurnAfterHosts(snapshot.campaignId, () =>
      this.openEntry(matchId, snapshot, options),
    );

  private openEntry = async (
    matchId: string,
    snapshot: ICampaignHostRegistrationSnapshot,
    options: IOpenOptions,
  ): Promise<ICampaignHostRegistryEntry> => {
    const parsed = parseCampaignCoopSnapshot({
      campaignId: snapshot.campaignId,
      matchId,
      revision: snapshot.revision ?? 0,
      state: snapshot.state,
    });
    if (!parsed.ok) {
      throw new Error(`Campaign snapshot rejected: ${parsed.reason}`);
    }
    const existing = this.entries.get(matchId);
    if (existing && !existing.host.isClosed()) {
      if (parsed.snapshot.revision < existing.revision) {
        throw new Error('Campaign snapshot revision is stale');
      }
      return existing;
    }
    // Each host judges orders by its own state, so a second one would undo what
    // the first wrote. The turn makes this check and the opening one step.
    if (this.liveEntryFor(snapshot.campaignId))
      throw new CampaignHostedError('CAMPAIGN_ALREADY_HOSTED');
    // Asked in the turn: a delete can have had the one before. A campaign that
    // was never stored here is hosted all the same, from `snapshot.state`.
    if (
      sqliteReady() &&
      isDeletedCampaign(getSQLiteService().getDatabase(), snapshot.campaignId)
    )
      throw new CampaignDeletedError();

    if (sqliteReady()) {
      // Loaded on demand: the log's module asks this registry back.
      const { requireIntactCampaign, requireSharedLog } =
        await import('@/lib/campaign/authority/sharedLogForOldCampaign');
      requireIntactCampaign(snapshot.campaignId);
      // A new session has its log already: hosting is refused without one.
      if (options.rebuilt)
        await requireSharedLog(
          snapshot.campaignId,
          () => this.liveEntryFor(snapshot.campaignId) !== null,
        );
    }

    const commit = await options.prepare?.();

    // The environment decides which log this campaign writes to, and it
    // says which one it picked. A process that promised durability and
    // cannot deliver it throws here rather than hosting the campaign on
    // a log that disappears with the process.
    const eventStore = selectCampaignEventStore();
    const host = new CampaignMatchHost({
      campaignId: snapshot.campaignId,
      hostPlayerId: snapshot.hostPlayerId,
      eventStore: eventStore.store,
      initialState: snapshot.state,
      // K14b: hires and acceptances are judged against the market the
      // campaign's saved row holds. With no database there is no saved
      // market, and the host refuses both rather than trust the caller.
      // 2.3.61: the marker the saved-row rewrite branches on.
      ...(sqliteReady()
        ? {
            intentContext: sourceRowMarketIntentContext(
              snapshot.campaignId,
              () => getSQLiteService().getDatabase(),
            ),
            isJournalNative: () => {
              const read = readCampaignMigrationMarker(snapshot.campaignId);
              return read.kind === 'ok' && read.marker.state === 'journal';
            },
          }
        : {}),
    });
    const syncSession = new CampaignSyncSession(host, {
      matchId,
      progressionReaders: createDurableCampaignProgressionReaders(),
    });
    // `null` means the invite already expired - see `getOrCreate`. It
    // opens the session without one rather than minting a fresh code,
    // so rehydration cannot re-open a door that launching closed.
    let roomCode: string | null = null;
    if (snapshot.roomCode === null) {
      await syncSession.openWithoutInvite();
    } else {
      roomCode = await syncSession.open(snapshot.roomCode);
    }
    const logRevision = Math.max(
      0,
      (await host.getEventLog().nextSequence()) - 1,
    );
    const remembered = sqliteReady()
      ? readCampaignSessionState(snapshot.campaignId, matchId)
      : null;
    const revision = remembered?.readinessRevision ?? logRevision;
    const activeBranch = remembered?.activeBranch ?? null;
    const arbiter = new CampaignGmArbiter(
      host,
      snapshot.arbitrationMode ?? 'host-review',
    );
    const entry: CampaignHostRegistryEntry = new CampaignHostRegistryEntry({
      matchId,
      roomCode,
      revision,
      activeBranch,
      host,
      syncSession,
      arbiter,
      eventStoreDurability: eventStore.durability,
      events: await host.getEventLog().getCampaignEvents(0),
      onIdle: () => {
        void this.releaseIdle(entry);
      },
    });
    // A REBUILT session starts paused: it has no GM connection, so the
    // GM is absent, so the campaign is paused until they return. This
    // is what carries the GM-loss pause across a process restart, and
    // it needs no stored flag - a flag could disagree with reality,
    // whereas this states the reality.
    if (options.rebuilt === true) {
      syncSession.pauseUntilGmReturns();
    }
    commit?.();
    this.entries.set(matchId, entry);
    entry.startIdleTimer();
    return entry;
  };

  get = (matchId: string | undefined): ICampaignHostRegistryEntry | null => {
    if (!matchId) return null;
    return this.entries.get(matchId) ?? null;
  };

  /**
   * The first registered entry (in registration order) whose campaign is
   * `campaignId` and whose host is not closed, or null. A paused entry
   * (GM absent) counts: its host keeps its state and commands again when
   * the GM returns.
   */
  liveEntryFor = (campaignId: string): ICampaignHostRegistryEntry | null => {
    const live = Array.from(this.entries.values()).find(
      (entry) => entry.campaignId === campaignId && !entry.host.isClosed(),
    );
    return live ?? null;
  };

  /** A start owns its slot even before it has written the session. */
  hasOpeningOrLiveSession = (campaignId: string): boolean =>
    this.starting.has(campaignId) || this.liveEntryFor(campaignId) !== null;

  getOrCreate = (
    matchId: string | undefined,
  ): Promise<ICampaignHostRegistryEntry | null> => {
    const existing = this.get(matchId);
    if (existing) return Promise.resolve(existing);
    if (!matchId || this.endingIdle.has(matchId)) return Promise.resolve(null);

    const pending = this.inFlight.get(matchId);
    if (pending) return pending;

    // Publish before yielding so first joins share metadata and registration.
    // Evict every settled attempt, including null and rejection, for retries.
    const creation = this.createEntry(matchId).finally(() => {
      if (this.inFlight.get(matchId) === creation)
        this.inFlight.delete(matchId);
    });
    this.inFlight.set(matchId, creation);
    return creation;
  };

  private createEntry = async (
    matchId: string,
  ): Promise<ICampaignHostRegistryEntry | null> => {
    let meta;
    try {
      meta = await this.matches().getMatchMeta(matchId);
    } catch (error) {
      if (isMatchNotFound(error)) return null;
      throw error;
    }
    if (
      !meta.coopCampaign ||
      meta.coopSessionEndedAt ||
      !wasOpened(meta, meta.coopCampaign.campaignId)
    ) {
      return null;
    }

    // A MISSING room code is not a missing campaign. Launching the
    // match clears the code from the store, so
    // refusing to rehydrate without one meant an active campaign became
    // unreachable the moment its invite expired - the members inside it
    // could not cold-recover after a restart. `null` rehydrates with
    // the invite already expired rather than minting a new one.
    const entry = await this.register(
      matchId,
      {
        campaignId: meta.coopCampaign.campaignId,
        hostPlayerId: meta.hostPlayerId,
        roomCode: meta.roomCode ?? null,
        state: meta.coopCampaign.state,
        arbitrationMode: meta.coopCampaign.arbitrationMode,
      },
      // Rebuilt, not created: this path runs when the entry was already
      // gone - a restart, or an eviction - and nobody is connected to it.
      { rebuilt: true },
    ).catch((error: unknown) => {
      // Like a match nobody knows. A retry asks again.
      if (error instanceof CampaignDeletedError) return null;
      throw error;
    });
    if (!entry) return null;
    // A server that stopped right after a battle ended has not put it on the
    // campaign yet. Loaded on demand: settlement asks this registry back.
    const { settleSessionMissions } = await import('./coopBattleSettlement');
    await settleSessionMissions(this.matches(), matchId);
    return entry;
  };

  /**
   * Repair may retire an abandoned session but must never disconnect a player.
   * Give a reconnect already reading the match priority, then reserve the
   * session across the asynchronous metadata write. No battle settlement
   * may write to the damaged campaign here.
   */
  endIdleSession = (matchId: string, campaignId: string) =>
    this.endStoredSession(matchId, campaignId, 'repair');

  private endStoredSession = async (
    matchId: string,
    campaignId: string,
    reason: 'repair' | 'replace',
  ): Promise<EndCampaignSessionResult | 'live'> => {
    const { hasWaitingMission } = await import('./coopBattleSettlement');
    if (await this.hasActiveBattle(matchId)) return 'battle-in-progress';
    if (
      (reason === 'repair' && this.starting.has(campaignId)) ||
      this.liveEntryFor(campaignId) ||
      this.inFlight.has(matchId) ||
      this.endingIdle.has(matchId)
    )
      return 'live';
    // Repair reads a damaged save using its own recovery rules. A new host
    // must not fight the same mission again before its first result counts.
    if (reason === 'replace' && hasWaitingMission(this.matches(), matchId))
      return 'battle-not-recorded';
    this.endingIdle.add(matchId);
    try {
      await this.markEnded(matchId);
      return 'ended';
    } finally {
      this.endingIdle.delete(matchId);
    }
  };

  /**
   * Make room for a new session of a campaign and keep it until the returned
   * release is called. Asked before the session is stored: a refusal, thrown as
   * `CampaignHostedError`, leaves no match, seat or claim behind. A live session
   * is never ended for it, attended or not: its page can be about to connect.
   */
  reserveStart = async (
    campaignId: string,
    hostPlayerId: string,
  ): Promise<() => void> => {
    if (this.starting.has(campaignId))
      throw new CampaignHostedError('CAMPAIGN_ALREADY_HOSTED');
    this.starting.add(campaignId);
    try {
      await this.retireStoredSessions(campaignId, hostPlayerId);
      if (this.liveEntryFor(campaignId))
        throw new CampaignHostedError('CAMPAIGN_ALREADY_HOSTED');
    } catch (error) {
      this.starting.delete(campaignId);
      throw error;
    }
    return () => {
      this.starting.delete(campaignId);
    };
  };

  /**
   * End the sessions `hostPlayerId` left stored and nobody has open. Whoever
   * reconnects first keeps theirs, and another player's is never ended. One
   * whose last battle cannot be put on the campaign now stays for that.
   */
  private retireStoredSessions = async (
    campaignId: string,
    hostPlayerId: string,
  ): Promise<void> => {
    const { hasUncountedMission, settleSessionMissions } =
      await import('./coopBattleSettlement');
    const matches = await this.openedMatches(campaignId);
    const fighting = new Set(
      matches.flatMap((meta) =>
        meta.status === 'active' && meta.coopMission
          ? [meta.coopMission.sessionId]
          : [],
      ),
    );
    const stored = matches.filter(
      (meta) =>
        meta.coopCampaign?.campaignId === campaignId &&
        !meta.coopSessionEndedAt &&
        // A closed invite can still have a battle in progress or waiting.
        (meta.status !== 'completed' ||
          fighting.has(meta.matchId) ||
          hasUncountedMission(this.matches(), meta.matchId)),
    );
    if (
      this.liveEntryFor(campaignId) ||
      stored.some((meta) => meta.hostPlayerId !== hostPlayerId)
    )
      throw new CampaignHostedError('CAMPAIGN_ALREADY_HOSTED');
    for (const { matchId } of stored) {
      // Settling opens the session's host, which is let go again. No turn is
      // held here, so the host can take the ones it needs.
      await settleSessionMissions(this.matches(), matchId);
      await this.entries.get(matchId)?.host.whenIdle();
      this.releaseUnattended(matchId);
      const ended = await this.endStoredSession(matchId, campaignId, 'replace');
      if (ended === 'ended') continue;
      if (ended === 'battle-not-recorded')
        throw new CampaignHostedError('CAMPAIGN_BATTLE_NOT_RECORDED');
      throw new CampaignHostedError(
        ended === 'live'
          ? 'CAMPAIGN_ALREADY_HOSTED'
          : 'CAMPAIGN_BATTLE_IN_PROGRESS',
      );
    }
  };

  /**
   * The stored matches without the sessions of the campaign that never opened,
   * which it ends. They are of starts that failed or were cut short: only
   * `reserveStart` asks, and it lets no other start run. Nothing opens them
   * either way, so an end that cannot be written is left to the next start.
   */
  private openedMatches = async (
    campaignId: string,
  ): Promise<readonly IMatchMeta[]> => {
    const opened: IMatchMeta[] = [];
    for (const meta of await this.matches().listMatches()) {
      if (
        meta.coopCampaign?.campaignId !== campaignId ||
        meta.coopSessionEndedAt ||
        wasOpened(meta, campaignId)
      )
        opened.push(meta);
      else await this.markEnded(meta.matchId).catch(() => undefined);
    }
    return opened;
  };

  /** Share an end only with overlapping writes. Later saves read the store. */
  private trackRoomEnd = async <T>(
    matchId: string,
    work: (end: IRoomEnd) => Promise<T>,
  ): Promise<T> => {
    const end = this.roomEnds.get(matchId) ?? {
      users: 0,
      writes: 0,
      ended: false,
    };
    this.roomEnds.set(matchId, end);
    end.users += 1;
    try {
      return await work(end);
    } finally {
      end.users -= 1;
      if (!end.users) this.roomEnds.delete(matchId);
    }
  };

  /** Write that a session is over before any later save can attach it. */
  markEnded = (matchId: string): Promise<void> =>
    this.trackRoomEnd(matchId, async (end) => {
      end.writes += 1;
      try {
        await this.matches().updateMatchMeta(matchId, {
          status: 'completed',
          roomCode: null,
          coopSessionEndedAt: new Date().toISOString(),
        });
        end.ended = true;
      } finally {
        end.writes -= 1;
      }
    });

  /**
   * A session without an open host can end while the save waits for the
   * stored answer. Check both again, synchronously, at the write boundary.
   */
  withRoomAttachment = <T>(
    matchId: string,
    save: (ended: () => boolean) => Promise<T>,
  ): Promise<T> =>
    this.trackRoomEnd(matchId, async (end) => {
      const stored = await this.hasEnded(matchId);
      return save(() => stored || end.ended || end.writes > 0);
    });

  /**
   * End a co-op campaign session for good, as its host asked. The match
   * store is told first, so nothing rebuilds the session afterwards, then
   * everybody connected, then the host closes. The campaign is untouched
   * and can be hosted in a new session. Refused while a battle launched
   * from the session is being fought: its result still has to come back.
   */
  endSession = async (matchId: string): Promise<EndCampaignSessionResult> => {
    // An ended session is not opened again, so a battle that waits goes first.
    const { settleSessionMissions, hasWaitingMission } =
      await import('./coopBattleSettlement');
    await settleSessionMissions(this.matches(), matchId);
    // A rebuild may need the host's lock for settlement. Once none is
    // pending, reserve the close without yielding to a fresh reconnect.
    let rebuilding = this.inFlight.get(matchId);
    while (rebuilding) {
      await rebuilding.catch(() => null);
      rebuilding = this.inFlight.get(matchId);
    }
    const close = async (): Promise<EndCampaignSessionResult> => {
      if (await this.hasActiveBattle(matchId)) return 'battle-in-progress';
      if (hasWaitingMission(this.matches(), matchId))
        return 'battle-not-recorded';
      return this.closeForGood(matchId);
    };
    // Serialize the final read and close with mission admission. Without
    // a host, prevent a rebuild until the close has finished. Nothing here
    // reads the campaign log, so a damaged one does not keep a session open.
    const entry = this.entries.get(matchId);
    if (entry) return entry.host.runWithoutLog(close);
    this.endingIdle.add(matchId);
    try {
      return await close();
    } finally {
      this.endingIdle.delete(matchId);
    }
  };

  private closeForGood = async (matchId: string): Promise<'ended'> => {
    await this.markEnded(matchId);
    this.entries.get(matchId)?.announceEnded();
    this.dispose(matchId);
    return 'ended';
  };

  /**
   * Close the open host of a campaign whose save now stands beside a log it
   * could not join, and tell everybody connected why. The session is not
   * ended: opening it again is refused for the same reason, as after a
   * restart. Under the host's lock, so that no order comes between the save
   * and this.
   */
  stopUnsettled = (matchId: string, refusal: string): void => {
    this.entries.get(matchId)?.announceEnded(refusal);
    this.dispose(matchId);
  };

  /**
   * End a session its creator could not put on the campaign, unless it is in
   * use; see `isInUse`. Asked under the host's lock, after the saves and
   * battle launches that came before.
   */
  endUnusedSession = async (matchId: string): Promise<'ended' | 'in-use'> => {
    const entry = this.entries.get(matchId);
    const close = async (): Promise<'ended' | 'in-use'> => {
      const matches = await this.matches().listMatches();
      const meta = matches.find((match) => match.matchId === matchId);
      if (meta?.coopSessionEndedAt) return 'ended';
      // Nothing waits between this check and the stored end, so whoever joins
      // or saves is either seen here or finds the session over.
      if (
        !meta ||
        this.entries.get(matchId) !== entry ||
        matches.some(({ coopMission }) => coopMission?.sessionId === matchId) ||
        this.isInUse(meta)
      )
        return 'in-use';
      return this.closeForGood(matchId);
    };
    return entry ? entry.host.runWithoutLog(close) : close();
  };

  /**
   * Whether anybody is connected to the session, is coming back to it or has a
   * seat in it besides its host, or its saved campaign names it. A campaign
   * that cannot be read may name it.
   */
  private isInUse = ({
    matchId,
    hostPlayerId,
    coopCampaign,
  }: IMatchMeta): boolean => {
    if (
      this.inFlight.has(matchId) ||
      this.entries.get(matchId)?.isUnattended() === false ||
      !coopCampaign ||
      !sqliteReady()
    )
      return true;
    const { campaignId } = coopCampaign;
    const saved = readCampaign(campaignId);
    return (
      saved.kind !== 'ok' ||
      getCoopMatchId(saved.record.body.coopSession) === matchId ||
      listActiveCampaignSessionParticipants(campaignId, matchId).some(
        ({ participantId }) => participantId !== hostPlayerId,
      )
    );
  };

  /** Whether the host ended this session; false for a match nobody knows. */
  hasEnded = async (matchId: string): Promise<boolean> => {
    try {
      const meta = await this.matches().getMatchMeta(matchId);
      return meta.coopSessionEndedAt !== undefined;
    } catch (error) {
      if (isMatchNotFound(error)) return false;
      throw error;
    }
  };

  /**
   * Let go of a session nobody has been connected to for IDLE_SESSION_MS.
   * The next connection rebuilds it from the match store and the journal,
   * as after a restart, so a session whose log is only in memory is kept,
   * and so is one with a battle still being fought.
   */
  private releaseIdle = async (
    entry: CampaignHostRegistryEntry,
  ): Promise<void> => {
    const keep =
      entry.eventStoreDurability !== 'journal' ||
      (await this.hasActiveBattle(entry.matchId).catch(() => true));
    if (this.entries.get(entry.matchId) !== entry) return;
    // An order under way can need this very session, as a launch does.
    if (keep || !this.canRelease(entry)) {
      entry.startIdleTimer();
      return;
    }
    this.dispose(entry.matchId);
  };

  // A rebuilding host can ask for itself to count the last battle. Disposing
  // it first would leave that lookup waiting on its own unfinished promise.
  private canRelease = (entry: CampaignHostRegistryEntry): boolean =>
    !this.inFlight.has(entry.matchId) &&
    entry.isUnattended() &&
    !entry.host.isWorking();

  /** Release a temporary host once nobody is joining or using it. */
  releaseUnattended = (matchId: string): void => {
    const entry = this.entries.get(matchId);
    if (entry && this.canRelease(entry)) this.dispose(matchId);
  };

  private hasActiveBattle = async (sessionId: string): Promise<boolean> =>
    (await this.matches().listMatches({ status: 'active' })).some(
      (match) => match.coopMission?.sessionId === sessionId,
    );

  private matches = (): IMatchStore =>
    this.matchStore ?? getDefaultMatchStore();

  dispose = (matchId: string): void => {
    const entry = this.entries.get(matchId);
    if (!entry) return;
    entry.close();
    this.entries.delete(matchId);
    const { campaignId, host } = entry;
    if (!host.isWorking()) return;
    const finished = Promise.all([
      this.finishing.get(campaignId),
      host.whenIdle(),
    ]).then(() => {
      if (this.finishing.get(campaignId) === finished)
        this.finishing.delete(campaignId);
    });
    this.finishing.set(campaignId, finished);
  };

  /** Resolves when no campaign has a commit under way. */
  whenIdle = async (): Promise<void> => {
    await Promise.all([
      ...this.finishing.values(),
      ...Array.from(this.entries.values(), ({ host }) => host.whenIdle()),
    ]);
  };

  size = (): number => this.entries.size;

  _reset = (): void => {
    this.entries.forEach((entry) => entry.close());
    this.entries.clear();
  };
}

const CAMPAIGN_HOST_REGISTRY_SLOT_KEY = Symbol.for(
  'mekstation.multiplayer.campaignHostRegistry',
);

type GlobalCampaignHostRegistrySlot = typeof globalThis & {
  [CAMPAIGN_HOST_REGISTRY_SLOT_KEY]?: CampaignHostRegistry;
};

/**
 * The process registry, created on first use and held on globalThis under
 * the Symbol.for('mekstation.multiplayer.campaignHostRegistry') key.
 * server.js loads this module through the tsx hook in a module graph
 * separate from Next's API bundle; both graphs reach the same instance
 * through that key, so the entry the match create route registers (Next's
 * API graph) is the entry bindCampaignSyncConnection finds (the socket
 * runtime's tsx graph), as getMatchHostRegistry does for match hosts. The
 * calling graph's database is opened, as for the match store.
 */
export function getCampaignHostRegistry(): CampaignHostRegistry {
  openDatabaseOfDurableMatches();
  const global = globalThis as GlobalCampaignHostRegistrySlot;
  let registry = global[CAMPAIGN_HOST_REGISTRY_SLOT_KEY];
  if (!registry) {
    registry = new CampaignHostRegistry();
    global[CAMPAIGN_HOST_REGISTRY_SLOT_KEY] = registry;
  }
  return registry;
}

/**
 * Test-only: close every entry of the registry held in the globalThis
 * slot and delete the slot, so the next caller from any module graph
 * starts from an empty registry.
 */
export function _resetCampaignHostRegistry(): void {
  const global = globalThis as GlobalCampaignHostRegistrySlot;
  global[CAMPAIGN_HOST_REGISTRY_SLOT_KEY]?._reset();
  delete global[CAMPAIGN_HOST_REGISTRY_SLOT_KEY];
}
