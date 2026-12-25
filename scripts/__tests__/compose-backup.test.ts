/**
 * @jest-environment node
 */
import Database from 'better-sqlite3';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(__dirname, '..', '..');

/** The backup service's copy command, run here on local folders. */
function runBackup(data: string, backups: string) {
  const compose = fs.readFileSync(
    path.join(root, 'docker-compose.yml'),
    'utf8',
  );
  const copy = /^\s*(\S.*\/backups\/backup_\$\$TIMESTAMP);$/m.exec(compose);
  if (!copy) throw new Error('backup command not found');
  const here: Record<string, string> = {
    '/data': data,
    '/backups': backups,
    '/backup-data.mjs': path.join(root, 'scripts', 'server', 'backup-data.mjs'),
  };
  const command = copy[1]
    .replace('$$TIMESTAMP', 'now')
    .replace(/\/backup-data\.mjs|\/data\b|\/backups\b/g, (name) => here[name]);
  return spawnSync('sh', ['-c', command], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${path.dirname(process.execPath)}:${process.env.PATH}`,
    },
  });
}

const count = (file: string) => {
  const db = new Database(file);
  try {
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    return db.prepare('SELECT count(*) FROM games').pluck().get();
  } finally {
    db.close();
  }
};

const posixIt = process.platform === 'win32' ? it.skip : it;

posixIt('backs up a database in use as one file with its newest writes', () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'compose-backup-'));
  const data = path.join(work, 'data');
  const backups = path.join(work, 'backups');
  fs.mkdirSync(path.join(data, 'files'), { recursive: true });
  fs.mkdirSync(backups);
  fs.writeFileSync(path.join(data, 'files', 'note.txt'), 'kept');
  const open = (name: string) => {
    const db = new Database(path.join(data, name));
    db.pragma('journal_mode = WAL');
    db.pragma('wal_autocheckpoint = 0');
    db.exec('CREATE TABLE games (id); INSERT INTO games VALUES (1), (2)');
    return db;
  };
  // One database a running server holds open, one it closed.
  open('closed.db').close();
  const live = open('mekstation.db');
  try {
    const run = runBackup(data, backups);

    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    const copy = path.join(backups, 'backup_now');
    expect(fs.readdirSync(copy).sort()).toEqual([
      'closed.db',
      'files',
      'mekstation.db',
    ]);
    expect(fs.readFileSync(path.join(copy, 'files', 'note.txt'), 'utf8')).toBe(
      'kept',
    );
    expect(count(path.join(copy, 'mekstation.db'))).toBe(2);
    expect(count(path.join(copy, 'closed.db'))).toBe(2);
  } finally {
    live.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
