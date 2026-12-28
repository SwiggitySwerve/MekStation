import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetPilotRepository, resetPilotService } from '@/services/pilots';

/** Gives each case of the calling block its own in-memory pilot store. */
export function useMemoryPilotStore(): void {
  beforeEach(() => {
    resetSQLiteService();
    resetPilotRepository();
    resetPilotService();
    getSQLiteService({ path: ':memory:' }).initialize();
  });
  afterEach(() => resetSQLiteService());
}
