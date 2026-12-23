import type Database from 'better-sqlite3';

import type { CampaignLaunchView } from '@/lib/campaign/sync/campaignPublicAppliedView';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type {
  CoopParticipationChoice,
  GmArbitrationMode,
} from '@/types/campaign/CoopCampaign';
import type { IForce } from '@/types/campaign/Force';

import { sourceRowMarketIntentContext } from '@/lib/campaign/authority/campaignSourceMarketContext';
import { registerActiveCoopHost } from '@/lib/campaign/coop/coopHostRegistry';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  readCampaignSessionState,
  writeCampaignSessionActiveBranch,
  writeCampaignSessionReadinessRevision,
} from '@/services/campaignPersistence/CampaignSessionStateStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { parseCampaignCoopSnapshot } from '@/types/campaign/campaignCoopSnapshot';

function sqliteReady(): boolean {
  return getSQLiteService().isInitialized();
}

import type { CampaignEventStoreDurability } from './getCampaignEventStore';
import type { IMatchStore } from './IMatchStore';

import {
  CampaignGmArbiter,
  PRODUCTION_PROPOSAL_TIMEOUT_MS,
} from './CampaignGmArbiter';
import { CampaignMatchHost } from './CampaignMatchHost';
import { participationIsFresh } from './campaignParticipationFreshness';
import {
  createDurableCampaignLaunchView,
  createDurableCampaignProgressionReaders,
} from './campaignProgressionReaders.durable';
import { CampaignSyncSession } from './CampaignSyncSession';
import { selectCampaignEventStore } from './getCampaignEventStore';
import { getDefaultMatchStore } from './getDefaultMatchStore';

const MAX_RECONCILED_BATTLE_IDS = 2048;

/** How long a session with nobody connected stays in memory. */
export const IDLE_SESSION_MS = 30 * 60 * 1000;

/** `battle-in-progress`: a battle launched from the session is unfinished. */
export type EndCampaignSessionResult = 'ended' | 'battle-in-progress';

export interface ICampaignHostRegistrationSnapshot {
  readonly campaignId: string;
  readonly hostPlayerId: string;
  /** The invite, or `null` to register with it already expired. */
  readonly roomCode: string | null;
  readonly state: ICampaignAuthoritativeState;
  readonly revision?: number;
  readonly arbitrationMode?: GmArbitrationMode;
}

export interface ICampaignParticipationRecord {
  readonly matchId: string;
  readonly missionId: string;
  readonly playerId: string;
  readonly role: 'host' | 'guest';
  readonly choice: CoopParticipationChoice;
  readonly force: IForce;
}

export type CampaignParticipationListener = (
  records: readonly ICampaignParticipationRecord[],
) => void;

interface IParticipationBucket {
  readonly records: Map<string, ICampaignParticipationRecord>;
  readonly listeners: Set<CampaignParticipationListener>;
}

/**
 * The P2CE receipt port: ICampaignApplicationReceiptPort, restated here
 * because campaignApplicationConnection imports this module; the binder
 * hands it on as that type, so the two cannot drift.
 */
export interface ICampaignApplicationReceiptPort {
  readonly database: () => Database.Database;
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
   * P2CG1D: this entry's P2CB launch view, built in the registry's own
   * module graph when the receipt port is installed; null keeps the legacy
   * progression gate. Its handle is never swapped for another graph's.
   */
  readonly launch: CampaignLaunchView | null;
  readonly publishParticipation: (record: ICampaignParticipationRecord) => void;
  readonly subscribeParticipation: (
    missionId: string,
    listener: CampaignParticipationListener,
  ) => () => void;
  readonly getParticipationRecords: (
    missionId: string,
  ) => readonly ICampaignParticipationRecord[];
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
  /** Hear that the host ended this session, before its host closes. */
  readonly subscribeEnded: (listener: () => void) => () => void;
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
  readonly launch: CampaignLaunchView | null;

  private currentRevision: number;
  private currentActiveBranch: string | null;
  private readonly participationByMission = new Map<
    string,
    IParticipationBucket
  >();
  private readonly reconciledBattleIds = new Set<string>();
  private readonly endedListeners = new Set<() => void>();
  private connections = 0;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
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
    readonly launch: CampaignLaunchView | null;
    readonly unregisterActiveHost: () => void;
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
    this.launch = input.launch;
    this.unregisterActiveHost = input.unregisterActiveHost;
    this.onIdle = input.onIdle;
    this.campaignId = input.host.campaignId;
    this.hostPlayerId = input.host.getHostPlayerId();
  }

  get revision(): number {
    return this.currentRevision;
  }

  get activeBranch(): string | null {
    return this.currentActiveBranch;
  }

  private readonly unregisterActiveHost: () => void;

  publishParticipation = (record: ICampaignParticipationRecord): void => {
    const bucket = this.getParticipationBucket(record.missionId);
    bucket.records.set(record.playerId, record);
    this.notifyParticipation(bucket);
  };

  subscribeParticipation = (
    missionId: string,
    listener: CampaignParticipationListener,
  ): (() => void) => {
    const bucket = this.getParticipationBucket(missionId);
    bucket.listeners.add(listener);
    listener(Array.from(bucket.records.values()));
    return () => {
      bucket.listeners.delete(listener);
    };
  };

  getParticipationRecords = (
    missionId: string,
  ): readonly ICampaignParticipationRecord[] => {
    const bucket = this.participationByMission.get(missionId);
    if (!bucket) return [];
    // Filtered against CURRENT roster state, not against what was true
    // when the choice was made. A player who picked a lance and then
    // lost a mech to it is no longer ready, and saying so here rather
    // than storing a flag means no invalidation path can forget to.
    const rosterUnits = this.host.getState().rosterUnits ?? {};
    return Array.from(bucket.records.values()).filter((record) =>
      participationIsFresh(record, rosterUnits),
    );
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
    if (this.reconciledBattleIds.has(matchId)) return;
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
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.connections -= 1;
      this.startIdleTimer();
    };
  };

  subscribeEnded = (listener: () => void): (() => void) => {
    this.endedListeners.add(listener);
    return () => {
      this.endedListeners.delete(listener);
    };
  };

  announceEnded = (): void => {
    Array.from(this.endedListeners).forEach((listener) => listener());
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

  close = (): void => {
    this.stopIdleTimer();
    this.endedListeners.clear();
    this.unregisterActiveHost();
    this.arbiter.close();
    this.host.close();
    this.participationByMission.clear();
    this.reconciledBattleIds.clear();
  };

  private getParticipationBucket(missionId: string): IParticipationBucket {
    let bucket = this.participationByMission.get(missionId);
    if (!bucket) {
      bucket = { records: new Map(), listeners: new Set() };
      this.participationByMission.set(missionId, bucket);
    }
    return bucket;
  }

  private notifyParticipation(bucket: IParticipationBucket): void {
    const records = Array.from(bucket.records.values());
    bucket.listeners.forEach((listener) => listener(records));
  }
}

export class CampaignHostRegistry {
  private readonly entries = new Map<string, CampaignHostRegistryEntry>();
  private readonly inFlight = new Map<
    string,
    Promise<ICampaignHostRegistryEntry | null>
  >();
  private readonly matchStore?: IMatchStore;
  private receipts: ICampaignApplicationReceiptPort | null = null;

  constructor(deps: { readonly matchStore?: IMatchStore } = {}) {
    this.matchStore = deps.matchStore;
  }

  /** P2CG1D activation port; null until installed. Never uninstalled. */
  get applicationReceipts(): ICampaignApplicationReceiptPort | null {
    return this.receipts;
  }

  /**
   * Installs the typed receipt port once, before any entry exists, so no
   * receipt can flow beside an entry built without a launch view.
   */
  installApplicationReceipts = (
    port: ICampaignApplicationReceiptPort,
  ): void => {
    if (this.receipts !== null) {
      throw new Error('Campaign application receipt port is already installed');
    }
    if (this.entries.size > 0) {
      throw new Error(
        'Campaign application receipt port needs an empty registry',
      );
    }
    this.receipts = port;
  };

  register = async (
    matchId: string,
    snapshot: ICampaignHostRegistrationSnapshot,
    options: { readonly rebuilt?: boolean } = {},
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

    // Installed port: a view on this graph's handle, or no entry at all.
    const launch =
      this.receipts === null ? null : createDurableCampaignLaunchView();
    if (this.receipts !== null && launch === null) {
      throw new Error('Campaign launch view needs the campaign database');
    }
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
      // 2.3.61: the marker the saved-row rewrite (U35e) branches on.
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
      { proposalTimeoutMs: PRODUCTION_PROPOSAL_TIMEOUT_MS },
    );
    const unregisterActiveHost = registerActiveCoopHost(host);
    const entry: CampaignHostRegistryEntry = new CampaignHostRegistryEntry({
      matchId,
      roomCode,
      revision,
      activeBranch,
      host,
      syncSession,
      arbiter,
      eventStoreDurability: eventStore.durability,
      launch,
      unregisterActiveHost,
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

  getOrCreate = (
    matchId: string | undefined,
  ): Promise<ICampaignHostRegistryEntry | null> => {
    const existing = this.get(matchId);
    if (existing) return Promise.resolve(existing);
    if (!matchId) return Promise.resolve(null);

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
    } catch {
      return null;
    }
    if (!meta.coopCampaign || meta.coopSessionEndedAt) {
      return null;
    }

    // A MISSING room code is not a missing campaign. Launching the
    // match clears the code from the store (`clearRoomCode`), so
    // refusing to rehydrate without one meant an active campaign became
    // unreachable the moment its invite expired - the members inside it
    // could not cold-recover after a restart. `null` rehydrates with
    // the invite already expired rather than minting a new one.
    return this.register(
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
    );
  };

  /**
   * End a co-op campaign session for good, as its host asked. The match
   * store is told first, so nothing rebuilds the session afterwards, then
   * everybody connected, then the host closes. The campaign is untouched
   * and can be hosted in a new session. Refused while a battle launched
   * from the session is being fought: its result still has to come back.
   */
  endSession = async (matchId: string): Promise<EndCampaignSessionResult> => {
    if (await this.hasActiveBattle(matchId)) return 'battle-in-progress';
    await this.matches().updateMatchMeta(matchId, {
      status: 'completed',
      roomCode: null,
      coopSessionEndedAt: new Date().toISOString(),
    });
    // A rebuild that read the match before the write above still registers.
    await this.inFlight.get(matchId)?.catch(() => null);
    this.entries.get(matchId)?.announceEnded();
    this.dispose(matchId);
    return 'ended';
  };

  /** Whether the host ended this session; false for a match nobody knows. */
  hasEnded = async (matchId: string): Promise<boolean> => {
    try {
      const meta = await this.matches().getMatchMeta(matchId);
      return meta.coopSessionEndedAt !== undefined;
    } catch {
      return false;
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
    if (keep || !entry.isUnattended()) {
      entry.startIdleTimer();
      return;
    }
    this.dispose(entry.matchId);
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
 * runtime's tsx graph), as getMatchHostRegistry does for match hosts.
 */
export function getCampaignHostRegistry(): CampaignHostRegistry {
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
