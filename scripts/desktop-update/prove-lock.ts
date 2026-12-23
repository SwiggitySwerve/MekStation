/** Throwaway: proves lockFile on a hosted Windows runner. */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { lockFile, log } from './machine.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-proof-'));
const source = path.join(root, 'source');
const target = path.join(root, 'target');
const wal = path.join(source, 'multiplayer-matches.db-wal');
fs.mkdirSync(source);
for (const suffix of ['', '-shm', '-wal']) {
  fs.writeFileSync(path.join(source, `multiplayer-matches.db${suffix}`), 'x');
}

/** The probe and the copy of installer/preserve-matches.nsh. */
fs.writeFileSync(
  path.join(root, 'copy.nsi'),
  `Unicode true
Name copy
OutFile copy.exe
SilentInstall silent
RequestExecutionLevel user
Section
  ClearErrors
  FileOpen $0 "$EXEDIR\\source\\multiplayer-matches.db" r
  IfErrors 0 +3
  SetErrorLevel 10
  Quit
  CreateDirectory "$EXEDIR\\target"
  CopyFiles /SILENT "$EXEDIR\\source\\multiplayer-matches.db*" "$EXEDIR\\target"
  IfErrors 0 +3
  SetErrorLevel 20
  Quit
SectionEnd
`,
);
const made = spawnSync(
  'C:\\Program Files (x86)\\NSIS\\makensis.exe',
  ['copy.nsi'],
  { cwd: root, encoding: 'utf8' },
);
assert.equal(made.status, 0, made.stdout);

const reading = (): string => {
  try {
    fs.readFileSync(wal);
    return 'works';
  } catch (error) {
    return String((error as NodeJS.ErrnoException).code);
  }
};
function nsisCopy(): { status: number | null; copied: string[] } {
  fs.rmSync(target, { recursive: true, force: true });
  const { status } = spawnSync(path.join(root, 'copy.exe'));
  return { status, copied: fs.readdirSync(target) };
}
const cmdCopy = () =>
  spawnSync('cmd', ['/c', 'copy', '/y', wal, path.join(root, 'cmd-copy')])
    .status;

// For comparison: the helper that failed, which waited on standard input.
const old = spawn(
  'powershell.exe',
  [
    '-NoProfile',
    '-Command',
    "$file = [IO.File]::Open($env:FILE_TO_LOCK, 'Open', 'Read', 'None'); [Console]::Out.WriteLine('locked'); [void][Console]::In.ReadLine(); $file.Close()",
  ],
  {
    env: { ...process.env, FILE_TO_LOCK: wal },
    stdio: ['pipe', 'pipe', 'inherit'],
  },
);
const oldExit = once(old, 'exit');
await once(old.stdout, 'data');
log(`old helper: reading right after "locked": ${reading()}`);
await sleep(3000);
log(`old helper after 3 s: reading ${reading()}, exit code ${old.exitCode}`);
old.stdin.end();
await oldExit;

log(`unlocked: reading ${reading()}, ${JSON.stringify(nsisCopy())}`);
assert.equal(nsisCopy().status, 0);
assert.equal(cmdCopy(), 0);

const unlock = await lockFile(wal);
assert.equal(reading(), 'EBUSY');
await sleep(20_000);
assert.equal(reading(), 'EBUSY', 'still locked after 20 s');
const locked = nsisCopy();
log(`locked for 20 s: reading ${reading()}, ${JSON.stringify(locked)}`);
assert.equal(locked.status, 20, 'CopyFiles fails, after the probe passed');
assert.ok(locked.copied.includes('multiplayer-matches.db'));
assert.ok(!locked.copied.includes('multiplayer-matches.db-wal'));
assert.notEqual(cmdCopy(), 0, 'cmd copy fails');
await unlock();

assert.equal(reading(), 'works');
assert.equal(nsisCopy().status, 0);

// A helper that dies early must not go unnoticed.
const dead = await lockFile(wal);
spawnSync('taskkill', ['/F', '/IM', 'powershell.exe']);
await sleep(1000);
await assert.rejects(dead(), /was locked until now/);
log('PASS lock proof');
