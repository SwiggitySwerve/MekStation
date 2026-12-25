/**
 * MatchHostRegistry — singleton-ish lookup for active `ServerMatchHost`
 * instances. The WebSocket upgrade handler asks for `getOrCreate(matchId)`;
 * if the match is quarantined or the meta is unknown, it returns null
 * and the handler closes with `MATCH_QUARANTINED` or `UNKNOWN_MATCH`.
 *
 * Wave 1 keeps the registry process-local. Production (multi-replica
 * server) needs sticky routing or a shared registry — out of scope here.
 */

import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';

import { ReplayQuarantineRegistry } from '@/lib/events/replay/ReplayQuarantineRegistry';
import { GameEventType } from '@/types/gameplay';
import { logger } from '@/utils/logger';

import type { DurableMatchStore } from './DurableMatchStore';
import type {
  IDeferredCheckpointWrite,
  IMatchRecoveryBlock,
  IMatchRecoveryOptions,
} from './MatchRecovery';

import { getDefaultMatchStore } from './getDefaultMatchStore';
import { picksUnitsInLobby } from './lobby/sealedPicks';
import { repairHostedEncounterCompletions } from './matchCompletion';
import { recoverActiveMatches } from './MatchRecovery';
import { buildMatchHostBootstrapFromMeta } from './matchUnitBootstrap';
import { restorePlayerNames } from './restorePlayerNames';
import { ServerMatchHost } from './ServerMatchHost';

/**
 * WHAT: the ReplayQuarantineRegistry scope for one combat match.
 * WHY: recoverActiveMatches and getOrCreate must name the same key
 * {authorityType: match, authorityId} or a refused session would look
 * healthy to the attach path.
 */
function matchAuthorityScope(matchId: string): {
  readonly authorityType: 'match';
  readonly authorityId: string;
} {
  return { authorityType: 'match', authorityId: matchId };
}

// =============================================================================
// Unit-bootstrap creation lives in `matchUnitBootstrap`; the registry
// only owns host lookup and lifecycle.
// =============================================================================

// =============================================================================
// Registry
// =============================================================================

export interface IRegistryDeps {
  /**
   * Match store the registry hands to every host. Defaults to the
   * module-level singleton `InMemoryMatchStore` so Wave 1 wiring is one
   * line.
   */
  store?: IMatchStore;
}

export class MatchHostRegistry {
  private readonly hosts = new Map<string, ServerMatchHost>();
  private readonly inFlight = new Map<
    string,
    Promise<ServerMatchHost | null>
  >();
  private generation = 0;
  private readonly store: IMatchStore;
  /**
   * Instance-owned, not a module singleton: each registry (including
   * test instances with an injected store) keeps its own ledger, and
   * `_reset` / a new `MatchHostRegistry()` starts empty so an absent
   * signal stays byte-identical to today. The process singleton from
   * `getMatchHostRegistry()` still owns exactly one ledger for the
   * life of that instance.
   */
  private quarantine: ReplayQuarantineRegistry;
  private blocked: readonly IMatchRecoveryBlock[] = [];

  constructor(deps: IRegistryDeps = {}) {
    this.store = deps.store ?? getDefaultMatchStore();
    this.quarantine = new ReplayQuarantineRegistry();
  }

  /**
   * WHAT: whether recovery quarantined this match id.
   * WHY: 19.x posture and the socket attach path need a read without
   * reaching into the private ReplayQuarantineRegistry.
   */
  isQuarantined = (matchId: string): boolean => {
    return this.quarantine.isQuarantined(matchAuthorityScope(matchId));
  };

  /**
   * WHAT: match ids recorded on the owned quarantine ledger at recovery.
   * WHY: 19.x can show posture from this list; this layer does not render.
   */
  quarantinedMatchIds = (): readonly string[] => {
    return Object.freeze(
      this.blocked
        .filter((entry) => this.isQuarantined(entry.matchId))
        .map((entry) => entry.matchId),
    );
  };

  /**
   * WHAT: typed blocked verdicts from the last recovery sweep.
   * WHY: the previous caller discarded `result.blocked`; the list must
   * stay visible after boot.
   */
  blockedMatches = (): readonly IMatchRecoveryBlock[] => {
    return this.blocked;
  };

  /**
   * Get or create a host for `matchId`. Returns null if the match is
   * quarantined (recovery refused its authority) or if the match meta
   * doesn't exist in the store — the caller MUST create the meta via
   * the REST `POST /matches` route before opening a WebSocket.
   *
   * The registry boots the host from durable unit metadata rather than
   * inventing placeholder units at socket-connection time.
   *
   * Per `add-authoritative-roll-arbitration` (Wave 3a): an optional
   * `diceSeed` lets the WebSocket upgrade handler propagate the
   * `?seed=N` debug query param. When set, the host's dice roller is
   * `SeededDiceRoller` (deterministic) instead of `CryptoDiceRoller`
   * (production).
   *
   * THIS LAYER DOES NOT ENFORCE THAT. The refusal lives in
   * `multiplayerHttpServer.js` (`readDebugDiceSeed`), which drops the param in production before
   * it ever reaches here - the seed is client-supplied on the upgrade
   * URL, so honouring it would let the caller pick the server's dice.
   * Anything else that learns to pass `diceSeed` must gate it itself;
   * this signature will accept whatever it is given.
   */
  getOrCreate = async (
    matchId: string,
    options: { diceSeed?: number } = {},
  ): Promise<ServerMatchHost | null> => {
    const existing = this.hosts.get(matchId);
    if (existing && !existing.isClosed()) return existing;

    // Refused recovery must not fall through to a fresh empty host.
    if (this.isQuarantined(matchId)) return null;

    const pending = this.inFlight.get(matchId);
    if (pending) return pending;

    // Publish before yielding, so first sockets share bootstrap and co-op
    // recovery. The first caller's options own this creation attempt.
    const creation = this.createHost(matchId, options, this.generation).finally(
      () => {
        if (this.inFlight.get(matchId) === creation)
          this.inFlight.delete(matchId);
      },
    );
    this.inFlight.set(matchId, creation);
    return creation;
  };

  private createHost = async (
    matchId: string,
    options: { diceSeed?: number },
    generation: number,
  ): Promise<ServerMatchHost | null> => {
    let meta;
    let opened: boolean;
    try {
      meta = await this.store.getMatchMeta(matchId);
      opened = (await this.store.getEvents(matchId, 0)).some(
        (event) => event.type === GameEventType.GameStarted,
      );
    } catch {
      return null;
    }
    if (generation !== this.generation) return null;
    if (meta.status === 'completed') return null;

    let host: ServerMatchHost;
    // The opening is stored once, so after a restart a lobby opened before it
    // is rebuilt from its events. A new host would be refused and close, which
    // is right only for an opening that was cut off halfway.
    if (meta.coopMission || opened) {
      await this.recoverActiveMatches(matchId);
      return generation === this.generation ? this.get(matchId) : null;
    }
    try {
      const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
        diceSeed: options.diceSeed,
      });
      if (generation !== this.generation) return null;
      host = ServerMatchHost.create(matchId, this.store, {
        ...bootstrap,
        opensAtLaunch: picksUnitsInLobby(meta),
      });
      // A host whose opening events were refused has closed itself and
      // must never be registered or handed to a socket.
      await host.whenOpeningSaved();
      if (generation !== this.generation) return null;
    } catch (e) {
      logger.warn(`[MatchHostRegistry] failed to bootstrap ${matchId}`, e);
      return null;
    }
    this.hosts.set(matchId, host);
    return host;
  };

  /** Look up a host without creating one. */
  get = (matchId: string): ServerMatchHost | null => {
    return this.hosts.get(matchId) ?? null;
  };

  /**
   * harden-multiplayer-transport (M2), design D3 — server-startup match
   * recovery. Enumerates every `active` match in the durable store,
   * rebuilds a `ServerMatchHost` for each by replaying its persisted
   * event log, and registers the rebuilt hosts so the WebSocket upgrade
   * handler's `getOrCreate` returns the recovered instance (not a fresh
   * stub). Passes the owned quarantine ledger so a blocked match is
   * recorded, not discarded. Returns recovered, failed, and blocked.
   *
   * Idempotent: a match already tracked in the registry is left as-is
   * — recovery never clobbers a live host.
   */
  recoverActiveMatches = async (
    matchId?: string,
    options?: IMatchRecoveryOptions,
  ): Promise<{
    readonly recovered: number;
    readonly failed: number;
    readonly blocked: readonly IMatchRecoveryBlock[];
    readonly deferredCheckpointWrites?: readonly IDeferredCheckpointWrite[];
  }> => {
    const generation = this.generation;
    const result = await recoverActiveMatches(
      this.store,
      this.quarantine,
      matchId,
      options,
    );
    // Checkpoints are a cache keyed by history, not by this registry, so a
    // reset does not void them: the queued writes go back either way.
    const deferred =
      result.deferredCheckpointWrites === undefined
        ? {}
        : { deferredCheckpointWrites: result.deferredCheckpointWrites };
    // Reset invalidates a pending sweep as well as fresh bootstrap. These
    // recovered hosts have never been attached to a socket in this registry.
    if (generation !== this.generation) {
      return {
        recovered: 0,
        failed: result.failed.length,
        blocked: this.blocked,
        ...deferred,
      };
    }
    this.blocked = [
      ...this.blocked.filter(
        (entry) => matchId !== undefined && entry.matchId !== matchId,
      ),
      ...result.blocked,
    ];
    for (const [matchId, host] of Array.from(result.hosts.entries())) {
      const existing = this.hosts.get(matchId);
      if (!existing || existing.isClosed()) {
        this.hosts.set(matchId, host);
      }
    }
    return {
      recovered: result.hosts.size,
      failed: result.failed.length,
      blocked: this.blocked,
      ...deferred,
    };
  };

  /** Boot repair of hosted encounters whose completion failed after close. */
  repairHostedEncounters = (): ReturnType<
    typeof repairHostedEncounterCompletions
  > => repairHostedEncounterCompletions(this.store);

  /** Writes the replays of finished matches the library does not have yet. */
  retryUnsavedReplays = async (): Promise<void> => {
    const { retryUnsavedReplays } = await import('./publishMatchReplay');
    await retryUnsavedReplays(this.store);
  };

  /** Number of currently-tracked hosts (open or otherwise). */
  size = (): number => {
    return this.hosts.size;
  };

  /**
   * Close + drop a host. Called on `DELETE /matches/:id` and on
   * server shutdown.
   */
  closeMatch = async (matchId: string): Promise<void> => {
    // A delete/shutdown arriving during bootstrap must close its result.
    await this.inFlight.get(matchId)?.catch(() => null);
    const host = this.hosts.get(matchId);
    if (!host) {
      await this.store.closeMatch(matchId);
      return;
    }
    await host.closeMatch();
    this.hosts.delete(matchId);
  };

  /** Test-only: drop everything. */
  _reset = (): void => {
    this.generation += 1;
    this.inFlight.clear();
    this.hosts.forEach((host) => {
      void host.closeMatch();
    });
    this.hosts.clear();
    this.blocked = [];
    this.quarantine = new ReplayQuarantineRegistry();
  };
}

const MATCH_HOST_REGISTRY_SLOT_KEY = Symbol.for(
  'mekstation.multiplayer.matchHostRegistry',
);

/** The process registry and whether boot recovery already swept it. */
interface IMatchHostRegistrySlot {
  registry: MatchHostRegistry | null;
  recoveryRan: boolean;
  /** Checkpoint writes the boot sweep queued for after listen. */
  deferredCheckpointWrites: IDeferredCheckpointWrite[];
}

type GlobalMatchHostRegistrySlot = typeof globalThis & {
  [MATCH_HOST_REGISTRY_SLOT_KEY]?: IMatchHostRegistrySlot;
};

/**
 * The one slot on globalThis that holds the registry and its recovery
 * flag, created empty on first use. server.js loads this module through
 * the tsx hook in a module graph separate from Next's API bundle; both
 * graphs reach the same slot through the Symbol.for key, as
 * getDefaultMatchStore does for the match store.
 */
function matchHostRegistrySlot(): IMatchHostRegistrySlot {
  const global = globalThis as GlobalMatchHostRegistrySlot;
  let slot = global[MATCH_HOST_REGISTRY_SLOT_KEY];
  if (!slot) {
    slot = {
      registry: null,
      recoveryRan: false,
      deferredCheckpointWrites: [],
    };
    global[MATCH_HOST_REGISTRY_SLOT_KEY] = slot;
  }
  return slot;
}

/**
 * The process registry, created on first use and held in the globalThis
 * slot, so the REST routes (Next's API graph) and the WS handler (the
 * socket runtime's tsx graph) look hosts up in the same instance.
 */
export function getMatchHostRegistry(): MatchHostRegistry {
  const slot = matchHostRegistrySlot();
  if (!slot.registry) {
    slot.registry = new MatchHostRegistry();
  }
  return slot.registry;
}

/**
 * Removes the lobbies that never started (`removeStaleLobbies`, durable store
 * only). Runs at boot before the server listens, so no socket holds one open.
 * A failure is logged and the boot goes on.
 */
function removeStaleLobbiesAtBoot(): void {
  try {
    const store = getDefaultMatchStore() as Partial<
      Pick<DurableMatchStore, 'removeStaleLobbies'>
    >;
    const removed = store.removeStaleLobbies?.() ?? 0;
    if (removed > 0) {
      logger.info(`[mp-boot] removed ${removed} stale lobby(ies)`);
    }
  } catch (error) {
    logger.error('[mp-boot] stale lobby removal failed', error);
  }
}

/**
 * harden-multiplayer-transport (M2), design D3 — server-startup
 * bootstrap. Run ONCE at server boot (before the WebSocket upgrade
 * handler starts accepting connections): re-instantiates a
 * `ServerMatchHost` for every `active` match found in the durable
 * store so a process restart never loses a live game.
 *
 * Idempotent per process — the flag lives in the same globalThis slot as
 * the registry, so a second call from either module graph is a no-op.
 */
export async function bootstrapMultiplayerServer(
  options: IMatchRecoveryOptions = {},
): Promise<{
  readonly recovered: number;
  readonly failed: number;
  /**
   * Present only on the sweep that queued checkpoint writes
   * (`deferCheckpointWrites`): the caller runs it once it listens.
   */
  readonly writeDeferredCheckpoints?: typeof writeDeferredRecoveryCheckpoints;
}> {
  const slot = matchHostRegistrySlot();
  if (slot.recoveryRan) {
    return { recovered: 0, failed: 0 };
  }
  slot.recoveryRan = true;
  await restorePlayerNames();
  removeStaleLobbiesAtBoot();
  const result = await getMatchHostRegistry().recoverActiveMatches(
    undefined,
    options,
  );
  slot.deferredCheckpointWrites.push(
    ...(result.deferredCheckpointWrites ?? []),
  );
  // After recovery: it closes ended active matches; this finishes closed ones.
  await getMatchHostRegistry().repairHostedEncounters();
  // After both: an ended match is closed and its encounter link settled.
  await getMatchHostRegistry().retryUnsavedReplays();
  if (result.recovered > 0 || result.failed > 0) {
    logger.info(
      `[mp-boot] recovered ${result.recovered} active match(es)` +
        (result.failed > 0 ? `, ${result.failed} failed` : ''),
    );
  }
  return {
    recovered: result.recovered,
    failed: result.failed,
    ...(options.deferCheckpointWrites === true
      ? { writeDeferredCheckpoints: writeDeferredRecoveryCheckpoints }
      : {}),
  };
}

/** The error's string `code`, if it carries one. */
function errorCode(error: unknown): string | undefined {
  const code = (error as { readonly code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** The error's code (or name) and message, for the drain's failure log. */
function checkpointWriteFailureReason(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return `${errorCode(error) ?? error.name}: ${error.message}`;
}

/**
 * Run the checkpoint writes a `deferCheckpointWrites` boot queued.
 * server.js calls this once its listener is up: recovery, then listen,
 * then the writes, so the writes no longer delay the first reconnect by
 * more than one match's write (it yields to pending I/O before each).
 *
 * Each write is the same row recovery used to write inline. A failure is
 * logged and the next write still runs: a checkpoint is a cache, and a
 * missing row only means the next boot replays from an earlier base.
 * SQLite I/O failures (full, read-only, busy, I/O) log at warn; anything
 * else (invalid metadata, a session canonical JSON refuses) is a defect
 * in what recovery produced and logs at error.
 *
 * `written` counts every write that completed without throwing: a new
 * row, an identical row already in the slot (`already-recorded`, a
 * restart with no moves), and a recovery that recorded no row because
 * its events ended past the head it read.
 */
export async function writeDeferredRecoveryCheckpoints(): Promise<{
  readonly written: number;
  readonly failed: number;
}> {
  const slot = matchHostRegistrySlot();
  const queued = slot.deferredCheckpointWrites.splice(0);
  let written = 0;
  let failed = 0;
  for (const entry of queued) {
    // A write is synchronous work over the whole session (canonical JSON
    // and its digest). Let sockets and requests that arrived meanwhile run
    // first, so a reconnect waits for at most one match's write.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    try {
      await entry.write();
      written += 1;
    } catch (error) {
      failed += 1;
      const message = `[mp-boot] checkpoint write after listen failed for ${entry.matchId} (${checkpointWriteFailureReason(error)})`;
      if (errorCode(error)?.startsWith('SQLITE_')) logger.warn(message, error);
      else logger.error(message, error);
    }
  }
  return { written, failed };
}

/**
 * Test-only: reset the registry held in the globalThis slot and delete
 * the slot (recovery flag included), so the next caller from any module
 * graph starts from an empty registry and a fresh boot recovery.
 */
export function _resetMatchHostRegistry(): void {
  const global = globalThis as GlobalMatchHostRegistrySlot;
  global[MATCH_HOST_REGISTRY_SLOT_KEY]?.registry?._reset();
  delete global[MATCH_HOST_REGISTRY_SLOT_KEY];
}
