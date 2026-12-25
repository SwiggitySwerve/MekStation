#!/usr/bin/env npx tsx
/**
 * Flag-free campaign journal-authority CLI (R2.authority-cutover CO3).
 *
 * WHY THIS IS A SCRIPT AND NOT INLINE IN THE SPEC. Playwright transpiles
 * e2e files with babel, and `JournalCampaignEventStore.ts` uses TypeScript
 * `declare` class fields, which that transform refuses ("'declare' fields
 * must first be transformed by @babel/plugin-transform-typescript").
 * Every module that reaches the campaign journal - the genesis append,
 * the migration state machine - imports it, so a spec cannot load them at
 * all. `npx tsx` compiles them without complaint, which is the runner
 * this repo already uses for TypeScript CLIs (`scripts/validate-units/validate-bv.ts`
 * and the rest of the `npx tsx` package scripts). The relative `../../src`
 * imports below follow that same precedent rather than the `@/` alias.
 *
 * `flags` reports the production flag and the resolver's answer as a
 * real Node process that loaded the modules sees them, so a caller can
 * assert them rather than trust a comment.
 *
 * The database path must name an EXISTING file. `SQLiteService` creates
 * and migrates whatever it is pointed at, so a typo would manufacture an
 * empty database and every later "no rows" claim would be evidence of
 * absence conjured from nothing - the failure `sqliteEvidenceReader`'s
 * `fileMustExist` exists to stop. The existence check below is that guard
 * for a writable handle.
 *
 * Output is ONE line of JSON on stdout so the caller parses a result
 * instead of scraping a log.
 *
 * Usage:
 *   npx tsx scripts/e2e/campaign-journal-authority.ts \
 *     --database <path> --campaign <id> --command marker|flags|stream
 */

import * as fs from 'fs';

import { isCampaignJournalAuthorityEnabled } from '../../packages/server/src/lib/campaign/sync/campaignJournalAuthorityEnabled';
import {
  CAMPAIGN_JOURNAL_AUTHORITY_ENABLED,
  JournalCampaignEventStore,
  type ICampaignJournalEnvelope,
} from '../../packages/server/src/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteEventJournal } from '../../packages/server/src/lib/events/journal/SQLiteEventJournal';
import { readCampaignMigrationMarker } from '../../packages/server/src/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '../../packages/server/src/services/persistence/SQLiteService';

type Command = 'marker' | 'flags' | 'stream';

function readArg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

/**
 * The production flag (`cutoverFlag`) and the resolver's answer
 * (`effective`), as a real Node process that loaded them sees them.
 */
function flags(): Record<string, unknown> {
  return {
    ok: true,
    cutoverFlag: CAMPAIGN_JOURNAL_AUTHORITY_ENABLED,
    effective: isCampaignJournalAuthorityEnabled(),
  };
}

/** Open the shared file, run the work, and always let the handle go. */
async function onDatabase<T>(
  databasePath: string,
  work: () => Promise<T>,
): Promise<T> {
  if (!fs.existsSync(databasePath)) {
    throw new Error(`database does not exist: ${databasePath}`);
  }
  resetSQLiteService();
  getSQLiteService({ path: databasePath }).initialize();
  try {
    return await work();
  } finally {
    resetSQLiteService();
  }
}

/**
 * The journal's own highest campaign sequence, read straight from the
 * shared file. Ground truth for "the history is still there" - `/head`
 * cannot answer it, because that route reads the event-history BRANCH
 * record and a plain journal append creates none.
 */
async function stream(
  databasePath: string,
  campaignId: string,
): Promise<Record<string, unknown>> {
  return onDatabase(databasePath, async () => {
    const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(
      getSQLiteService().getDatabase(),
      () => new Date().toISOString(),
    );
    const store = new JournalCampaignEventStore(journal);
    return {
      ok: true,
      highestSequence: await store.highestSequence(campaignId),
    };
  });
}

/** The durable marker, or null when the campaign has no row. */
async function marker(
  databasePath: string,
  campaignId: string,
): Promise<Record<string, unknown>> {
  return onDatabase(databasePath, async () => {
    const read = readCampaignMigrationMarker(campaignId);
    return {
      ok: true,
      read: read.kind,
      marker: read.kind === 'ok' ? read.marker : null,
    };
  });
}

async function main(): Promise<void> {
  const command = (readArg('command') ?? 'flags') as Command;
  if (command === 'flags') {
    process.stdout.write(`${JSON.stringify(flags())}\n`);
    return;
  }
  const databasePath = readArg('database');
  const campaignId = readArg('campaign');
  if (!databasePath || !campaignId) {
    throw new Error('--database and --campaign are required');
  }
  const result =
    command === 'stream'
      ? await stream(databasePath, campaignId)
      : await marker(databasePath, campaignId);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

main().catch((error: unknown) => {
  process.stdout.write(
    `${JSON.stringify({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })}\n`,
  );
  process.exitCode = 1;
});
