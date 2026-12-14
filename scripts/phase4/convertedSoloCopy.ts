/**
 * TEST-ONLY Phase 4 fixture: a converted solo copy of an older campaign save.
 *
 * Reads a schema-1 save from an isolated temporary workspace, refuses
 * anything this path cannot convert safely, runs the public migration ladder,
 * then creates the solo campaign with `createSoloCampaign` and registers the
 * owner's workspace in one immediate transaction. Nothing here opens the
 * default database, adds a route, or reads player data. The caller supplies
 * the owner credential in memory or on stdin. It is never logged, returned,
 * written to a file or passed on a command line.
 *
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 */
import type Database from 'better-sqlite3';

import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';
import type {
  ISoloCampaignAccess,
  SoloHead,
} from '@/types/campaign/SoloCampaign';

import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { createSoloCampaign } from '@/lib/campaign/authority/soloCampaign';
import { registerSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import {
  CURRENT_CAMPAIGN_SCHEMA_VERSION,
  migrateSerializedCampaign,
  type MigratableCampaignSnapshot,
} from '@/lib/campaign/persistence/campaignMigration';
import { readCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import {
  hasSoloBinding,
  type SoloMode,
} from '@/services/campaignPersistence/SoloCampaignStore';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { soloRequestIdSchema } from '@/types/campaign/SoloCampaign';
import {
  houseRulesDraftSchema,
  type HouseRulesDraft,
} from '@/types/gameplay/HouseRules';
import { hashState } from '@/utils/events/hashUtils';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import {
  SCHEMA_1_BODY_KEYS,
  SCHEMA_1_ENVELOPE_KEYS,
  writeOlderCampaignInput,
} from './olderCampaignInput';
import { playwrightDatabase } from './playwrightDatabase';

/** The input cannot become a solo copy. Nothing was written. */
export class LegacyCopyRefusal extends Error {}

const refuse = (message: string): never => {
  throw new LegacyCopyRefusal(message);
};

// -----------------------------------------------------------------------------
// Isolated workspace
// -----------------------------------------------------------------------------

export interface IIsolatedWorkspace {
  readonly dir: string;
  readonly databasePath: string;
}

function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/**
 * Open this process's database at `<dir>/campaign.sqlite`. The directory must
 * be an existing folder under the OS temporary directory. Refuses when the
 * process database is already bound to any other file.
 */
export function openIsolatedWorkspace(dir: string): IIsolatedWorkspace {
  return openTestWorkspace(dir, false);
}

function openTestWorkspace(
  dir: string,
  playwright: boolean,
): IIsolatedWorkspace {
  if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')
    refuse('This isolated conversion fixture is for development and test only');
  const real = realpathSync(dir);
  if (!statSync(real).isDirectory() || !inside(realpathSync(tmpdir()), real))
    refuse('The fixture workspace must be a folder in the temporary directory');
  if (playwright && process.env.NODE_ENV !== 'test')
    refuse('Playwright conversion is test-only');
  const databasePath = playwright
    ? playwrightDatabase()
    : join(real, 'campaign.sqlite');
  const bound = (path: string) => resolve(path) === databasePath;
  const current = getSQLiteService();
  if (current.isInitialized()) {
    if (!bound(current.getConfig().path))
      refuse('This process is bound to another database');
    return { dir: real, databasePath };
  }
  // An unopened handle may carry another path. Replace it before opening.
  resetSQLiteService();
  const service = getSQLiteService({ path: databasePath });
  if (!bound(service.getConfig().path))
    refuse('This process is bound to another database');
  service.initialize();
  return { dir: real, databasePath };
}

function workspaceDatabase(workspace: IIsolatedWorkspace): Database.Database {
  const service = getSQLiteService();
  if (resolve(service.getConfig().path) !== workspace.databasePath)
    refuse('This process is bound to another database');
  const db = soloDatabase();
  if (db !== service.getDatabase()) refuse('Unexpected database handle');
  return db;
}

// -----------------------------------------------------------------------------
// Rule choice
// -----------------------------------------------------------------------------

/** The rules chosen for a save that recorded none, and the digest reviewed. */
export interface ILegacyRuleChoice {
  readonly selection: HouseRulesDraft;
  readonly reviewedDigest: string;
}

export interface ILegacyRuleReview extends ILegacyRuleChoice {
  readonly changes: ReturnType<typeof reviewHouseRules>['changes'];
}

/** Resolve a selection for review. The caller records the digest it accepts. */
export function reviewLegacyRuleChoice(selection: unknown): ILegacyRuleReview {
  const draft = houseRulesDraftSchema.parse(selection);
  // The new copy's first selection is revision 1. The digest ignores it.
  const review = reviewHouseRules({ ...draft, revision: 1 });
  return {
    selection: draft,
    reviewedDigest: review.digest,
    changes: review.changes,
  };
}

function acceptedRules(
  choice: ILegacyRuleChoice | undefined,
): ILegacyRuleReview {
  if (!choice)
    refuse(
      'This save predates battle rule selection. Choose the rules and review their digest.',
    );
  const review = reviewLegacyRuleChoice(choice!.selection);
  if (review.reviewedDigest !== choice!.reviewedDigest)
    refuse('The chosen rules do not match the reviewed digest');
  return review;
}

// -----------------------------------------------------------------------------
// Older input
// -----------------------------------------------------------------------------

type Schema1Envelope = Omit<SerializedCampaign, 'instanceId' | 'authority'>;

function distinct(ids: readonly string[], what: string) {
  if (new Set(ids).size !== ids.length) refuse(`${what} must be distinct`);
}

/** Parse and check a schema-1 save. Refuse rather than guess. */
export function inspectOlderInput(bytes: Buffer): Schema1Envelope {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    return refuse('The older save is not JSON');
  }
  const keys = Object.keys(parsed ?? {}).sort();
  if (
    !isDeepStrictEqual(keys, [...SCHEMA_1_ENVELOPE_KEYS].sort()) ||
    parsed.schemaVersion !== 1
  )
    refuse('Expected an older schema-1 envelope without D2 identity');
  const legacy = parsed as unknown as Schema1Envelope;
  const body = legacy.body as SerializedCampaignBody & Record<string, unknown>;
  const later = Object.keys(body ?? {}).filter(
    (key) => !SCHEMA_1_BODY_KEYS.has(key),
  );
  if (later.length) refuse(`Fields from a later schema: ${later.join(', ')}`);
  const id = legacy.campaignId;
  if (!soloRequestIdSchema.safeParse(id).success || body.id !== id)
    refuse('The save has no usable campaign id');
  if (legacy.version !== 0)
    refuse(
      'Only a browser save that was never stored on a server can be copied',
    );
  if (body.coopSession !== undefined)
    refuse('A shared campaign cannot become a solo copy');
  if (body.pendingBattleOutcomes?.length)
    refuse('The save has unsettled battle outcomes');

  const roster = body.rosterProjection;
  if (!roster || roster.campaignId !== id || !roster.units?.length)
    refuse('The save has no roster for this campaign');
  const units = roster!.units;
  const pilots = roster!.pilots ?? [];
  const unitIds = units.map((unit) => unit.unitId);
  const pilotIds = pilots.map((pilot) => pilot.pilotId);
  distinct(
    [
      id,
      ...unitIds,
      ...pilotIds,
      ...body.forces.map(([forceId]) => forceId),
      ...body.missions.map(([missionId]) => missionId),
    ],
    'Campaign, unit, pilot, force and mission ids',
  );
  for (const unit of units) {
    if ((unit.unitSource ?? 'canonical') !== 'canonical' || !unit.unitRef)
      refuse(`${unit.unitId} must name a canonical design`);
    const pilot = pilots.find((entry) => entry.pilotId === unit.pilotId);
    if (!pilot || pilot.assignedUnitId !== unit.unitId)
      refuse(`${unit.unitId} has no matching roster pilot`);
  }
  for (const pilotId of pilotIds)
    if (!getPilotRepository().exists(pilotId))
      refuse(`Pilot ${pilotId} is not in this workspace's vault`);
  for (const [key, state] of Object.entries(body.unitCombatStates ?? {}))
    if (!unitIds.includes(key) || state?.unitId !== key)
      refuse(
        `Combat state ${key} names no roster unit and is not attributed (PARITY-PLAN §186.4)`,
      );
  return legacy;
}

// -----------------------------------------------------------------------------
// Conversion
// -----------------------------------------------------------------------------

export interface IConvertOlderCampaignOptions {
  readonly workspace: IIsolatedWorkspace;
  readonly inputPath: string;
  /** Chosen by the test driver. Held in memory only. */
  readonly access: ISoloCampaignAccess;
  readonly mode: SoloMode;
  readonly ruleChoice: ILegacyRuleChoice | undefined;
  /** Runs inside the creation transaction. Defaults to `registerSoloWorkspace`. */
  readonly register?: (
    access: ISoloCampaignAccess,
    enrollmentDigest: string,
  ) => void;
}

export interface IConvertedCopyReport {
  readonly campaignId: string;
  readonly mode: SoloMode;
  readonly repeated: boolean;
  readonly sourceSha256: string;
  readonly enrollmentDigest: string;
  readonly head: SoloHead;
  readonly storedVersion: number;
  readonly rules: {
    readonly digest: string;
    readonly changes: ReturnType<typeof reviewHouseRules>['changes'];
    readonly revision: number;
  };
  readonly conversion: {
    readonly fromSchemaVersion: 1;
    readonly toSchemaVersion: number;
    readonly authority: 'source';
    readonly bodyPreserved: true;
    readonly savedAt: string;
    readonly originDeviceId: string;
  };
  readonly counts: {
    readonly units: number;
    readonly pilots: number;
    readonly forces: number;
    readonly missions: number;
    readonly rosterMissionRecords: number;
    readonly transactions: number;
    readonly combatStates: number;
  };
  readonly roster: ReadonlyArray<{
    readonly unitId: string;
    readonly unitRef: string;
    readonly pilotId: string;
    readonly condition: 'saved' | 'unfought';
  }>;
}

const sha256 = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');

/** Check the committed copy against the original. Throws inside the transaction. */
function verifyCopy(
  db: Database.Database,
  access: ISoloCampaignAccess,
  legacy: Schema1Envelope,
  facts: {
    readonly mode: SoloMode;
    readonly repeated: boolean;
    readonly sourceSha256: string;
    readonly enrollmentDigest: string;
    readonly rules: ILegacyRuleReview;
  },
): IConvertedCopyReport {
  const source = readSoloSource(db, access);
  const workspace = findSoloWorkspace(db, legacy.campaignId);
  if (
    workspace?.ownerId !== source.ownerId ||
    workspace.digest !== facts.enrollmentDigest
  )
    refuse('This campaign id was already used by a different conversion');
  const { record } = source;
  const { houseRules: _rules, ...body } = record.body;
  const roster = legacy.body.rosterProjection!;
  const failed = (what: string) => {
    throw new Error(`Converted copy does not preserve ${what}`);
  };
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(body)), legacy.body))
    failed('the original body');
  if (
    record.campaignId !== legacy.campaignId ||
    record.originDeviceId !== legacy.originDeviceId ||
    record.savedAt !== legacy.savedAt ||
    record.schemaVersion !== CURRENT_CAMPAIGN_SCHEMA_VERSION ||
    record.authority.role !== 'source'
  )
    failed('the envelope identity');
  if (reviewHouseRules(source.selection).digest !== facts.rules.reviewedDigest)
    failed('the reviewed rules');
  for (const unit of roster.units) {
    const bound = readCampaignUnitConstruction(
      db,
      legacy.campaignId,
      unit.unitId,
    );
    if (!bound || bound.unitRef !== unit.unitRef)
      failed(`the assigned construction of ${unit.unitId}`);
  }
  return {
    campaignId: legacy.campaignId,
    mode: facts.mode,
    repeated: facts.repeated,
    sourceSha256: facts.sourceSha256,
    enrollmentDigest: facts.enrollmentDigest,
    head: source.head,
    storedVersion: record.version,
    rules: {
      digest: facts.rules.reviewedDigest,
      changes: facts.rules.changes,
      revision: source.selection.revision,
    },
    conversion: {
      fromSchemaVersion: 1,
      toSchemaVersion: record.schemaVersion,
      authority: 'source',
      bodyPreserved: true,
      savedAt: record.savedAt,
      originDeviceId: record.originDeviceId,
    },
    counts: {
      units: roster.units.length,
      pilots: roster.pilots.length,
      forces: legacy.body.forces.length,
      missions: legacy.body.missions.length,
      rosterMissionRecords: roster.missions.length,
      transactions: legacy.body.finances.transactions.length,
      combatStates: Object.keys(legacy.body.unitCombatStates).length,
    },
    roster: roster.units.map((unit) => ({
      unitId: unit.unitId,
      unitRef: unit.unitRef!,
      pilotId: unit.pilotId!,
      condition: legacy.body.unitCombatStates[unit.unitId]
        ? 'saved'
        : 'unfought',
    })),
  };
}

/**
 * Convert the older save at `inputPath` into a solo campaign owned by
 * `access`. A repeat with the same input, rules, mode and owner returns the
 * existing copy (`repeated: true`) and writes nothing.
 */
export function convertOlderCampaignCopy(
  options: IConvertOlderCampaignOptions,
): IConvertedCopyReport {
  const { workspace, access, mode } = options;
  const db = workspaceDatabase(workspace);
  const inputPath = realpathSync(options.inputPath);
  if (!inside(workspace.dir, inputPath))
    refuse('The older save must be inside the fixture workspace');
  const bytes = readFileSync(inputPath);
  const sourceSha256 = sha256(bytes);
  const rules = acceptedRules(options.ruleChoice);
  const legacy = inspectOlderInput(bytes);
  if (access.campaignId !== legacy.campaignId)
    refuse('The owner access names another campaign id');
  const enrollmentDigest = hashState({
    fixture: 'phase4-converted-solo-copy',
    sourceSha256,
    mode,
    rules: rules.reviewedDigest,
  });
  const facts = { mode, sourceSha256, enrollmentDigest, rules };
  const register = options.register ?? registerSoloWorkspace;

  return db
    .transaction((): IConvertedCopyReport => {
      if (hasSoloBinding(db, legacy.campaignId))
        return verifyCopy(db, access, legacy, { ...facts, repeated: true });
      if (
        db
          .prepare('SELECT 1 FROM campaigns WHERE id = ?')
          .get(legacy.campaignId)
      )
        refuse('A campaign with this id already exists in the workspace');
      const migrated = migrateSerializedCampaign(
        legacy as MigratableCampaignSnapshot,
        getOrCreateHostInstanceId(db),
      );
      if (
        migrated.schemaVersion !== CURRENT_CAMPAIGN_SCHEMA_VERSION ||
        migrated.authority?.role !== 'source' ||
        !isDeepStrictEqual(migrated.body, legacy.body)
      )
        throw new Error('The migration ladder changed more than identity');
      createSoloCampaign(migrated, mode, rules.selection, access.credential);
      register(access, enrollmentDigest);
      const report = verifyCopy(db, access, legacy, {
        ...facts,
        repeated: false,
      });
      if (sha256(readFileSync(inputPath)) !== sourceSha256)
        throw new Error('The older save changed during conversion');
      return report;
    })
    .immediate();
}

// -----------------------------------------------------------------------------
// Test-driver entry (stdin only)
// -----------------------------------------------------------------------------

async function readAll(input: NodeJS.ReadableStream): Promise<string> {
  let text = '';
  for await (const chunk of input) text += chunk.toString();
  return text;
}

/**
 * One JSON request on stdin, one JSON line on stdout. The credential arrives
 * only on stdin, and the output carries the report without it.
 *
 * `{ "op": "review", "selection": {...} }` prints the digest to review.
 * `{ "workspaceDir", "credential", "mode", "ruleChoice" }` writes the older
 * save (once) and converts it, binding the copy to `credential`.
 */
export async function runConvertedSoloCopyStdin(
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
): Promise<void> {
  const request = JSON.parse(await readAll(input)) as {
    readonly op?: 'review' | 'prepare' | 'prepare-playwright';
    readonly selection?: unknown;
    readonly workspaceDir?: string;
    readonly credential?: string;
    readonly mode?: SoloMode;
    readonly ruleChoice?: ILegacyRuleChoice;
  };
  if (request.op === 'review') {
    output.write(
      JSON.stringify(reviewLegacyRuleChoice(request.selection)) + '\n',
    );
    return;
  }
  if (
    typeof request.workspaceDir !== 'string' ||
    typeof request.credential !== 'string' ||
    (request.mode !== 'snapshot' && request.mode !== 'journal')
  )
    refuse('Expected workspaceDir, credential and mode');
  if (
    request.op !== undefined &&
    request.op !== 'prepare' &&
    request.op !== 'prepare-playwright'
  )
    refuse('Unknown conversion request');
  const workspace = openTestWorkspace(
    request.workspaceDir!,
    request.op === 'prepare-playwright',
  );
  const older = writeOlderCampaignInput(workspace);
  const report = convertOlderCampaignCopy({
    workspace,
    inputPath: older.path,
    access: { campaignId: older.campaignId, credential: request.credential! },
    mode: request.mode!,
    ruleChoice: request.ruleChoice,
  });
  output.write(JSON.stringify(report) + '\n');
}
