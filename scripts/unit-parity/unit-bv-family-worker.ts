/** One isolated family's conversion and calculation, inside the parent's queue ticket. */
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { writeFiles } from '../unit-conversion/convert';
import { FAMILIES } from '../unit-conversion/families';
import { exportStrict } from '../unit-conversion/strict-export';
import { encodeComputedRows } from './unit-bv-artifacts';
import { calculateSources, readJsonLines } from './vehicle-aero-bv-delta';

export function runCommand(
  executable: string,
  args: string[],
  timeoutMs = 600000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const processGroup =
      process.platform !== 'win32' && executable === process.execPath;
    const child = spawn(executable, args, {
      stdio: ['ignore', 'inherit', 'inherit'],
      windowsHide: true,
      detached: processGroup,
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      // Only this command's process tree belongs to us.
      if (process.platform === 'win32' && child.pid) {
        const killer = spawn(
          'taskkill',
          ['/pid', String(child.pid), '/t', '/f'],
          {
            windowsHide: true,
            stdio: 'ignore',
          },
        );
        killer.once('error', () => child.kill());
      } else if (processGroup && child.pid) {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          child.kill('SIGKILL');
        }
      } else child.kill('SIGTERM');
    }, timeoutMs);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      if (timedOut) reject(new Error(`Command timed out: ${executable}`));
      else if (code === 0) resolve();
      else
        reject(new Error(`Command failed (${code ?? signal}): ${executable}`));
    });
  });
}

export function familyWorker(
  family: string,
  mekfiles: string,
  out: string,
): void {
  const converter = FAMILIES.find((item) => item.strictName === family);
  if (!converter) throw new Error(`Unknown strict family ${family}`);
  writeFiles(
    out,
    exportStrict([converter], {
      mekfiles,
      root: path.resolve(__dirname, '../..'),
      objects: false,
      warn: (message) => process.stderr.write(`WARNING ${message}\n`),
    }),
  );
  const rows = calculateSources(
    readJsonLines(path.join(out, 'sources.ndjson')),
    mekfiles,
  );
  fs.writeFileSync(path.join(out, 'computed.bin'), encodeComputedRows(rows));
}

if (require.main === module) {
  const [family, mekfiles, out] = process.argv.slice(2);
  familyWorker(family, mekfiles, out);
}
