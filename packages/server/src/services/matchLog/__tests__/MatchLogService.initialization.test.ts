import { listMatchLogs } from '@/services/matchLog/MatchLogService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

describe('MatchLogService database initialization', () => {
  beforeEach(() => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' });
  });

  afterEach(() => {
    resetSQLiteService();
  });

  it('initializes SQLite before listing match logs for server-rendered pages', () => {
    expect(getSQLiteService().isInitialized()).toBe(false);

    expect(listMatchLogs()).toEqual([]);

    expect(getSQLiteService().isInitialized()).toBe(true);
  });
});
