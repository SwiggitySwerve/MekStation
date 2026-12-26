/**
 * Backups of single campaigns, one file each, in `campaign-backups` beside the
 * database. A file is never written over; Export Data takes the folder along.
 */
import type Database from 'better-sqlite3';

import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import type { ICampaignBattleSave } from '@/services/campaignPersistence/CampaignBattleSaves';

import { BattleCorrectionError } from '@/lib/campaign/battle/battleCorrection';

/** What a save before a battle keeps, with the moment it was written. */
export interface ICampaignBackup extends ICampaignBattleSave {
  /** Wall clock, ISO 8601. */
  readonly madeAt: string;
}

const MOMENT = /^\d{4}-\d\d-\d\dT[\d-]+Z\.json\.gz$/;

/** The folder of `db`'s backups; null for a database without a file. */
function backupFolder(db: Database.Database): string | null {
  if (db.memory || !db.name) return null;
  return path.join(path.dirname(path.resolve(db.name)), 'campaign-backups');
}

/** The campaign's id as a file name takes it, before the moment. */
function namePrefix(campaignId: string): string {
  return `${campaignId.replace(/[^\w-]/g, '_').slice(0, 100)}--`;
}

/**
 * Writes `backup` to a new file, reads it back and compares. Returns the
 * file's path. Throws when any of that fails, after removing what it wrote.
 */
export function writeCampaignBackup(
  db: Database.Database,
  backup: ICampaignBackup,
): string {
  const folder = backupFolder(db);
  if (!folder) throw new Error('This database has no folder for a backup');
  fs.mkdirSync(folder, { recursive: true });
  const moment = backup.madeAt.replace(/[:.]/g, '-');
  const file = path.join(
    folder,
    `${namePrefix(backup.record.campaignId)}${moment}.json.gz`,
  );
  const text = JSON.stringify(backup);
  // `wx` fails on a file that is already there.
  const handle = fs.openSync(file, 'wx');
  try {
    try {
      fs.writeFileSync(handle, gzipSync(text));
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    if (gunzipSync(fs.readFileSync(file)).toString('utf8') !== text)
      throw new Error('The backup does not read back as it was written');
  } catch (error) {
    fs.rmSync(file, { force: true });
    throw error;
  }
  return file;
}

/**
 * The campaign's newest backup and its path, null without one. A damaged file
 * throws, unless `accepts` asks for the newest one that can be read.
 */
export function readNewestCampaignBackup(
  db: Database.Database,
  campaignId: string,
  accepts?: (backup: ICampaignBackup) => boolean,
): { readonly file: string; readonly backup: ICampaignBackup } | null {
  const folder = backupFolder(db);
  if (!folder || !fs.existsSync(folder)) return null;
  const prefix = namePrefix(campaignId);
  const names = fs
    .readdirSync(folder)
    .filter(
      (name) =>
        name.startsWith(prefix) && MOMENT.test(name.slice(prefix.length)),
    )
    .sort()
    .toReversed();
  for (const name of names) {
    // The build must not take the whole project along for a path it cannot know.
    const file = path.join(/* turbopackIgnore: true */ folder, name);
    let backup: ICampaignBackup;
    try {
      backup = JSON.parse(
        gunzipSync(fs.readFileSync(/* turbopackIgnore: true */ file)).toString(
          'utf8',
        ),
      ) as ICampaignBackup;
      // Two ids can share the shortened name.
      if (
        backup.record.campaignId === campaignId &&
        (!accepts || accepts(backup))
      )
        return { file, backup };
    } catch {
      if (accepts) continue;
      throw new BattleCorrectionError(`The backup in ${file} is damaged.`);
    }
  }
  return null;
}
