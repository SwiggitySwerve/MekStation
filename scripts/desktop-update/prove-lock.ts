/** Throwaway: proves lockFile on a hosted Windows runner. */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { log } from './machine.ts';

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

const wide = (command: string): string => {
  const { status, stdout, stderr } = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-Command', command],
    { encoding: 'utf8', env: { ...process.env, FILE_TO_LOCK: wal } },
  );
  return `${status} ${(stdout + stderr).trim().replace(/\s+/g, ' ').slice(0, 300)}`;
};
const nodeOpen = (flags: string): string => {
  try {
    fs.closeSync(fs.openSync(wal, flags));
    return 'works';
  } catch (error) {
    return String((error as NodeJS.ErrnoException).code);
  }
};
function look(name: string): void {
  log(
    JSON.stringify({
      name,
      nodeRead: reading(),
      nodeOpenR: nodeOpen('r'),
      nodeOpenRw: nodeOpen('r+'),
      cmdCopy: cmdCopy(),
      nsis: nsisCopy(),
      powershellRead: wide('[IO.File]::ReadAllBytes($env:FILE_TO_LOCK).Length'),
    }),
  );
}

log(`file ${wal}, real path ${fs.realpathSync.native(wal)}`);
log(wide('Get-Volume | Format-Table DriveLetter,FileSystem | Out-String'));
log(wide('whoami /priv | Out-String'));
log(wide('fltmc filters | Out-String'));
look('unlocked');

const OPEN = "$f = [IO.File]::Open($env:FILE_TO_LOCK, 'Open',";
const holders: Record<string, string> = {
  'share none, read': `${OPEN} 'Read', 'None')`,
  'share none, read-write': `${OPEN} 'ReadWrite', 'None')`,
  'byte range': `${OPEN} 'ReadWrite', 'ReadWrite'); $f.Lock(0, 1GB)`,
  'share none and byte range': `${OPEN} 'ReadWrite', 'None'); $f.Lock(0, 1GB)`,
};
for (const [name, command] of Object.entries(holders)) {
  const child = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `$ErrorActionPreference = 'Stop'; ${command}; ` +
        "[Console]::Out.WriteLine('locked ' + $PID + ' ' + $f.Name + ' closed=' + $f.SafeFileHandle.IsClosed); " +
        'while ($true) { Start-Sleep 1 }',
    ],
    {
      env: { ...process.env, FILE_TO_LOCK: wal },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  const [line] = await once(child.stdout, 'data');
  log(`${name}: ${String(line).trim()}`);
  look(name);
  log(`${name}: helper exit code ${child.exitCode}`);
  const exited = once(child, 'exit');
  child.kill();
  await exited;
}
look('unlocked again');
