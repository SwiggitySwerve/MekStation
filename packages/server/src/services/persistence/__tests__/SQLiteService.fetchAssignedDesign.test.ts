// The browser reader of an assigned design must load without the server's database.
import { fetchAssignedDesign } from '@/services/campaignPersistence/fetchAssignedDesign';

describe('browser safety', () => {
  it('loads with SQLite unavailable', () => {
    jest.isolateModules(() => {
      jest.doMock('better-sqlite3', () => {
        throw new Error('better-sqlite3 imported by a browser module');
      });
      jest.doMock('@/services/persistence/SQLiteService', () => {
        throw new Error('SQLiteService imported by a browser module');
      });
      expect(
        (
          jest.requireActual(
            '@/services/campaignPersistence/fetchAssignedDesign',
          ) as {
            fetchAssignedDesign: unknown;
          }
        ).fetchAssignedDesign,
      ).toEqual(expect.any(Function));
    });
  });
});
