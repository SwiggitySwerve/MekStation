import { createMocks } from 'node-mocks-http';

import { MATCH_STORE_USER_VERSION } from '@/lib/multiplayer/server/DurableMatchStore.supersede';
import handler from '@/pages/api/database-version';
import { MIGRATIONS } from '@/services/persistence/SQLiteService.migrations';

function ask(query: Record<string, string>) {
  const { req, res } = createMocks({ method: 'GET', query });
  handler(req, res);
  return { status: res._getStatusCode(), body: res._getJSONData() };
}

const head = Math.max(...MIGRATIONS.map((migration) => migration.version));

describe('GET /api/database-version', () => {
  it('accepts the versions this build writes', () => {
    expect(
      ask({ main: String(head), matches: String(MATCH_STORE_USER_VERSION) })
        .body,
    ).toEqual({ refusal: null });
  });

  it.each([
    [{ main: String(head + 1), matches: '1' }],
    [{ main: '0', matches: String(MATCH_STORE_USER_VERSION + 1) }],
  ])('refuses newer versions %j with the database message', (query) => {
    expect(ask(query).body.refusal).toMatch(
      /saved by a newer version of MekStation.*Nothing was changed\./,
    );
  });

  it('rejects anything but whole numbers', () => {
    expect(ask({ main: '1; DROP', matches: '1' }).status).toBe(400);
  });
});
