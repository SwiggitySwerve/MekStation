/** Whether the database holds a table of this name. Imports nothing at run time. */
import type Database from 'better-sqlite3';

export function tableExists(db: Database.Database, name: string): boolean {
  return !!db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
    .get(name);
}
