/**
 * The scenario catalog writes its commands with the Windows shim names
 * (`npm.cmd`, `npx.cmd`). The runner has to execute them on Linux too.
 * Runs a copy of the real runner against a one-check catalog.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const runner = path.resolve(
  __dirname,
  '../qc/run-major-capability-scenarios.mjs',
);

/** Lay out a temp repo holding the runner, one scenario and its registry. */
function fixture(command: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-scenarios-'));
  const write = (file: string, value: unknown): void => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(value));
  };
  fs.mkdirSync(path.join(root, 'scripts/qc'), { recursive: true });
  fs.copyFileSync(
    runner,
    path.join(root, 'scripts/qc/run-major-capability-scenarios.mjs'),
  );
  write('docs/qc/mekstation-qc-registry.json', {
    surfaces: [{ surfaceId: 'surface', level: 'top', commands: [command] }],
  });
  write('docs/qc/mekstation-major-capability-scenarios.json', {
    version: 1,
    evaluationMethod: {
      result: 'fixture',
      passCriteria: ['fixture'],
      sameConditions: ['fixture'],
    },
    scenarioCount: 1,
    scenarios: [
      {
        id: 'scenario',
        surfaceId: 'surface',
        title: 'Scenario',
        realisticFlow: 'run the command',
        successCriteria: ['the command exits 0'],
        lenses: ['fixture'],
        checks: [{ id: 'check', tier: 'core', command, evidence: ['docs'] }],
      },
    ],
  });
  return root;
}

describe('qc:scenarios runner', () => {
  it.each(['npm.cmd --version', 'npx.cmd --version && npm.cmd --version'])(
    'runs "%s" on this platform',
    (command) => {
      const root = fixture(command);
      try {
        const result = spawnSync(
          process.execPath,
          [
            path.join(root, 'scripts/qc/run-major-capability-scenarios.mjs'),
            '--no-evidence',
          ],
          { encoding: 'utf8' },
        );
        expect(result.stdout).toContain('1 check(s), 0 required failure(s)');
        expect(result.status).toBe(0);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    },
  );
});
