/**
 * Read-only proof, for the Phase 5 cutover coordinator, that each browser
 * match log in a trusted snapshot copy is either an active local match the
 * browser can resume or a completed record that can be reviewed.
 *
 * Every rule belongs to its existing owner: the browser inventory verifies
 * the snapshot, the shared log reader gates each log (producer version,
 * Replay Library admission, opening and order), the browser cold-recovery
 * hydrator rebuilds the session from the copy's events and resumes the
 * recorded local dice and AI streams. Server recovery reads the installed
 * catalog for unassigned units, so there is no live network dependency.
 *
 * Only the snapshot, the installed catalog and, when the caller passes it,
 * the campaign SQLite copy are read. No live storage, network, custom-unit
 * library or global SQLite service is consulted. An assigned built-in is
 * resumed from its copy in that campaign handle through the browser's own
 * assignment rules, never from today's catalog; without the handle it is
 * refused. Completed records are checked by the gated reader only; their
 * outcomes are never replayed or published.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/game-session-management/spec.md
 */
import type Database from 'better-sqlite3';

import type { ReadCustomCombatDefinition } from '@/engine/InteractiveSession.recovery';
import type { IAdaptedUnit } from '@/engine/types';
import type { IMatchMetadataRecord } from '@/lib/p2p/matchLogStorageSchema';
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { hydrateRecoverableSessionWithReport } from '@/engine/InteractiveSession.persistence';
import { adaptAssignedCatalogUnits } from '@/engine/InteractiveSession.recovery';
import { parseBootstrapEnvironmentalConditions } from '@/lib/multiplayer/server/matchHostBootstrapSeeds';
import { deriveServerAdaptedUnits } from '@/lib/multiplayer/server/matchUnitBootstrap';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import {
  BrowserInventoryKind as Kind,
  BrowserInventoryStatus,
  type IBrowserStoreSnapshot,
} from '@/services/persistence/cutover/browser';
import { LocalBattleRandomError } from '@/simulation/core/recoverLocalBattleRandom';

import { canonicalJson, sha256Hex } from '../sqlite/sqliteCanonical';
import { compareText, readItemValue } from './reconcileContext';
import { verifySnapshot } from './reconcileInputs';
import {
  analyzeBrowserMatchLog,
  collectBrowserMatchLogs,
  type IBrowserMatchLog,
} from './reconcileMatchLogs';
import {
  BROWSER_CONTINUATION_FORMAT,
  type IBrowserContinuationCheck,
  type IBrowserContinuationVerification,
  type IReconcileBlocker,
} from './reconcileTypes';

class Refused extends Error {
  constructor(
    readonly code: string,
    readonly detail: string,
  ) {
    super(`${code}: ${detail}`);
  }
}

/** The live custom-unit library is outside the copy: never read it. */
const noLibraryRead: ReadCustomCombatDefinition = () => null;

/** Inputs beside the browser snapshot. */
export interface IVerifyBrowserContinuationsOptions {
  /**
   * The campaign SQLite copy that matches the snapshot, opened read-only by
   * the caller. Assigned built-ins are read from it and nowhere else.
   */
  readonly campaign?: Database.Database;
}

/** Hashable evidence behind one check: ids, codes, counts and digests. */
interface IEvidence {
  readonly metadataStatus: string | null;
  readonly state: 'suspended' | 'finished' | null;
  readonly eventCount: number;
  readonly producerVersion: number | null;
  readonly recordedSeed: number | null;
  readonly stateDigest: string | null;
  readonly openingDigest: string | null;
  readonly eventsSha256: string | null;
  /** `seeded-recovery`, `review-only`, or null when refused. */
  readonly proof: string | null;
  readonly recoveredUnits: readonly string[];
  /**
   * Session slot to recorded assignment digest, present only for a log that
   * lists assigned built-ins, so unassigned proofs hash as before.
   */
  readonly assignedConstructions?: Readonly<Record<string, string>>;
}

const EMPTY_EVIDENCE: IEvidence = {
  metadataStatus: null,
  state: null,
  eventCount: 0,
  producerVersion: null,
  recordedSeed: null,
  stateDigest: null,
  openingDigest: null,
  eventsSha256: null,
  proof: null,
  recoveredUnits: [],
};

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The one metadata record that owns the log, read from the copy. */
function readMetadata(
  snapshot: IBrowserStoreSnapshot,
  log: IBrowserMatchLog,
): IMatchMetadataRecord {
  const owners = log.items.filter((item) => item.kind === Kind.Match);
  if (owners.length === 0)
    throw new Refused('missing-metadata', 'no match record owns these events');
  if (owners.length > 1)
    throw new Refused(
      'ambiguous-log-ownership',
      `${owners.length} match records claim this id`,
    );
  const unverified = log.items.filter(
    (item) => item.status !== BrowserInventoryStatus.Verified,
  );
  if (unverified.length > 0)
    throw new Refused(
      'browser-item-not-verified',
      [
        ...new Set(
          unverified.map(
            (item) =>
              `${item.kind} ${item.status} ${item.issues.map((i) => i.code).join('+')}`,
          ),
        ),
      ].join(', '),
    );
  const value = readItemValue(snapshot, owners[0]);
  if (!value || typeof value !== 'object')
    throw new Refused('missing-metadata', 'match record is unreadable');
  return value as IMatchMetadataRecord;
}

/**
 * An assigned built-in binds construction bytes held only in the campaign
 * store; the browser copy carries their digest, not the bytes. Without the
 * campaign handle any listed assignment is refused, naming its slots.
 */
function refuseAssignedConstruction(meta: IMatchMetadataRecord): never {
  const assigned: unknown = meta.assignedCatalogUnits;
  const slots = Array.isArray(assigned)
    ? assigned.map((entry) =>
        String((entry as { sessionUnitId?: unknown })?.sessionUnitId),
      )
    : [];
  throw new Refused(
    'unresolved-provenance',
    `assigned construction for [${slots.join(', ')}] is held only in the campaign store`,
  );
}

/**
 * The browser's assigned built-ins, adapted from the campaign handle by the
 * browser's own assignment rules (slot, ref and digest). Any failure is a
 * refusal; there is no catalog fallback.
 */
async function adaptAssigned(
  session: IGameSession,
  meta: IMatchMetadataRecord,
  campaign: Database.Database | undefined,
): Promise<ReadonlyMap<string, IAdaptedUnit>> {
  const assignments = meta.assignedCatalogUnits;
  if (assignments === undefined) return new Map();
  if (campaign === undefined) refuseAssignedConstruction(meta);
  try {
    return await adaptAssignedCatalogUnits(
      session,
      assignments,
      (campaignId, unit) => readAssignedDesign(campaignId, unit, campaign),
    );
  } catch (error) {
    throw new Refused('assigned-construction-refused', message(error));
  }
}

interface IContinuation {
  readonly recoveredUnits: readonly string[];
  readonly assignedConstructions?: Readonly<Record<string, string>>;
}

/** The continuation the browser builds, from the copies and catalog only. */
async function proveContinuation(
  matchId: string,
  events: readonly IGameEvent[],
  stateDigest: string,
  meta: IMatchMetadataRecord,
  campaign: Database.Database | undefined,
): Promise<IContinuation> {
  let hydrated: Awaited<ReturnType<typeof hydrateRecoverableSessionWithReport>>;
  try {
    // A storage made of the copy's events only; no tail probe, no metadata.
    hydrated = await hydrateRecoverableSessionWithReport(matchId, {
      getEventsForMatch: async () =>
        JSON.parse(JSON.stringify(events)) as IGameEvent[],
    });
  } catch (error) {
    throw new Refused('recovery-refused', message(error));
  }
  const { session, report } = hydrated;
  if (report.stateDigest !== stateDigest)
    throw new Refused(
      'recovery-refused',
      'cold recovery and the gated reader disagree on the state digest',
    );
  const assigned = await adaptAssigned(session, meta, campaign);

  let adapted: IAdaptedUnit[];
  try {
    const catalogUnits = await deriveServerAdaptedUnits(
      assigned.size === 0
        ? session
        : {
            ...session,
            units: session.units.filter((unit) => !assigned.has(unit.id)),
          },
      noLibraryRead,
    );
    const byId = new Map(catalogUnits.map((unit) => [unit.id, unit]));
    adapted = session.units.flatMap((unit) => {
      const found = assigned.get(unit.id) ?? byId.get(unit.id);
      return found ? [found] : [];
    });
  } catch (error) {
    throw new Refused('missing-units', message(error));
  }
  const recovered = new Set(adapted.map((unit) => unit.id));
  const missing = session.units.filter((unit) => !recovered.has(unit.id));
  if (missing.length > 0)
    throw new Refused(
      'missing-units',
      missing.map((unit) => `${unit.id} (${unit.unitRef})`).join(', '),
    );
  let resumed;
  try {
    parseBootstrapEnvironmentalConditions(
      session.config.environmentalConditions,
    );
    resumed = await InteractiveSession.fromLocalSessionWithUnits(
      session,
      adapted,
      {
        // An active local log has no terminal publication to deliver.
        getOutcomePublication: async () => undefined,
      },
    );
  } catch (error) {
    if (error instanceof LocalBattleRandomError)
      throw new Refused('unresolved-provenance', `dice: ${message(error)}`);
    throw new Refused('recovery-refused', message(error));
  }
  const tail = resumed.getSession().events;
  if (
    tail.length !== events.length ||
    tail.at(-1)?.sequence !== events.at(-1)?.sequence
  )
    throw new Refused(
      'recovery-refused',
      'recovered session does not end at the log head',
    );
  const recoveredUnits = [...recovered].sort(compareText);
  if (assigned.size === 0) return { recoveredUnits };
  return {
    recoveredUnits,
    assignedConstructions: Object.fromEntries(
      (meta.assignedCatalogUnits ?? []).map(
        ({ sessionUnitId, digest }) => [sessionUnitId, digest] as const,
      ),
    ),
  };
}

async function checkLog(
  snapshot: IBrowserStoreSnapshot,
  matchId: string,
  log: IBrowserMatchLog,
  campaign: Database.Database | undefined,
): Promise<IEvidence> {
  const meta = readMetadata(snapshot, log);
  const metadataStatus = typeof meta.status === 'string' ? meta.status : null;
  if (log.events.length + log.unreadable === 0)
    throw new Refused(
      'missing-events',
      `${metadataStatus} match with no events`,
    );
  const gated = analyzeBrowserMatchLog(matchId, log);
  if (!gated.admitted)
    throw new Refused('match-log-refused', gated.codes.join(', '));
  const { stream, outcome } = gated.analysis;
  const evidence: IEvidence = {
    ...EMPTY_EVIDENCE,
    metadataStatus,
    state: outcome.state,
    eventCount: stream.eventCount,
    producerVersion: stream.producerVersion,
    recordedSeed: stream.recordedSeed,
    stateDigest: stream.stateDigest,
    openingDigest: stream.openingDigest,
    eventsSha256: stream.eventsSha256,
  };
  if (metadataStatus === 'completed') {
    if (outcome.state !== 'finished')
      throw new Refused(
        'inconsistent-terminal-status',
        'completed metadata, suspended log',
      );
    return { ...evidence, proof: 'review-only' };
  }
  if (metadataStatus !== 'active')
    throw new Refused('unsupported-status', String(metadataStatus));
  if (outcome.state !== 'suspended')
    throw new Refused(
      'inconsistent-terminal-status',
      'active metadata, finished log',
    );
  if (meta.hostPeerId !== null || meta.guestPeerId !== null)
    throw new Refused(
      'unsupported-hosted-mirror',
      'peer-linked logs resume from their host, not the copy',
    );
  if (stream.recordedSeed === null)
    throw new Refused(
      'unresolved-provenance',
      `producer ${stream.producerVersion} lacks a verified rules and dice record`,
    );
  const continuation = await proveContinuation(
    matchId,
    gated.events,
    stream.stateDigest,
    meta,
    campaign,
  );
  return { ...evidence, proof: 'seeded-recovery', ...continuation };
}

/**
 * Verifies every browser match log in a trusted snapshot copy. A refused
 * snapshot yields no checks and is never clean. Pass the matching campaign
 * SQLite copy to resume assigned built-ins from their recorded copies.
 */
export async function verifyBrowserContinuations(
  snapshot: IBrowserStoreSnapshot,
  options: IVerifyBrowserContinuationsOptions = {},
): Promise<IBrowserContinuationVerification> {
  const refusals: IReconcileBlocker[] = [];
  const inventory = verifySnapshot({ blockers: refusals }, snapshot);
  if (!inventory) {
    return {
      clean: false,
      checks: [],
      proofHash: sha256Hex(
        canonicalJson({
          format: BROWSER_CONTINUATION_FORMAT,
          snapshotProof: null,
          refusals: refusals.map((refusal) => refusal.detail),
        }),
      ),
    };
  }
  const checks: IBrowserContinuationCheck[] = [];
  const evidence: (IBrowserContinuationCheck & IEvidence)[] = [];
  const logs = [...collectBrowserMatchLogs(snapshot, inventory)].sort(
    ([a], [b]) => compareText(a, b),
  );
  for (const [matchId, log] of logs) {
    try {
      const proven = await checkLog(snapshot, matchId, log, options.campaign);
      checks.push({ matchId, verified: true });
      evidence.push({ matchId, verified: true, ...proven });
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      const reason = `${error.code}: ${error.detail}`;
      checks.push({ matchId, verified: false, reason });
      evidence.push({ matchId, verified: false, reason, ...EMPTY_EVIDENCE });
    }
  }
  const clean = checks.every((check) => check.verified);
  return {
    clean,
    checks,
    proofHash: sha256Hex(
      canonicalJson({
        format: BROWSER_CONTINUATION_FORMAT,
        snapshotProof: inventory.snapshotProof,
        clean,
        checks: evidence,
      }),
    ),
  };
}
