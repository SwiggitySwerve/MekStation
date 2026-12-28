import Database from 'better-sqlite3';
import { copyFileSync } from 'node:fs';
import path from 'node:path';

/** SQL to run on a copy, or a function given the open copy. */
type Change = string | ((db: Database.Database) => void);

/** Copies the database at `from` to `to` and applies `change` to the copy. */
export function copyDatabase(from: string, to: string, change?: Change): void {
  copyFileSync(from, to);
  if (!change) return;
  const writable = new Database(to);
  try {
    if (typeof change === 'string') writable.exec(change);
    else change(writable);
  } finally {
    writable.close();
  }
}

/** Copies both stores into `dir`, changed by `mutate`, and opens them, read-only unless told otherwise. */
export function openStoreCopies(
  paths: { readonly campaignPath: string; readonly matchPath: string },
  dir: string,
  mutate: { campaign?: Change; matches?: Change } = {},
  readonly = true,
) {
  const files = {
    campaign: path.join(dir, 'campaign-copy.db'),
    matches: path.join(dir, 'matches-copy.db'),
  };
  copyDatabase(paths.campaignPath, files.campaign, mutate.campaign);
  copyDatabase(paths.matchPath, files.matches, mutate.matches);
  const options = { readonly, fileMustExist: true };
  const campaign = new Database(files.campaign, options);
  const matches = new Database(files.matches, options);
  return {
    campaign,
    matches,
    files,
    close: () => {
      campaign.close();
      matches.close();
    },
  };
}
