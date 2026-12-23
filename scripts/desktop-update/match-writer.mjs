// Runs inside an installed MekStation.exe (ELECTRON_RUN_AS_NODE=1), so the
// installer sees it as the running app and it uses the app's own SQLite.
//   seed <db> <id>    commit one match that stays only in the -wal, then die
//   loop <db> <log>   commit matches until killed, logging each committed id
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const [mode, dbPath, argument] = process.argv.slice(2);
const sqlite = path.join(
  path.dirname(process.execPath),
  'resources/next-standalone/node_modules/better-sqlite3',
);
const Database = createRequire(import.meta.url)(sqlite);
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('wal_autocheckpoint = 0');
const insert = db.prepare(
  `INSERT INTO mp_matches
     (match_id, status, room_code, created_at, updated_at, meta_json)
   VALUES (?, 'completed', NULL, ?, ?, ?)`,
);

function commit(id) {
  const now = new Date().toISOString();
  const meta = { matchId: id, status: 'completed', createdAt: now };
  insert.run(id, now, now, JSON.stringify({ ...meta, updatedAt: now }));
}

if (mode === 'seed') {
  commit(argument);
  // A normal exit would close the database and checkpoint the -wal.
  process.kill(process.pid, 'SIGKILL');
} else {
  let count = 0;
  setInterval(() => {
    const id = `live-${++count}`;
    commit(id);
    fs.appendFileSync(argument, `${id}\n`);
  }, 50);
}
