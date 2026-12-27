// The browser reader of an assigned design must load without the server's database.

describe('browser safety', () => {
  it('loads with SQLite unavailable', () => {
    jest.isolateModules(() => {
      jest.doMock('better-sqlite3', () => {
        throw new Error('better-sqlite3 imported by a browser module');
      });
      expect(
        jest.requireActual('@/lib/campaign/fetchAssignedDesign'),
      ).toHaveProperty('fetchAssignedDesign', expect.any(Function));
    });
  });
});
