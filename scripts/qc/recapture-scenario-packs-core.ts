#!/usr/bin/env npx tsx
import { execFileSync } from 'node:child_process';
/**
 * Scenario Pack Nightly Recapture — core logic (task 6.1, design D7 layer
 * 4 / R6 / R9).
 *
 * Typed sidecar `scripts/qc/recapture-scenario-packs.mjs` spawns via `tsx`
 * (as `run-flow-audit.mjs` does with `list-flow-audit.ts`) so this
 * file can import the pack library's real zod schemas, the manifest module,
 * and W3's `comparableRunState` invariant comparator directly — no
 * hand-duplicated field lists, no re-typed schema shapes.
 *
 * For every registered pack, three things happen (design D7 layer 4 /
 * spec: "Version Pinning and CI Drift Recapture"):
 *
 *  (a) **Re-validate the committed payload** against the current pack
 *      schemas and all three pins (envelope `schemaVersion`, encounter
 *      `matchLogDbVersion`, registry `manifestVersion`) — catches schema/pin
 *      evolution that staled a committed pack.
 *  (b) **Re-mint from the recorded genesis source** — delegates to
 *      `scripts/qc/mint-scenario-pack.mjs <packId>` (task 3.2/4.2/5.1's
 *      minter, the ONLY way pack payloads are written) so this job never
 *      hand-rolls a second minting path — then validates the fresh mint
 *      identically.
 *  (c) **Compare fresh mint vs committed at the invariant level, per
 *      genesis class** (design D7 — never byte-structural, which the tree
 *      makes unachievable by construction):
 *        - `flow:` (flow-checkpoint) packs: the checkpoint's declared
 *          invariant predicate is asserted independently on BOTH payloads
 *          (run-generic predicates — a re-mint legitimately rolls a
 *          different contract/market, so amount-level equality would be
 *          dishonest).
 *          The co-op campaigns, captured on the co-op mission anchor, are
 *          compared the same way.
 *        - `anchor:` (anchor-captured / matchlog) packs: the anchor's
 *          seed-agnostic invariant set (mirrored canonical unitRef pair,
 *          distinct deployed ids, no manufactured terminal outcome) is
 *          asserted independently on BOTH payloads — the engine seed is
 *          wall-clock-fresh per capture, so roll-level equality is never
 *          asserted.
 *        - `fast-forward:` packs get TWO checks, since this is the one
 *          genesis class whose fixture is deterministic (design D7) and
 *          therefore the ONE class whose committed payload bytes can be
 *          reconciled directly, not just its sidecar: (1) the committed
 *          PAYLOAD's own `body.finances` (transactions + a ledger-sign-map
 *          implied starting balance, reusing `ledger.ts`'s audited
 *          per-`TransactionType` sign map) reconciles against the fresh
 *          re-mint's own `body.finances` — this is what catches a
 *          hand-edited committed payload (a tampered `balance` or a
 *          deleted/altered transaction), which nothing else in this job
 *          reads; (2) the fresh re-mint's recorded `invariantSummary` (W3's
 *          `ComparableRunState`, task 5.1/5.2) is compared FIELD-BY-FIELD
 *          against the committed provenance sidecar's `invariantSummary`
 *          via `assertRunStatesEqual` — the SAME comparator and SAME
 *          `SEAM_INVARIANT_FIELDS` W3's own determinism/live-parity suites
 *          use — covering the fields (1) cannot derive from a bare payload
 *          (battles, xpCounters, contractStatuses, repairTickets).
 *
 * The re-mint step OVERWRITES the committed payload (+ provenance sidecar,
 * where one exists) on disk — `captureCanonicalizeAndWrite` /
 * `dumpAndCanonicalizeFastForwardCampaign`'s write path has no "dry run"
 * mode, and duplicating it here would be exactly the second minting path
 * the spec forbids ("Packs Are Generator-Minted, Never Hand-Authored").
 * Every pack's original file bytes are read into memory BEFORE re-minting
 * and restored in a `finally` block AFTER comparison — a local recapture
 * run must never leave the working tree dirty (task 6.1 acceptance: "run
 * locally against the committed packs" is meant to be re-runnable).
 *
 * Payload sizes are reported for every pack (design R6 — "the recapture job
 * reports payload sizes so growth is visible").
 *
 * No structural-diff normalization list exists anywhere in this file
 * (design D7: "the script contains no structural-diff normalization list
 * at all — there is nothing to widen") — every comparison is either a zod
 * schema/pin check or one of the small number of named, per-genesis-class
 * invariant predicates above.
 *
 * Usage:
 *   npx tsx scripts/qc/recapture-scenario-packs-core.ts [--pack <id>[,<id>...]] [--json]
 *   (normally invoked via `node scripts/qc/recapture-scenario-packs.mjs`)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { TransactionType } from '../../packages/engine/src/types/campaign/enums/TransactionType';

import {
  manifestVersion,
  SCENARIO_PACK_MANIFEST,
} from '../../e2e/scenario-packs/manifest';
import { type ComparableTransaction } from '../../packages/play/src/lib/campaign/fastForward/invariants/comparableRunState';
import { signFor } from '../../packages/play/src/lib/campaign/fastForward/invariants/ledger';
import { CURRENT_CAMPAIGN_SCHEMA_VERSION } from '../../packages/play/src/lib/campaign/persistence/campaignMigration';
import { MATCH_LOG_DB_VERSION } from '../../packages/play/src/lib/p2p/matchLogStorageSchema';
import {
  campaignPackSchema,
  encounterPackSchema,
  MANIFEST_VERSION,
  type ManifestEntry,
} from '../../packages/play/src/lib/scenarioPacks/packSchemas';
import {
  type PackRecaptureResult,
  classifyGenesisSource,
  remintPack,
  summarizeRecaptureResults,
  validateAndCompareFreshStage,
  validateCommittedPayloadStage,
} from './recapture-scenario-pack-stages';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SCENARIO_PACKS_DIR = path.join(REPO_ROOT, 'e2e', 'scenario-packs');
const MINT_SCRIPT_PATH = path.join(
  REPO_ROOT,
  'scripts',
  'qc',
  'mint-scenario-pack.mjs',
);

// Referenced only for the doc comment above / readers cross-checking the
// production ceiling this file's schema re-validation rides on.
void CURRENT_CAMPAIGN_SCHEMA_VERSION;

// =============================================================================
// File backup/restore — a local recapture run must not dirty the tree
// =============================================================================

interface FileBackup {
  readonly absolutePath: string;
  readonly existed: boolean;
  readonly content: string | null;
}

function backupFile(absolutePath: string): FileBackup {
  if (!fs.existsSync(absolutePath)) {
    return { absolutePath, existed: false, content: null };
  }
  return {
    absolutePath,
    existed: true,
    content: fs.readFileSync(absolutePath, 'utf8'),
  };
}

/** Restores the exact pre-remint state: rewrite original bytes, or delete a file the remint newly created. */
function restoreFile(backup: FileBackup): void {
  if (backup.existed) {
    fs.writeFileSync(backup.absolutePath, backup.content!, 'utf8');
  } else if (fs.existsSync(backup.absolutePath)) {
    fs.unlinkSync(backup.absolutePath);
  }
}

/** `campaign/<id>.campaign.json` -> `campaign/<id>.provenance.json` (mirrors every minter's own sidecar-naming convention). */
function provenancePathFor(payloadAbsolutePath: string): string {
  return payloadAbsolutePath.replace(
    /\.(campaign|matchlog)\.json$/,
    '.provenance.json',
  );
}

// =============================================================================
// Genesis-class dispatch (design D9's parityAnchorJourney prefixes == D7's
// three genesis classes, 1:1)
// =============================================================================

// =============================================================================
// (a)/(b) Schema + pin re-validation (design D7 layer 3, spec: "Version
// Pinning and CI Drift Recapture")
// =============================================================================

interface ValidationIssue {
  readonly path: string;
  readonly message: string;
}

interface ValidationResult {
  readonly ok: boolean;
  readonly issues: readonly ValidationIssue[];
}

function validatePayloadAgainstSchemaAndPins(
  entry: ManifestEntry,
  raw: unknown,
): ValidationResult {
  if (entry.kind === 'campaign') {
    const parsed = campaignPackSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.') || '(root)',
          message: issue.message,
        })),
      };
    }
    const issues: ValidationIssue[] = [];
    // The zod schema itself already rejects schemaVersion > CURRENT (design
    // D3's "future version fails loud"); the pin CONSULTATION SITE this job
    // exists to prove is the manifest's OWN declared pin staying equal to
    // what the committed/fresh payload actually carries.
    if (parsed.data.schemaVersion !== entry.pins.schemaVersion) {
      issues.push({
        path: 'schemaVersion',
        message: `payload schemaVersion ${parsed.data.schemaVersion} does not equal the manifest's pinned schemaVersion ${entry.pins.schemaVersion}`,
      });
    }
    return { ok: issues.length === 0, issues };
  }

  const parsed = encounterPackSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    };
  }
  const issues: ValidationIssue[] = [];
  // Strict equality in EITHER direction (design D3: "no ladder exists for
  // the match-log store") — never a <=/>= tolerance like the campaign pin.
  if (entry.pins.matchLogDbVersion !== MATCH_LOG_DB_VERSION) {
    issues.push({
      path: 'pins.matchLogDbVersion',
      message: `manifest pin ${entry.pins.matchLogDbVersion} does not strictly equal the live MATCH_LOG_DB_VERSION (${MATCH_LOG_DB_VERSION})`,
    });
  }
  return { ok: issues.length === 0, issues };
}

// =============================================================================
// (c) Flow-checkpoint invariant predicates — one per registered flow pack,
// asserted independently on both the committed and the fresh payload
// (design D7: "run-generic predicates... asserted on both payloads").
// Deliberately per-pack (not generic): each checkpoint's invariant is its
// OWN declared fact, not a shared shape — see the flow-checkpoint packs'
// own parity specs for the same assertion expressed against the live DOM.
// =============================================================================

type FlowCheckpointPredicate = (raw: unknown, label: string) => void;

/** The shared campaign as one of its two players has it. */
function assertCoopSession(mode: 'host' | 'guest'): FlowCheckpointPredicate {
  return (raw, label) => {
    const session = (
      raw as {
        body?: {
          coopSession?: {
            mode?: string;
            roomCode?: string;
            matchId?: string;
            hostMatchId?: string;
          };
        };
      }
    ).body?.coopSession;
    // The host's own match; the guest names the host's.
    const matchId = mode === 'host' ? session?.matchId : session?.hostMatchId;
    if (session?.mode !== mode || !session.roomCode || !matchId) {
      throw new Error(
        `${label}: expected body.coopSession of a ${mode} with a room code and a match, found ${JSON.stringify(session)}`,
      );
    }
  };
}

const FLOW_CHECKPOINT_INVARIANTS: Readonly<
  Record<string, FlowCheckpointPredicate>
> = {
  'navigation-briefing': (raw, label) => {
    const body = (raw as { body?: { missions?: readonly unknown[] } }).body;
    const missionCount = body?.missions?.length ?? 0;
    if (missionCount < 1) {
      throw new Error(
        `${label}: navigation-briefing invariant violated — expected >=1 mission on body.missions (a contract was accepted), found ${missionCount}`,
      );
    }
  },
  'personnel-roster': (raw, label) => {
    const body = (
      raw as {
        body?: { rosterProjection?: { pilots?: readonly unknown[] } };
      }
    ).body;
    const pilotCount = body?.rosterProjection?.pilots?.length ?? 0;
    if (pilotCount < 1) {
      throw new Error(
        `${label}: personnel-roster invariant violated — expected >=1 pilot on body.rosterProjection.pilots (the roster was updated), found ${pilotCount}`,
      );
    }
  },
  'experience-pilot': (raw, label) => {
    const name = (
      raw as {
        standalonePilot?: { createRequest?: { identity?: { name?: string } } };
      }
    ).standalonePilot?.createRequest?.identity?.name;
    if (!name) {
      throw new Error(
        `${label}: experience-pilot invariant violated — expected standalonePilot.createRequest.identity.name to be present on the payload`,
      );
    }
  },
  'coop-host-review': assertCoopSession('host'),
  'coop-guest-proposal': assertCoopSession('guest'),
};

function assertFlowCheckpointInvariant(
  packId: string,
  raw: unknown,
  label: string,
): void {
  const predicate = FLOW_CHECKPOINT_INVARIANTS[packId];
  if (!predicate) {
    // Fail loud rather than silently skipping comparison for a pack nobody
    // wired a predicate for (design's fail-loud posture, never soft-skip).
    throw new Error(
      `recapture-scenario-packs: no flow-checkpoint invariant predicate registered for pack "${packId}" — add one to FLOW_CHECKPOINT_INVARIANTS in recapture-scenario-packs-core.ts before this pack can be trusted by the nightly job`,
    );
  }
  predicate(raw, label);
}

// =============================================================================
// (c) Anchor-captured (matchlog) seed-agnostic invariant set — generic
// across every anchor-captured pack (unlike the flow-checkpoint predicates
// above, every matchlog pack's genesis is the SAME recovery-rehydration
// contract: mirrored canonical unitRef pair, distinct deployed ids, no
// manufactured terminal outcome — mirrors combat-midbattle.parity.spec.ts's
// own DOM-level assertions, expressed here at the payload level since the
// recapture job never launches a browser to read them).
// =============================================================================

interface CapturedGameUnit {
  readonly id: string;
  readonly side: string;
  readonly unitRef: string;
}
interface CapturedEvent {
  readonly type: string;
  readonly payload?: { readonly units?: readonly CapturedGameUnit[] };
}

function assertMatchlogSeedAgnosticInvariants(
  raw: unknown,
  label: string,
): void {
  const events = (raw as { events?: readonly CapturedEvent[] }).events ?? [];
  const created = events[0];
  if (!created || created.type !== 'game_created') {
    throw new Error(
      `${label}: matchlog invariant violated — sequence-0 event is not game_created`,
    );
  }
  const units = created.payload?.units ?? [];
  if (units.length === 0) {
    throw new Error(
      `${label}: matchlog invariant violated — the game_created payload carries no units`,
    );
  }
  const deployedIds = units.map((unit) => unit.id);
  if (new Set(deployedIds).size !== deployedIds.length) {
    throw new Error(
      `${label}: matchlog invariant violated — deployed unit ids are not distinct (id-collision signature)`,
    );
  }
  const playerRefCounts = new Map<string, number>();
  for (const unit of units) {
    if (unit.side !== 'player') continue;
    playerRefCounts.set(
      unit.unitRef,
      (playerRefCounts.get(unit.unitRef) ?? 0) + 1,
    );
  }
  const hasMirroredPair = Array.from(playerRefCounts.values()).some(
    (count) => count >= 2,
  );
  if (!hasMirroredPair) {
    throw new Error(
      `${label}: matchlog invariant violated — no mirrored canonical unitRef pair found on the player side`,
    );
  }
  if (events.some((event) => event.type === 'game_ended')) {
    throw new Error(
      `${label}: matchlog invariant violated — capture carries a manufactured terminal outcome (a game_ended event is present)`,
    );
  }
}

// =============================================================================
// (c, fast-forward committed-payload financial reconciliation) — the ONE
// gap flow/anchor packs don't have: their committed payloads get their
// invariant predicate asserted DIRECTLY (above), but fast-forward's own
// comparison (below, in `recapturePack`) was sidecar-to-sidecar only
// (fresh provenance.invariantSummary vs committed provenance.
// invariantSummary) — the committed PAYLOAD's actual `body.finances` was
// never an input, so a hand-edited `balance` or a deleted/altered
// transaction on the committed file passed undetected. Fast-forward is the
// one genesis class whose fixture is deterministic (design D7: "deterministic
// per fixture"), so its committed payload's finances CAN be reconciled
// against the fresh re-mint's payload directly — reusing `ledger.ts`'s
// audited per-`TransactionType` sign map rather than a second hand-rolled
// reconciliation rule, and never a byte-structural diff (there is no
// starting-balance ground truth recoverable from a single committed file,
// so the starting balance is backed out from each payload's OWN ending
// balance + transactions via the sign map, then the two payloads' implied
// starting balances are compared to each other — never against an
// unknowable absolute).
// =============================================================================

interface CampaignPackFinancesLike {
  readonly body?: {
    readonly finances?: {
      readonly balance?: number;
      readonly transactions?: readonly {
        readonly type?: string;
        readonly amount?: number;
      }[];
    };
  };
}

/** `{type, amount}[]` (raw C-bills) -> `ComparableTransaction[]` (cents), sorted identically to `buildComparableRunState`'s own `transactions` field (design D4/D7's shared enumeration) — so a divergence here is directly comparable to that module's output. */
function deriveComparableTransactions(raw: unknown): ComparableTransaction[] {
  const transactions =
    (raw as CampaignPackFinancesLike).body?.finances?.transactions ?? [];
  return transactions
    .map((tx) => ({
      type: String(tx.type),
      amountCents: Math.round((tx.amount ?? 0) * 100),
    }))
    .sort((a, b) =>
      a.type === b.type
        ? a.amountCents - b.amountCents
        : a.type.localeCompare(b.type),
    );
}

/**
 * Backs out the implied starting balance from a payload's own ending
 * balance and transactions via `ledger.ts`'s audited sign map — the ONE
 * balance-reconciliation value derivable purely from a single committed
 * file, with no external ground truth (no `startingBalanceCents` is
 * persisted anywhere on disk — it lives only transiently inside the
 * minting jest run). Throws (via `signFor`) on a transaction type absent
 * from the sign map, matching this file's fail-loud posture.
 */
function deriveImpliedStartingBalanceCents(raw: unknown): number {
  const finances = (raw as CampaignPackFinancesLike).body?.finances;
  const finalBalanceCents = Math.round((finances?.balance ?? 0) * 100);
  const transactions = finances?.transactions ?? [];
  const deltaCents = transactions.reduce(
    (cents, tx) =>
      cents +
      signFor(tx.type as TransactionType) * Math.round((tx.amount ?? 0) * 100),
    0,
  );
  return finalBalanceCents - deltaCents;
}

// =============================================================================
// Per-pack recapture (a -> b -> c, backup/restore around the re-mint)
// =============================================================================

function formatKB(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function buildRecaptureDeps() {
  return {
    validatePayloadAgainstSchemaAndPins,
    assertFlowCheckpointInvariant,
    assertMatchlogSeedAgnosticInvariants,
    deriveComparableTransactions,
    deriveImpliedStartingBalanceCents,
    mintScriptPath: MINT_SCRIPT_PATH,
    repoRoot: REPO_ROOT,
  };
}

async function recapturePack(
  entry: ManifestEntry,
  artifactRoot: string,
): Promise<PackRecaptureResult> {
  const artifactDirectory = path.join(artifactRoot, entry.id);
  fs.mkdirSync(artifactDirectory, { recursive: true });
  const payloadAbsolutePath = path.join(SCENARIO_PACKS_DIR, entry.payloadPath);
  const provenanceAbsolutePath = provenancePathFor(payloadAbsolutePath);

  if (!fs.existsSync(payloadAbsolutePath)) {
    return {
      packId: entry.id,
      status: 'FAIL',
      ok: false,
      issues: [
        `${entry.id}: committed payload file missing at ${payloadAbsolutePath}`,
      ],
      committedSizeBytes: 0,
      freshSizeBytes: null,
    };
  }

  const payloadBackup = backupFile(payloadAbsolutePath);
  const provenanceBackup = backupFile(provenanceAbsolutePath);
  const committedSizeBytes = Buffer.byteLength(payloadBackup.content!, 'utf8');
  const genesisClass = classifyGenesisSource(entry);
  const issues: string[] = [];
  const deps = buildRecaptureDeps();
  fs.writeFileSync(
    path.join(artifactDirectory, 'committed.payload.json'),
    payloadBackup.content!,
  );
  if (provenanceBackup.content)
    fs.writeFileSync(
      path.join(artifactDirectory, 'committed.provenance.json'),
      provenanceBackup.content,
    );
  let mintAttempted = false;
  let mintCompleted = false;

  try {
    const committedRaw: unknown = JSON.parse(payloadBackup.content!);
    const committedFailure = validateCommittedPayloadStage(
      entry,
      committedRaw,
      genesisClass,
      committedSizeBytes,
      issues,
      deps,
    );
    if (committedFailure) return committedFailure;

    mintAttempted = true;
    const remintFailure = remintPack(
      entry,
      payloadAbsolutePath,
      committedSizeBytes,
      issues,
      deps,
      artifactDirectory,
    );
    if (remintFailure) return remintFailure;
    mintCompleted = true;

    const freshContent = fs.readFileSync(payloadAbsolutePath, 'utf8');
    const freshSizeBytes = Buffer.byteLength(freshContent, 'utf8');
    const freshRaw: unknown = JSON.parse(freshContent);

    return validateAndCompareFreshStage({
      entry,
      genesisClass,
      committedRaw,
      freshRaw,
      freshSizeBytes,
      provenanceBackup,
      provenanceAbsolutePath,
      committedSizeBytes,
      issues,
      deps,
    });
  } catch (error) {
    return {
      packId: entry.id,
      status: 'FAIL',
      ok: false,
      issues: [...issues, `${entry.id}: ${(error as Error).message}`],
      committedSizeBytes,
      freshSizeBytes: null,
    };
  } finally {
    try {
      // Preserve even a partially written capture before restoring the originals.
      if (
        mintAttempted &&
        fs.existsSync(payloadAbsolutePath) &&
        (mintCompleted ||
          fs.readFileSync(payloadAbsolutePath, 'utf8') !==
            payloadBackup.content)
      )
        fs.copyFileSync(
          payloadAbsolutePath,
          path.join(artifactDirectory, 'fresh.payload.json'),
        );
      if (
        mintAttempted &&
        fs.existsSync(provenanceAbsolutePath) &&
        (mintCompleted ||
          fs.readFileSync(provenanceAbsolutePath, 'utf8') !==
            provenanceBackup.content)
      )
        fs.copyFileSync(
          provenanceAbsolutePath,
          path.join(artifactDirectory, 'fresh.provenance.json'),
        );
    } finally {
      // Always restore, including if preserving diagnostics fails — a local recapture run must be
      // re-runnable and must never leave a dirty working tree (task 6.1/6.3
      // acceptance).
      restoreFile(payloadBackup);
      restoreFile(provenanceBackup);
    }
  }
}

// =============================================================================
// Entry point
// =============================================================================

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const jsonMode = args.includes('--json');
  const packFlagIndex = args.indexOf('--pack');
  const packFilter =
    packFlagIndex >= 0 && args[packFlagIndex + 1]
      ? args[packFlagIndex + 1]
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean)
      : null;

  // Registry-level pin (design D7 layer 3's third named pin) — checked once,
  // before any per-pack work, since a mismatch here means nothing else in
  // the registry can be trusted.
  if (manifestVersion !== MANIFEST_VERSION) {
    console.error(
      `[recapture-scenario-packs] FATAL: registry manifestVersion (${manifestVersion}) does not equal the pack library's exported MANIFEST_VERSION (${MANIFEST_VERSION})`,
    );
    process.exitCode = 1;
    return;
  }

  if (packFilter) {
    const unknown = packFilter.filter(
      (id) => !SCENARIO_PACK_MANIFEST.some((entry) => entry.id === id),
    );
    if (unknown.length > 0) {
      console.error(
        `[recapture-scenario-packs] FATAL: unknown --pack id(s): ${unknown.join(', ')}`,
      );
      process.exitCode = 1;
      return;
    }
  }

  const entries = packFilter
    ? SCENARIO_PACK_MANIFEST.filter((entry) => packFilter.includes(entry.id))
    : SCENARIO_PACK_MANIFEST;

  console.log(
    `[recapture-scenario-packs] re-capturing ${entries.length} pack(s): ${entries.map((e) => e.id).join(', ')}`,
  );

  const results: PackRecaptureResult[] = [];
  const artifactRoot = path.join(
    REPO_ROOT,
    '.sisyphus',
    'scenario-pack-recapture',
    `${Date.now()}-${process.pid}`,
  );
  fs.mkdirSync(artifactRoot, { recursive: true });
  fs.writeFileSync(
    path.join(artifactRoot, 'run.json'),
    `${JSON.stringify(
      {
        head: execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: REPO_ROOT,
          encoding: 'utf8',
        }).trim(),
        node: process.version,
        argv: process.argv,
        packs: entries.map((entry) => entry.id),
        serverCommand:
          process.env.MEKSTATION_E2E_SERVER_COMMAND ?? 'npm run dev',
      },
      null,
      2,
    )}\n`,
  );
  console.log(`[recapture-scenario-packs] diagnostics: ${artifactRoot}`);
  for (const entry of entries) {
    console.log(
      `\n[recapture-scenario-packs] === ${entry.id} (${entry.kind}, genesis: ${entry.parityAnchorJourney}) ===`,
    );
    // eslint-disable-next-line no-await-in-loop -- packs re-mint sequentially by design (chromium-only, workers=1, design R9); parallel re-mints would contend the same shared dev server / SQLite file.
    const result = await recapturePack(entry, artifactRoot);
    results.push(result);
    fs.writeFileSync(
      path.join(artifactRoot, entry.id, 'result.json'),
      `${JSON.stringify(result, null, 2)}\n`,
    );
    const sizeReport =
      result.freshSizeBytes !== null
        ? `committed=${formatKB(result.committedSizeBytes)} fresh=${formatKB(result.freshSizeBytes)}`
        : `committed=${formatKB(result.committedSizeBytes)}`;
    console.log(
      `[recapture-scenario-packs] ${entry.id}: ${sizeReport} -> ${result.status}`,
    );
    if (result.status === 'FAIL') {
      for (const issue of result.issues) console.error(`  - ${issue}`);
    }
  }

  const failed = results.filter((result) => result.status === 'FAIL');
  const summary = summarizeRecaptureResults(results);
  fs.writeFileSync(
    path.join(artifactRoot, 'results.json'),
    `${JSON.stringify({ results, summary }, null, 2)}\n`,
  );
  console.log(
    `\n[recapture-scenario-packs] ${summary.passed} PASS, ${summary.failed} FAIL (${summary.total} registered).`,
  );
  if (jsonMode) {
    console.log(JSON.stringify({ results, summary }, null, 2));
  }
  if (failed.length > 0) {
    console.error(
      `[recapture-scenario-packs] FAILED pack(s): ${failed.map((r) => r.packId).join(', ')}`,
    );
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('[recapture-scenario-packs] fatal error:', error);
  process.exitCode = 1;
});
