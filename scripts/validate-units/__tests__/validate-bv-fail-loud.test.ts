import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

import { makeTempFolder } from '../../../packages/engine/src/test-utils/tempFolders';

const SCRIPT_PATH = path.resolve(
  process.cwd(),
  'scripts/validate-units/validate-bv.ts',
);

// Preloaded into the validator: lists the modules it loaded when it exits.
const LIST_LOADED_MODULES = `
process.on('exit', () => {
  const { _cache } = require('node:module');
  require('node:fs').writeFileSync(
    __dirname + '/loaded.json',
    JSON.stringify(Object.keys(_cache)),
  );
});
`;

/** Runs the real command and tells whether it loaded the BV calculator. */
function runValidateBv(args: string[]) {
  const probeDir = makeTempFolder('validate-bv-loaded-');
  const probe = path.join(probeDir, 'list-loaded-modules.cjs');
  fs.writeFileSync(probe, LIST_LOADED_MODULES);
  const result = spawnSync(
    process.execPath,
    ['--require', probe, '--import', 'tsx', SCRIPT_PATH, ...args],
    { cwd: process.cwd(), encoding: 'utf-8' },
  );
  const loaded: string[] = JSON.parse(
    fs.readFileSync(path.join(probeDir, 'loaded.json'), 'utf-8'),
  );
  return {
    ...result,
    loadedCalculator: loaded.some((file) =>
      /mechBV[\\/]calculator\.ts/.test(file),
    ),
  };
}

function writeReferenceCache(referenceDir: string, entries: object): void {
  fs.mkdirSync(referenceDir, { recursive: true });
  fs.writeFileSync(
    path.join(referenceDir, 'megamek-bv-cache.json'),
    JSON.stringify({ entries }),
  );
}

// Five catalog Atlases with a Battle Value no calculation can match.
const FIVE_WRONG_ATLAS_REFERENCES = {
  'atlas-as7-d': 1,
  'atlas-as7-00-jurn': 1,
  'atlas-as7-s2': 1,
  'atlas-as7-s3-dc': 1,
  'atlas-c-3': 1,
};

describe('validate-bv fail-loud exits', () => {
  jest.setTimeout(60_000);

  it('exits with usage text for the short help alias', () => {
    const result = runValidateBv(['-h']);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      'Usage: npx tsx scripts/validate-units/validate-bv.ts',
    );
    expect(result.stdout).not.toContain('Processing:');
    expect(result.loadedCalculator).toBe(false);
  });

  it('rejects invalid minimum coverage before loading validation data', () => {
    const result = runValidateBv(['--min-coverage', 'invalid']);

    expect(result.status).toBe(3);
    expect(result.stderr).toContain('Invalid BV minimum coverage floor: NaN');
    expect(result.stdout).not.toContain('Processing:');
    expect(result.loadedCalculator).toBe(false);
  });

  it('exits distinctly when the committed reference dataset is missing', () => {
    const referenceDir = makeTempFolder('validate-bv-empty-ref-');
    const outputDir = makeTempFolder('validate-bv-empty-out-');

    const result = runValidateBv([
      '--reference-dir',
      referenceDir,
      '--output',
      outputDir,
    ]);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('BV reference dataset is missing or empty');
    expect(result.stdout).not.toContain('Processing:');
    expect(result.loadedCalculator).toBe(false);
  });

  it('exits distinctly when resolved coverage is below the committed floor', () => {
    const referenceDir = makeTempFolder('validate-bv-floor-ref-');
    const outputDir = makeTempFolder('validate-bv-floor-out-');
    writeReferenceCache(referenceDir, FIVE_WRONG_ATLAS_REFERENCES);

    const result = runValidateBv([
      '--reference-dir',
      referenceDir,
      '--output',
      outputDir,
      '--filter',
      'Atlas',
      '--min-coverage',
      '6',
    ]);

    expect(result.status).toBe(3);
    expect(result.stdout).toContain('Coverage floor: 5/6');
    expect(result.stderr).toContain(
      'BV validation coverage below minimum floor',
    );
  });

  it('exits distinctly when coverage passes but an accuracy gate fails', () => {
    const referenceDir = makeTempFolder('validate-bv-gate-ref-');
    const outputDir = makeTempFolder('validate-bv-gate-out-');
    writeReferenceCache(referenceDir, FIVE_WRONG_ATLAS_REFERENCES);

    const result = runValidateBv([
      '--reference-dir',
      referenceDir,
      '--output',
      outputDir,
      '--filter',
      'Atlas',
      '--min-coverage',
      '1',
    ]);

    expect(result.status).toBe(4);
    expect(result.stdout).toContain('Coverage floor: 5/1');
    expect(result.stderr).toContain('BV validation accuracy gate failed');
    expect(result.loadedCalculator).toBe(true);
  });
});
