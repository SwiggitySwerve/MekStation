/**
 * IMatchStore — pluggable match persistence contract.
 *
 * Implemented by `InMemoryMatchStore` and `DurableMatchStore`.
 *
 * Key invariants:
 *   - `appendEvent` is all-or-nothing: a sequence collision MUST throw
 *     `MatchStoreSequenceCollisionError` (the in-memory impl uses a
 *     synchronous Map but still rejects via Promise.reject).
 *   - `getEvents(matchId, fromSeq?)` returns events with sequence
 *     >= fromSeq, in ascending order.
 *   - `closeMatch` is idempotent (closing twice is a no-op).
 */

import type { StreamRebuildRefusal } from '@/lib/events/journal/EventHistoryCommandAdmission';
import type {
  ICampaignSessionParticipantPort,
  IEventHistoryBranchPort,
  IParticipantDeliveryCursorPort,
} from '@/lib/events/storeCapabilityPorts';
import type { DoorRecordAnswer } from '@/lib/multiplayer/homeDoorGame';
import type { IHomeDoorDevice } from '@/lib/multiplayer/homeDoorStatus';
import type {
  IMatchCommandBatch,
  IMatchCommandReceipt,
  MatchBatchAppendResult,
} from '@/lib/multiplayer/server/matchCommandBatchTypes';
import type {
  IIntactMatchPart,
  IMatchRecordHeader,
  IMatchRecordState,
  MatchRecordCheck,
} from '@/lib/multiplayer/server/matchRecordTypes';
import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { GmArbitrationMode } from '@/types/campaign/CoopCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IImportedBoard, TerrainPreset } from '@/types/encounter';
import type { IEnvironmentalConditions } from '@/types/gameplay/EnvironmentalConditions';
import type { FogDetail } from '@/types/gameplay/FogView';
import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';
import type { IMatchSeat, TeamLayout } from '@/types/multiplayer/Lobby';
import type { MatchStatus } from '@/types/multiplayer/MatchStatus';
import type { IPlayerRef } from '@/types/multiplayer/Player';
import type { IAwayState } from '@/types/multiplayer/Protocol';
import type { IUnitPick } from '@/types/multiplayer/UnitPick';
import type { EncounterMission } from '@/types/scenario/BattleMission';
import type { IMinefieldSetting } from '@/utils/gameplay/minefields/minefieldSetting';
import type { PilotAbilityProjection } from '@/utils/gameplay/pilotAbilityProjection';

import type { IMatchJournalAuthorityStarted } from './matchJournalAuthority';

// Match metadata

/**
 * Match lifecycle states, `lobby` -> `active` -> `completed`. The union and
 * the transition table live in `@/types/multiplayer/MatchStatus`; both stores
 * enforce them in `patchMatchMeta` and on create.
 */
export type { MatchStatus };

/**
 * Player <-> side assignment. The full seat record (team, ready flag, AI
 * vs human kind, etc.) is `IMatchSeat`.
 */
export interface ISideAssignment {
  readonly playerId: string;
  readonly side: `${GameSide}`;
}

/**
 * Free-form match configuration blob — engine-specific knobs the host
 * picked at match creation time (map radius, turn limit, optional
 * rules). Stored verbatim so a later wave can rehydrate `IGameConfig`
 * from it without re-deriving from event history.
 */
export interface IMatchConfig {
  readonly mapRadius: number;
  /**
   * The ground the host chose. Absent: open ground. The battle's own opening
   * event records the hexes, and only that is read once it is stored.
   */
  readonly terrain?: TerrainPreset;
  /** Another map of that terrain (`IMapConfiguration.mapNumber`). */
  readonly mapNumber?: number;
  /** A loaded board; it replaces `terrain`. */
  readonly board?: IImportedBoard;
  /**
   * The board was generated, so units start on open ground within reach
   * (`preferOpenStarts`). Only ever with a `board`. Absent: the usual start
   * hexes. Read when the opening is made, which records the hexes alone.
   */
  readonly onGeneratedMap?: true;
  readonly turnLimit: number;
  /** The Cripple victory condition, in percent of a force. Absent: none. */
  readonly crippleThreshold?: number;
  /** The Force Enemy Retreat victory condition. */
  readonly forceRetreat?: true;
  /** The Custom Objective victory condition's description. */
  readonly customObjective?: string;
  /** The mission: a base, a breakthrough or control points. */
  readonly mission?: EncounterMission;
  readonly fogOfWar?: boolean;
  /** With hidden information: the most a side learns of an enemy unit. */
  readonly fogDetail?: FogDetail;
  readonly optionalRules?: readonly string[];
  readonly environmentalConditions?: IEnvironmentalConditions;
  /** Hidden minefields the server lays at the start. Absent: none. */
  readonly minefields?: IMinefieldSetting;
  /**
   * How many units one player may bring, each in its own seat. Absent: one.
   * What the host set up at their own computer does not count against it.
   */
  readonly unitsPerPlayer?: number;
  /**
   * Settings the server resolved and froze at creation. Trusted internal
   * metadata only: the strict wire schema never admits it. Absent on
   * historical matches, which keep their original flags.
   */
  readonly houseRules?: RecordedHouseRules;
  readonly contractId?: string | null;
  readonly scenarioId?: string | null;
  readonly encounterId?: string | null;
}

/**
 * Compact, durable unit bootstrap for live multiplayer hosts. Stores unit
 * references and pilot-side choices, not full adapted unit blobs; the registry
 * adapts these through the catalog when the authoritative host starts.
 */
export interface IMatchUnitBootstrapEntry extends Omit<
  PilotAbilityProjection,
  // Worked out from the abilities when the unit is built.
  'edgePointsRemaining'
> {
  readonly unitId: string;
  readonly ownerPlayerId?: string;
  /** The employer's unit in a co-op mission, which the server plays. */
  readonly playedBy?: 'computer';
  readonly unitRef: string;
  readonly side: ISideAssignment['side'];
  readonly name?: string;
  readonly pilotRef?: string;
  readonly gunnery?: number;
  readonly piloting?: number;
  readonly startHex?: IHexCoordinate;
  /** Co-op: the turn a unit from elsewhere arrives. Absent: it starts on the map. */
  readonly arrivesOnTurn?: number;
  /** Co-op: the enemy vehicle this unit starts in, by its unit id. */
  readonly startAboard?: string;
}

/** A unit chosen in a lobby whose players choose their own. */
export interface ISealedPick {
  /** Who chose it, and the only one who may read it before the launch. */
  readonly playerId: string;
  /** The computer seat it is for; absent for the player's own seats. */
  readonly slotId?: string;
  /**
   * The own seat it counts for. A choice whose seat its player has left goes
   * with them to another one and then counts for that one. Absent in a lobby stored before a player
   * could bring several units.
   */
  readonly ownSlotId?: string;
  readonly unit: IUnitPick;
}

/**
 * Durable snapshot needed to rebuild the server-resident campaign host from
 * the match store. The WebSocket server may run through a separate module
 * graph from the REST API in development, so co-op campaign registration
 * cannot rely on an API-route-local in-memory map.
 */
export interface IMatchCoopCampaignRegistration {
  readonly campaignId: string;
  readonly state: ICampaignAuthoritativeState;
  readonly arbitrationMode?: GmArbitrationMode;
}

export interface IMatchCoopMission {
  readonly campaignId: string;
  readonly sessionId: string;
  readonly missionId: string;
  readonly acceptedHead: {
    readonly branchId: string;
    readonly revision: number;
    readonly effectiveGeneration: number;
  };
  readonly requestFingerprint: string;
  readonly deployingPlayerIds?: readonly string[];
  /** Names by player id at the launch; a mission has no seats to hold them. */
  readonly playerNames?: Readonly<Record<string, string>>;
  /**
   * Roster identity and assigned-copy digest of each bound player built-in,
   * so recovery reads the server's copy instead of today's catalog. Never
   * construction. Absent on matches launched before it or with none bound.
   */
  readonly assignedCatalogUnits?: readonly IAssignedCatalogUnit[];
  /**
   * The crew besides the driver of each deployed vehicle, by roster unit id.
   * Absent on matches launched before it or without a vehicle.
   */
  readonly crewIds?: Readonly<Record<string, readonly string[]>>;
}

/**
 * `IMatchMeta` — durable description of a match. Anything a server
 * restart would need to rebuild the `ServerMatchHost` belongs here.
 */
export interface IMatchMeta {
  readonly matchId: string;
  readonly hostPlayerId: string;
  readonly playerIds: readonly string[];
  readonly sideAssignments: readonly ISideAssignment[];
  readonly status: MatchStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly config: IMatchConfig;
  /**
   * Lobby/matchmaking fields. `roomCode` is the 6-char shareable invite
   * code (case-insensitive); `layout` drives seat generation; `seats` is
   * the live lobby state. Optional on the interface so older fixtures
   * stay backwards-compatible, but lobby match creation always populates
   * them.
   */
  readonly roomCode?: string;
  readonly layout?: TeamLayout;
  readonly seats?: readonly IMatchSeat[];
  /** The host's chosen name while no seat in the lobby holds it. */
  readonly lobbyHost?: IPlayerRef;
  readonly unitBootstrap?: readonly IMatchUnitBootstrapEntry[];
  /**
   * With hidden information: what the players chose so far, until the launch
   * turns it into `unitBootstrap`. No request or message may show it.
   */
  readonly sealedPicks?: readonly ISealedPick[];
  readonly coopCampaign?: IMatchCoopCampaignRegistration;
  readonly coopMission?: IMatchCoopMission;
  /**
   * When the host ended this co-op campaign session, ISO. Its own field
   * because `completed` does not say it: a co-op match closed any other way
   * keeps that status and can still be rebuilt.
   */
  readonly coopSessionEndedAt?: string;
  /**
   * This co-op session is open only once its campaign has a game master's seat
   * for it, the last thing its creation writes. Without one the creation failed
   * or was cut short, and the session is nothing. Absent on a session created
   * without a campaign database or before this existed: open as it is stored.
   */
  readonly coopOpensWithSeat?: true;
  /**
   * Who hosted this match before the role first moved to somebody else.
   * `claim` is there while they can still get it back: by returning to a
   * seat they held when they lost it, `returnBy` (ISO) at the latest.
   * Written by host migration; absent while the role never moved and on rows
   * from before it existed.
   */
  readonly firstHost?: {
    readonly playerId: string;
    readonly claim?: {
      readonly slotIds: readonly string[];
      readonly returnBy: string;
    };
  };
  /**
   * Who counts as away in the running battle, and the answers still open.
   * Absent on rows from before it existed, and while there is nothing.
   */
  readonly away?: IAwayState;
  /** Private acknowledgements in the existing metadata JSON. Votes have no
   * battle event, and their ids must survive withdrawal and server restart. */
  readonly voteReceipts?: readonly {
    readonly playerId: string;
    readonly intentId: string;
    readonly kind: 'Concede' | 'DeclineConcede';
    readonly side: string;
    readonly proposalOnly: boolean;
    readonly proposalNumber?: number;
  }[];
  /** Private per-side number retained when the last vote is withdrawn. */
  readonly concessionNumbers?: Readonly<Record<string, number>>;
  /**
   * Every delivery number of this match was given in the live order. Set when
   * the match is created. Absent on matches from an app that also numbered in
   * the order of the record: nobody can tell there which event a number names.
   */
  readonly numbersInLiveOrder?: true;
  /**
   * Compare-and-swap token for metadata writes. Every `updateMatchMeta`,
   * `updateMatchMetaIf` and `closeMatch` bumps it; an event append does not.
   * Absent on rows written before it existed, which read as 0 (see
   * `metaRevision`), so no migration or DDL is needed and an older binary
   * simply ignores the extra JSON key.
   */
  readonly revision?: number;
}

/**
 * Patch shape for `updateMatchMeta`. Only mutable fields are exposed —
 * Identity and campaign linkage are immutable. Config is editable only
 * for historical matches without recorded rules. After a rules binding,
 * stores also refuse changes to the original unit bootstrap.
 *
 * `roomCode` is widened to `string | null | undefined` so callers can
 * explicitly clear a previously-set invite code by passing `null`.
 * Implementations MUST treat `null` as "remove the field"; `undefined`
 * (the absence of the key in the patch) means "leave it alone". This
 * removes the previous `undefined as unknown as string` smuggling at
 * the `ServerMatchHost` lobby-launch path.
 */
export type IMatchMetaPatch = Partial<
  Pick<
    IMatchMeta,
    | 'hostPlayerId'
    | 'playerIds'
    | 'sideAssignments'
    | 'status'
    | 'config'
    | 'seats'
    | 'lobbyHost'
    | 'layout'
    | 'unitBootstrap'
    | 'sealedPicks'
    | 'coopSessionEndedAt'
    | 'firstHost'
    | 'away'
    | 'voteReceipts'
    | 'concessionNumbers'
  >
> & {
  readonly roomCode?: string | null;
};

/** Outcome of a guarded metadata write; `meta` is the resulting or current row. */
export type MatchMetaUpdateResult =
  | { readonly kind: 'applied'; readonly meta: IMatchMeta }
  | { readonly kind: 'conflict'; readonly meta: IMatchMeta };

// Durable publication outbox

/**
 * One durable publication record: "this committed event has not yet
 * been handed to recipients".
 *
 * `Commit Precedes Recipient Publication` asks for publication to be
 * driven by records written in the SAME transaction as the command
 * batch: the row survives the process, so a later drain can finish the
 * delivery without re-executing the command. The event is carried ON
 * the row rather than looked up from the log, so a drain never has to
 * re-read the stream to find out what to send.
 *
 * NOT CLAIMED: per-recipient state. The requirement names "records AND
 * cursors"; this is the records half only. A record carries ONE global
 * published mark, so a drain that reached player A and not player B
 * marks it done for both. The per-viewer cursors that would close that
 * gap exist already (`ctx.deliveryCursors`) and are deliberately not
 * consulted; until they are, what covers a half-delivered frame is the
 * SessionJoin `lastSeq` replay, not this outbox.
 */
export interface IMatchPublication {
  readonly matchId: string;
  /** The authority sequence of the committed event. */
  readonly sequence: number;
  /** The command whose batch committed it. */
  readonly commandId: string;
  readonly event: IGameEvent;
  readonly createdAt: string;
}

/**
 * The outbox half of a store, narrowed so a caller can hold exactly
 * the surface a drain needs and nothing else. Optional on `IMatchStore`
 * for the same reason `appendCommandBatch` is.
 *
 * Implementations that offer these methods MUST write the publication rows
 * inside the SAME transaction as `appendCommandBatch`. Writing them
 * afterwards would reintroduce the dual-write hole the outbox exists
 * to close: a commit with no publication record is an event nobody
 * will ever be told about.
 *
 * Enforced by test, not by types — the contract suite makes a
 * publication write fail on its own and asserts the events went down
 * with it, which a dual-writing store fails.
 */
export interface IPublicationOutboxStore {
  /**
   * Unpublished records for this match, ascending by sequence. An
   * unknown match answers `[]` rather than throwing
   * `MatchNotFoundError`, deliberately unlike every other reader here:
   * a boot-time drain that threw on one unknown match would take down
   * the resume for every other match beside it.
   */
  listPendingPublications(
    matchId: string,
  ): Promise<readonly IMatchPublication[]>;

  /**
   * Mark the given sequences delivered. Never touches the committed
   * events themselves — marking is about DELIVERY, not about the log a
   * reconnecting client replays.
   *
   * Idempotent means only that a repeat leaves the PENDING set the
   * same. Whether the FIRST mark's timestamp survives a repeat is
   * deliberately unspecified — nothing reads it back, so a rule about
   * it is one no test could ever fail on.
   */
  markPublicationsPublished(
    matchId: string,
    sequences: readonly number[],
  ): Promise<void>;
}

// Terminal combat outcome outbox

/**
 * The durable combat-to-campaign authority boundary. The canonical outcome
 * payload is written inside the terminal command transaction; `publishedAt`
 * records only the in-process notification attempt, never campaign receipt.
 */
export interface IMatchCombatOutcomeOutbox {
  readonly matchId: string;
  readonly outcomeId: string;
  readonly outcomeVersion: number;
  readonly outcome: ICombatOutcome;
  readonly createdAt: string;
  readonly publishedAt: string | null;
}

/**
 * Narrow store port used by post-verify and restart outcome publication.
 * Optional on `IMatchStore` like `appendCommandBatch`;
 * capable stores write `batch.combatOutcome` in that same transaction, then
 * expose only read/mark operations to publication.
 */
export interface ICombatOutcomeOutboxStore {
  getCombatOutcomeOutbox(
    matchId: string,
  ): Promise<IMatchCombatOutcomeOutbox | null>;
  markCombatOutcomePublished(matchId: string, outcomeId: string): Promise<void>;
}

/** Structural capability guard, matching the batch/publication-port pattern. */
export function hasCombatOutcomeOutbox(
  store: IMatchStore,
): store is IMatchStore & ICombatOutcomeOutboxStore {
  const candidate = store as Partial<ICombatOutcomeOutboxStore>;
  return (
    typeof candidate.getCombatOutcomeOutbox === 'function' &&
    typeof candidate.markCombatOutcomePublished === 'function'
  );
}

// History-rebuild admission

/**
 * Narrow store port answering one question about a match's authoritative
 * history: is a correction lease rebuilding it right now?
 *
 * A port rather than a host field because the answer is DURABLE and
 * per-stream. A field on the host context would be read once at
 * construction and then be wrong for the whole life of the host — a
 * rewind acquired after boot would go unnoticed, and one released during
 * a match would block commands forever.
 */
export interface IMatchStreamRebuildStore {
  /**
   * The live rebuild on this match's stream, or null. Reads only: a
   * refusal must leave the history a correction is about to replace
   * exactly as it found it.
   */
  readMatchStreamRebuild(matchId: string): StreamRebuildRefusal | null;
}

/**
 * Structural capability guard, matching the outbox pattern above.
 *
 * Absent is not broken. A browser host or a unit-test harness has no
 * database to hold a correction lease, so it can have no rebuild in
 * progress — the same convention `commandRejectionAudit` documents,
 * where the missing collaborator means the fact does not exist rather
 * than that the command is withheld.
 */
export function hasMatchStreamRebuildReader(
  store: IMatchStore,
): store is IMatchStore & IMatchStreamRebuildStore {
  const candidate = store as Partial<IMatchStreamRebuildStore>;
  return typeof candidate.readMatchStreamRebuild === 'function';
}

/**
 * True iff the store keeps a durable publication outbox. A structural
 * flag, exactly as `appendCommandBatch` is: a store without one is not
 * broken, it simply has no publication record to resume from.
 *
 * It checks the two methods EXIST and nothing else — it cannot see
 * whether an implementation honours the same-transaction rule on
 * `IPublicationOutboxStore`.
 * `matchPublicationOutbox.test.ts` is what enforces that.
 */
export function hasPublicationOutbox(
  store: IMatchStore,
): store is IMatchStore & IPublicationOutboxStore {
  const candidate = store as Partial<IPublicationOutboxStore>;
  return (
    typeof candidate.listPendingPublications === 'function' &&
    typeof candidate.markPublicationsPublished === 'function'
  );
}

// Per-viewer delivery mapping

/**
 * One slot in a viewer's delivery record. `deliverySequence` is the
 * array index; `authoritySequence` is the authority event it carried,
 * or -1 for a send-failure / unsequenced slot. Same shape as
 * `ViewerDeliveryCursors`.
 */
export interface IViewerDeliveryRecord {
  readonly matchId: string;
  readonly playerId: string;
  readonly deliverySequence: number;
  readonly authoritySequence: number;
}

/**
 * Optional durable copy of `ViewerDeliveryCursors` (leaf 3.1). A store
 * without it keeps the process-local cursors only — socket-binding tests
 * have no DB.
 */
export interface IViewerDeliveryStore {
  appendViewerDeliveryRecord(record: IViewerDeliveryRecord): Promise<void>;
  /** Stores all the records in one transaction, or none of them. */
  appendViewerDeliveryRecords(
    records: readonly IViewerDeliveryRecord[],
  ): Promise<void>;
  listViewerDeliveryRecords(
    matchId: string,
  ): Promise<readonly IViewerDeliveryRecord[]>;
}

export function hasViewerDeliveryStore(
  store: IMatchStore,
): store is IMatchStore & IViewerDeliveryStore {
  const candidate = store as Partial<IViewerDeliveryStore>;
  return (
    typeof candidate.appendViewerDeliveryRecord === 'function' &&
    typeof candidate.appendViewerDeliveryRecords === 'function' &&
    typeof candidate.listViewerDeliveryRecords === 'function'
  );
}

/** A participant's durable highest contiguous applied delivery receipt. */
export interface IViewerDeliveryAcknowledgement {
  readonly matchId: string;
  readonly playerId: string;
  readonly deliverySequence: number;
}

/** Optional receipt port; old stores continue with deliveryCursor fallback. */
export interface IViewerDeliveryAcknowledgementStore {
  acknowledgeViewerDelivery(
    acknowledgement: IViewerDeliveryAcknowledgement,
  ): Promise<void>;
  getViewerDeliveryAcknowledgement(
    matchId: string,
    playerId: string,
  ): Promise<IViewerDeliveryAcknowledgement | null>;
}

export function hasViewerDeliveryAcknowledgementStore(
  store: IMatchStore,
): store is IMatchStore & IViewerDeliveryAcknowledgementStore {
  const candidate = store as Partial<IViewerDeliveryAcknowledgementStore>;
  return (
    typeof candidate.acknowledgeViewerDelivery === 'function' &&
    typeof candidate.getViewerDeliveryAcknowledgement === 'function'
  );
}

// Errors

/**
 * Thrown when an `appendEvent` call uses a sequence number that already
 * exists for the match. This is a hard error — the caller should treat
 * it as a server bug (concurrent writers to the same match) and close
 * the match with `STORE_FAILURE`.
 */
export class MatchStoreSequenceCollisionError extends Error {
  constructor(
    public readonly matchId: string,
    public readonly sequence: number,
  ) {
    super(
      `Sequence collision: match ${matchId} already has an event at sequence ${sequence}`,
    );
    this.name = 'MatchStoreSequenceCollisionError';
  }
}

/** Another lobby already owns this normalized invite code. */
export class RoomCodeCollisionError extends Error {
  constructor(readonly roomCode: string) {
    super(`Lobby room code already in use: ${roomCode}`);
    this.name = 'RoomCodeCollisionError';
  }
}

/** Thrown when a method is called for a match that doesn't exist. */
export class MatchNotFoundError extends Error {
  constructor(public readonly matchId: string) {
    super(`Match not found: ${matchId}`);
    this.name = 'MatchNotFoundError';
  }
}

/**
 * Whether a store threw because the match does not exist. It goes by name:
 * server.js and the routes load separate copies of the class around one
 * shared store, so `instanceof` misses the other copy's errors.
 */
export function isMatchNotFound(error: unknown): error is MatchNotFoundError {
  return error instanceof Error && error.name === 'MatchNotFoundError';
}

/** A match's record, or null when the store holds no such match. */
export async function findMatchMeta(
  store: Pick<IMatchStore, 'getMatchMeta'>,
  matchId: string,
): Promise<IMatchMeta | null> {
  try {
    return await store.getMatchMeta(matchId);
  } catch (error) {
    if (isMatchNotFound(error)) return null;
    throw error;
  }
}

export type JournalBatchRecovery =
  | { readonly kind: 'unchanged' | 'recovered' }
  | {
      readonly kind: 'blocked';
      readonly reason: 'partial-history';
      readonly evidence: readonly string[];
      /** An unavailable mirror can be retried. Corrupt history cannot. */
      readonly retryable?: true;
    };

/** A friend who joined through the home door, as the store keeps them. */
export interface IKeptGuest {
  readonly playerId: string;
  readonly displayName: string;
  /** Ed25519 public key (32 bytes raw), base64. */
  readonly publicKey: string;
  /** The matching private key, pkcs8 PEM. */
  readonly privateKey: string;
  /** SHA-256, in hex, of the newest session secret; the secret is not kept. */
  readonly sessionDigest: string;
}

/** The host can name and forget a device without ever seeing its proof. */
export type IHomeDevice = IHomeDoorDevice;
export type HomeDeviceKind = IHomeDevice['kind'];

/** The home door guests of each game. */
export interface IHomeGuestBook {
  /** Back up both databases before adding the device table on first use. */
  prepareDevices(): Promise<void>;
  devices(): readonly IHomeDevice[];
  /** A browser secret's digest or a verified MekStation identity key. */
  device(kind: HomeDeviceKind, proof: string): IHomeDevice | undefined;
  allow(kind: HomeDeviceKind, proof: string, displayName: string): IHomeDevice;
  /** The binding still names the current session of this player in this match. */
  ownsSession(matchId: string, playerId: string, deviceId: string): boolean;
  /** Revoke the device and return only the sessions that were still its own. */
  forget(deviceId: string): readonly { matchId: string; playerId: string }[];
  findPlayer(
    matchId: string,
    playerId: string,
  ): (IKeptGuest & { readonly lastJoinedAt: string }) | undefined;
  find(
    matchId: string,
    sessionDigest: string,
  ): (IKeptGuest & { readonly lastJoinedAt: string }) | undefined;
  /** Names for the host, including guests who have not connected again yet. */
  list(
    matchId: string,
  ): readonly Pick<IKeptGuest, 'playerId' | 'displayName'>[];
  /** Adds or updates a guest and returns the time the session began. */
  keep(matchId: string, guest: IKeptGuest, deviceId?: string): string;
  /** Whether the player joined this game through the home door. */
  holds(matchId: string, playerId: string): boolean;
}

/**
 * `IMatchStore` — the persistence boundary for the multiplayer server.
 *
 * All methods are async so future implementations can use a network
 * backend without changing call sites. Synchronous implementations
 * (like `InMemoryMatchStore`) satisfy the contract via `Promise.resolve`.
 *
 * Optional branch / participant / cursor capabilities. Participant and
 * cursor keys are campaign/session/grant, not matchId — this is a
 * facade so both store boundaries can carry the same ports.
 */
export interface IMatchStore
  extends
    Partial<IEventHistoryBranchPort>,
    Partial<ICampaignSessionParticipantPort>,
    Partial<IParticipantDeliveryCursorPort>,
    Partial<IPublicationOutboxStore>,
    Partial<ICombatOutcomeOutboxStore>,
    Partial<IViewerDeliveryStore> {
  /** Kept home door guests; a store without it forgets them. */
  readonly homeGuests?: IHomeGuestBook;

  /**
   * Persist a brand-new match. Implementations MUST reject if a match
   * with the same `matchId` already exists. Metadata and any opening
   * events commit together, or neither commits.
   */
  createMatch(
    meta: IMatchMeta,
    initialEvents?: readonly IGameEvent[],
  ): Promise<string>;

  /**
   * Append a single event. Sequence collisions MUST reject with
   * `MatchStoreSequenceCollisionError`. Implementations are responsible
   * for transactional all-or-nothing behaviour.
   */
  appendEvent(matchId: string, event: IGameEvent): Promise<void>;

  /**
   * Return all live (unsuperseded) events with sequence >= `fromSeq`
   * (default 0) through `throughSeq` inclusive (default all), in ascending
   * sequence order. An unknown match throws
   * `MatchNotFoundError`.
   */
  getEvents(
    matchId: string,
    fromSeq?: number,
    throughSeq?: number,
  ): Promise<readonly IGameEvent[]>;

  /**
   * Return the meta blob for a match. Throws `MatchNotFoundError` if
   * the match doesn't exist.
   */
  getMatchMeta(matchId: string): Promise<IMatchMeta>;

  /**
   * Resolve a 6-char invite room code to the underlying
   * match meta. Returns `null` if no match has that code (or the
   * match's `roomCode` was cleared on launch). Implementations MUST
   * normalise input to upper-case and ignore separator characters
   * before looking up.
   */
  getMatchByRoomCode(roomCode: string): Promise<IMatchMeta | null>;

  /**
   * Apply a partial patch to the meta blob. The `updatedAt` field is
   * stamped automatically by the implementation.
   */
  updateMatchMeta(matchId: string, patch: IMatchMetaPatch): Promise<void>;

  /**
   * Apply `patch` only if the stored revision still equals
   * `guard.expectedRevision`, as one atomic step. A stale revision (or, in
   * the durable store, a row another connection changed since it was read)
   * answers `conflict` with the current metadata and writes nothing. Every
   * seat writer goes through this via `updateMatchSeats`, so two writers can
   * no longer overwrite each other's seats. An illegal status edge still
   * throws, and an unknown match throws `MatchNotFoundError`.
   */
  updateMatchMetaIf(
    matchId: string,
    guard: { readonly expectedRevision: number },
    patch: IMatchMetaPatch,
  ): Promise<MatchMetaUpdateResult>;

  /**
   * Mark the match as `completed` and free any in-memory bookkeeping.
   * Idempotent — closing an already-closed match is a no-op.
   */
  closeMatch(matchId: string): Promise<void>;

  /**
   * Enumerate the metadata of every match the store currently tracks,
   * optionally filtered by `status`.
   *
   * The joinable-lobby query reads `status: 'lobby'` matches and the
   * spectatable-match query reads `status: 'active'` matches through
   * this one method. No separate index structure is introduced — the
   * durable store already keeps a `status` column index, and the
   * in-memory store scans its small Map.
   */
  listMatches(filter?: {
    readonly status?: MatchStatus;
  }): Promise<readonly IMatchMeta[]>;

  /**
   * Append one command's events as a single atomic, contiguous batch.
   *
   * OPTIONAL on the interface so a store can be adapted without every
   * implementation moving at once - the capability is a structural flag
   * a caller tests for, exactly as the campaign event store does. A
   * store WITHOUT it is not broken, it simply has no command boundary
   * yet and callers keep using `appendEvent`.
   *
   * Never throws for an expected outcome: a revision conflict, a
   * recognised retry, a reused identity, and a gapped batch are all
   * typed results, because a caller that cannot tell them apart will
   * retry the ones that can never succeed.
   */
  appendCommandBatch?(
    matchId: string,
    batch: IMatchCommandBatch,
    /** Local, synchronous sibling write. Only for a fresh batch, inside its transaction. */
    beforeCommit?: () => undefined,
  ): Promise<MatchBatchAppendResult>;

  /**
   * Mirror a freshly created match's opening events into the journal so
   * the stream has a head before any command batch commits.
   *
   * WHY IT IS A SEPARATE ENTRY POINT. The opening events are persisted
   * one at a time through `appendEvent`, which is not the batch
   * boundary `appendCommandBatch` mirrors - so without this the journal
   * stayed empty until the first command, and that command declared a
   * revision derived from a match log that had already run ahead of the
   * head. Calling it is idempotent: the command identity is derived
   * from the match id, so a second call recognises its own prior seed.
   *
   * OPTIONAL as a structural flag, exactly as `appendCommandBatch` is.
   * A store without a journal simply does not offer it. Implementations
   * may throw when the stored opening identity conflicts with the seed;
   * other mirror refusals are only counted.
   */
  seedJournalFromInitialEvents?(
    matchId: string,
    events: readonly IGameEvent[],
  ): Promise<void>;

  getCommandReceipt?(
    matchId: string,
    commandId: string,
  ): Promise<IMatchCommandReceipt | null>;

  /**
   * Current durable command head, ordered by its final committed revision.
   * Recovery uses this receipt only to verify a journal refold; it never
   * rewrites or synthesizes the receipt.
   */
  getLastCommandReceipt?(matchId: string): Promise<IMatchCommandReceipt | null>;

  /** Receipts of the commands that end at `fromRevision` or later, in order. */
  getCommandReceiptsFrom?(
    matchId: string,
    fromRevision: number,
  ): Promise<readonly IMatchCommandReceipt[]>;

  /** Everybody with a command in the match as it stands, the server included; not its creator. */
  getCommandActors?(matchId: string): Promise<readonly string[]>;

  /**
   * True when a rewind archived a receipt with this command id. The host
   * rejects client reuse even for older rows lacking a request fingerprint.
   * Inside the write transaction, `reusesSupersededCommand` fences races
   * when either side identifies a client request. Generated ids with no
   * fingerprint on either side can be reused by a rebuild. An unknown
   * match throws `MatchNotFoundError`.
   * Optional, like `supersedeFrom`: a store that cannot supersede has no
   * archived receipts.
   */
  hasSupersededCommand?(
    matchId: string,
    commandId: string,
    actorId?: string,
  ): Promise<boolean>;
  /** Only for a fresh order after the local receipt lookup. A shared
   * journal gives command ids global scope across matches and streams. */
  journalCommandIdTaken?(matchId: string, commandId: string): boolean;

  /**
   * Restore missing journal batches from durable command receipts. An
   * explicit branch (null for the live path) requires a verified prefix.
   * Omitting it retains the live-path boot reader for legacy matches.
   * A refusal is typed and must be returned before mutating the journal when
   * the stored receipt history itself is incomplete or corrupt.
   */
  recoverJournalBatches?(
    matchId: string,
    servedBranchId?: string | null,
  ): Promise<JournalBatchRecovery>;

  /**
   * Move the live match-log tail from `fromSequence` inclusive into
   * superseded sibling storage. A rewind activation uses this so the
   * next append can reuse the cut sequence. Cutting a committed ending
   * also archives its outcome, freeing the live slot for a new ending.
   * Durable viewer delivery records and acknowledgements are discarded
   * for the entire match in the same transaction, because rebuilt
   * replay renumbers from zero.
   * Optional: a store without it still has the old full-log unique space.
   */
  supersedeFrom?(
    matchId: string,
    fromSequence: number,
    at: string,
  ): Promise<void>;

  /**
   * Reads a match's signed record and names what does not fit. Optional: a
   * store that forgets its matches with the process has nothing to check.
   */
  checkMatchRecord?(matchId: string): MatchRecordCheck;

  /** The part before the damage; null when the record is not damaged. */
  intactMatchPart?(matchId: string): IIntactMatchPart | null;

  /** One page of the record, as the home door gives it to a friend's device. */
  matchRecordPage?(matchId: string, from: number): DoorRecordAnswer;

  /** What the record says of the match and its players when it began. */
  matchRecordHeader?(matchId: string): IMatchRecordHeader | null;

  /** The public key this computer signs its records with. */
  recordKey?(): string;

  /** The state digest recorded with the newest entry, if there is one. */
  readMatchRecordState?(matchId: string): IMatchRecordState | null;

  getJournalAuthorityStarted?(
    matchId: string,
  ): Promise<IMatchJournalAuthorityStarted | null>;

  /** Pending completed-match outcomes can be retried without recovering hosts. */
  listPendingOutcomeMatchIds?(): Promise<readonly string[]>;
}
