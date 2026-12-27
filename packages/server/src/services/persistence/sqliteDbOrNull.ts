import type Database from 'better-sqlite3';

import { getSQLiteService } from '@/services/persistence/SQLiteService';

/** The database, or null when SQLite is not open or cannot hand it out. */
export function sqliteDbOrNull(): Database.Database | null {
  const service = getSQLiteService();
  if (!service.isInitialized()) return null;
  try {
    return service.getDatabase();
  } catch {
    return null;
  }
}
