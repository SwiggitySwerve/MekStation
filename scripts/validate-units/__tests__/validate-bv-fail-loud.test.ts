import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

import { makeTempFolder } from '../../../packages/engine/src/test-utils/tempFolders';

const SCRIPT_PATH = path.resolve(
  process.cwd(),
  'scripts/validate-units/validate-bv.ts',
);
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function runValidateBv(args: string[]) {
  return spawnSync(NPX, ['tsx', SCRIPT_PATH, ...args], {
    cwd: process.cwd(),
    encoding: 'utf-8',
    shell: process.platform === 'win32',
  });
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
  });

  it('rejects invalid minimum coverage before loading validation data', () => {
    const result = runValidateBv(['--min-coverage', 'invalid']);

    expect(result.status).toBe(3);
    expect(result.stderr).toContain('Invalid BV minimum coverage floor: NaN');
    expect(result.stdout).not.toContain('Processing:');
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

  it('counts the MUL ids that the MegaMek reference does not cover', () => {
    const referenceDir = makeTempFolder('validate-bv-mul-ref-');
    const outputDir = makeTempFolder('validate-bv-mul-out-');
    writeReferenceCache(referenceDir, FIVE_WRONG_ATLAS_REFERENCES);
    fs.writeFileSync(
      path.join(referenceDir, 'mul-bv-cache.json'),
      JSON.stringify({
        entries: { 'atlas-as7-k': { mulBV: 1, matchType: 'exact' } },
      }),
    );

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

    expect(result.stdout).toContain(
      'MUL BV fallback available for: 1 units (1 additional)',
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
  });
});
