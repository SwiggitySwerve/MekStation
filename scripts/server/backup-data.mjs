// Copies the data folder for the backup service in docker-compose.yml:
//   node backup-data.mjs <data folder> <new backup folder>
// A database with a -wal file beside it may be in use, so SQLite's own backup
// writes it: one file holding everything committed. A database without one is
// whole by itself and is copied like any other file (SQLite cannot open it
// from a read-only mount).

import fs from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

const [source, target] = process.argv.slice(2);
const walDatabases = [];

fs.cpSync(source, target, {
  recursive: true,
  filter: (file) => {
    if (/\.db-(wal|shm)$/.test(file)) return false;
    if (!file.endsWith('.db') || !fs.existsSync(`${file}-wal`)) return true;
    walDatabases.push(file);
    return false;
  },
});

for (const file of walDatabases) {
  const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 });
  try {
    // All pages in one step: a write between steps would restart the copy.
    await backup(db, path.join(target, path.relative(source, file)), {
      rate: 0x7fffffff,
    });
  } finally {
    db.close();
  }
}
