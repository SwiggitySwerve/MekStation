/**
 * The desktop app copies a match database saved by an earlier version into the
 * user's data folder. A killed server leaves its last commits only in the -wal,
 * so the copy must carry them.
 *
 * @spec openspec/specs/multiplayer-server/spec.md
 */
import Database from 'better-sqlite3';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  MATCH_DB_FILE,
  prepareMatchStorage,
} from '../../../../../../../desktop/electron/main.matchStorage';
import { DurableMatchStore } from '../DurableMatchStore';

describe('desktop adoption of a match database', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'desktop-adoption-'));
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps a match whose commit was still only in the -wal', async () => {
    const live = path.join(root, 'live');
    const killed = path.join(root, 'killed');
    const userData = path.join(root, 'userData');
    mkdirSync(userData);

    const store = new DurableMatchStore({
      path: path.join(live, MATCH_DB_FILE),
    });
    const writer = new Database(path.join(live, MATCH_DB_FILE));
    writer.pragma('wal_checkpoint(TRUNCATE)');
    writer
      .prepare(
        `INSERT INTO mp_matches
           (match_id, status, room_code, created_at, updated_at, meta_json)
         VALUES ('match-1', 'active', NULL, '', '', '{"matchId":"match-1"}')`,
      )
      .run();
    // The files as a killed server leaves them: no closing checkpoint.
    cpSync(live, killed, { recursive: true });
    writer.close();
    store.close();
    expect(existsSync(path.join(killed, `${MATCH_DB_FILE}-wal`))).toBe(true);

    const { databasePath } = await prepareMatchStorage(userData, killed);
    expect(databasePath.startsWith(userData)).toBe(true);

    const adopted = new DurableMatchStore({ path: databasePath });
    try {
      await expect(adopted.getMatchMeta('match-1')).resolves.toMatchObject({
        matchId: 'match-1',
      });
    } finally {
      adopted.close();
    }
  });
});
