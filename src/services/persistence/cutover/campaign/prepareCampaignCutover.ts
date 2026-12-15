/**
 * An offline process obtains a conversion handle only by verifying the backup
 * and creating a fresh staging directory. No in-place migration entry point.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { realpathSync } from 'node:fs';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import {
  createSqliteStagingCopy,
  inventorySqliteDatabase,
  type ISqliteVerificationScope,
} from '../sqlite';
import {
  checkStandaloneDatabase,
  finishStandaloneDatabase,
} from '../sqlite/sqliteCopyFiles';
import {
  convertCampaignRules,
  type ICampaignConversionOptions,
} from './convertCampaignRules';

interface IPreparedCampaignCutover extends Awaited<
  ReturnType<typeof createSqliteStagingCopy>
> {
  readonly convert: (
    options?: ICampaignConversionOptions,
  ) => ReturnType<typeof convertCampaignRules>;
}

export async function prepareCampaignCutover(input: {
  readonly runDir: string;
  readonly expectedRunHash: string;
  readonly stagingDir: string;
  readonly verificationScope?: ISqliteVerificationScope;
}): Promise<IPreparedCampaignCutover> {
  const { runDir, expectedRunHash, stagingDir, verificationScope } = input;
  if (!expectedRunHash) throw new Error('Missing external backup hash');
  const stage = await createSqliteStagingCopy({
    runDir,
    expectedRunHash,
    stagingDir,
    verificationScope,
  });
  const path = stage.databases.campaign;
  if (!path) throw new Error('A backup with a campaign database is required');
  const file = realpathSync.native(path);
  const original = checkStandaloneDatabase(path);
  let expected = stage.inventoryHashes.campaign;
  const convert = (options: ICampaignConversionOptions = {}) => {
    if (getSQLiteService().isInitialized())
      throw new Error('Use a separate process with no open campaign database');
    const current = checkStandaloneDatabase(path);
    if (
      realpathSync.native(path) !== file ||
      current.ino !== original.ino ||
      current.dev !== original.dev
    )
      throw new Error('Campaign staging database was replaced');
    resetSQLiteService();
    const service = getSQLiteService({ path });
    try {
      if (service.getConfig().path !== path)
        throw new Error('Wrong campaign staging database');
      service.initialize();
      const db = service.getDatabase();
      // Opening a path and checking its inode cannot detect an edit made
      // through another handle. Compare in the same transaction as the writes.
      const result = db
        .transaction(() => {
          if (inventorySqliteDatabase(db).inventory.contentHash !== expected)
            throw new Error(
              'Campaign staging contents changed. Prepare a fresh copy from the verified backup.',
            );
          const campaigns = convertCampaignRules(db, options);
          return {
            campaigns,
            hash: inventorySqliteDatabase(db).inventory.contentHash,
          };
        })
        .immediate();
      // The service opens in WAL mode. Leave a self-contained file so a
      // later read-only inspection cannot create unverified sidecars.
      finishStandaloneDatabase(db, 'campaign stage');
      expected = result.hash;
      return result.campaigns;
    } finally {
      resetSQLiteService();
    }
  };
  return Object.freeze({
    ...stage,
    databases: Object.freeze({ ...stage.databases }),
    convert,
  });
}
