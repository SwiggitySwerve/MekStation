import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const script = path.resolve(__dirname, '..', 'server', 'compare-servers.mjs');

it('keeps reports that were there before a refused comparison', () => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'compare-reports-'));
  try {
    const report = path.join(app, 'simulation-reports', 'replay.json');
    fs.mkdirSync(path.dirname(report));
    fs.writeFileSync(report, '{}');
    fs.writeFileSync(path.join(app, 'server.js'), '');

    const run = spawnSync(process.execPath, [script, `--app=${app}`], {
      encoding: 'utf8',
    });

    // Refused before any server starts: by the reports, or by a missing build.
    expect(run.status).not.toBe(0);
    expect(run.stderr).toMatch(/this check would mix with it|missing /);
    expect(fs.existsSync(report)).toBe(true);
  } finally {
    fs.rmSync(app, { recursive: true, force: true });
  }
});
