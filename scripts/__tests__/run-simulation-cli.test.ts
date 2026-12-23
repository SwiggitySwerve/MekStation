/**
 * The simulation runner rejects a flag it cannot honour, and command line
 * overrides for a swarm run obey the config file's validation.
 *
 * @spec openspec/specs/quick-session/spec.md
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
  loadSwarmConfig,
  parsePresetArgs,
  parseSwarmArgs,
} from '../run-simulation-cli';

const CONFIG = path.resolve(
  __dirname,
  '../swarm-configs/duel-3kbv-temperate.json',
);

/** Load the tracked duel config with the given command line flags applied. */
function load(...flags: string[]): ReturnType<typeof loadSwarmConfig> {
  return loadSwarmConfig(CONFIG, parseSwarmArgs(flags).overrides);
}

describe('swarm command line overrides', () => {
  it.each([
    ['--terrain-biome=lava', /temperate, desert, mountain, urban/],
    ['--tech-base=Martian', /IS, Clan, Mixed/],
    ['--ai-side-a=reckless', /default, aggressive, defensive, skirmisher/],
    ['--ai-side-b=reckless', /default, aggressive, defensive, skirmisher/],
    ['--pilots=clone', /must be template/],
    ['--pilots=vault', /must be template/],
    ['--pilot-skill-band=legendary', /green, regular, veteran, elite/],
    ['--era=abc', /4-digit year/],
    ['--era=', /4-digit year/],
    ['--era=30500', /4-digit year/],
    ['--runs=0', /whole number, 1 or more/],
    ['--map-radius=-3', /whole number, 1 or more/],
    ['--bv-budget=0', /whole number, 1 or more/],
    ['--runs=abc', /whole number, 1 or more/],
    ['--runs=3abc', /whole number, 1 or more/],
    ['--runs=2.9', /whole number, 1 or more/],
    ['--seed=', /whole number, 0 or more/],
    ['--bv-budget=lots', /whole number, 1 or more/],
    ['--map-radius=wide', /whole number, 1 or more/],
    ['--output=', /file path/],
  ])('rejects %s, naming the flag and what it takes', (flag, allowed) => {
    expect(() => load(flag)).toThrow(`${flag.split('=')[0]}: `);
    expect(() => load(flag)).toThrow(allowed);
  });

  it('applies valid overrides to both sides', () => {
    const config = load(
      '--terrain-biome=desert',
      '--tech-base=Clan',
      '--era=3050',
      '--ai-side-a=skirmisher',
      '--pilots=template',
      '--pilot-skill-band=elite',
      '--runs=3',
    );

    expect(config).toMatchObject({
      runs: 3,
      terrainBiome: 'desert',
      sideA: { techBase: 'Clan', era: '3050', aiVariant: 'skirmisher' },
      sideB: { techBase: 'Clan', era: '3050', aiVariant: 'default' },
    });
    expect(config.sideB).toMatchObject({
      pilotStrategy: 'template',
      pilotSkillBand: 'elite',
    });
  });

  it.each(['--run=5', '--runs', '--terrian-biome=lava', '--count=5', '5'])(
    'rejects the unknown option %s and lists the swarm options',
    (flag) => {
      const parse = (): unknown => parseSwarmArgs([`--config=${CONFIG}`, flag]);
      expect(parse).toThrow(`"${flag}"`);
      expect(parse).toThrow(/--runs, --seed/);
    },
  );
});

describe('preset command line', () => {
  it.each([
    ['--count=abc', /whole number, 1 or more/],
    ['--count=0', /whole number, 1 or more/],
    ['--seed=x', /whole number, 0 or more/],
    ['--preset=heavy', /standard, light, stress/],
    ['--output=', /directory/],
  ])('rejects %s, naming the flag and what it takes', (flag, allowed) => {
    expect(() => parsePresetArgs([flag])).toThrow(`${flag.split('=')[0]}: `);
    expect(() => parsePresetArgs([flag])).toThrow(allowed);
  });

  it.each(['--run=5', '--runs=5', '--count', '5'])(
    'rejects the unknown option %s and lists the preset options',
    (flag) => {
      expect(() => parsePresetArgs([flag])).toThrow(`"${flag}"`);
      expect(() => parsePresetArgs([flag])).toThrow(/--count, --seed/);
    },
  );

  it('reads the flags it takes', () => {
    expect(
      parsePresetArgs([
        '--count=3',
        '--seed=7',
        '--preset=light',
        '--output=out',
      ]),
    ).toEqual({ count: 3, seed: 7, preset: 'light', outputDir: 'out' });
  });
});

describe('the runner process', () => {
  it('exits non-zero instead of playing no games for --count=abc', () => {
    const result = spawnSync(
      'npx',
      ['tsx', path.resolve(__dirname, '../run-simulation.ts'), '--count=abc'],
      { encoding: 'utf-8', shell: process.platform === 'win32' },
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--count: must be a whole number');
  }, 60_000);
});

describe('smoke matrix driver', () => {
  it.each(['--run=5', '--runs=abc'])(
    'exits non-zero before running anything for %s',
    (flag) => {
      // A stand-in `npx` first on PATH keeps a regression from starting the
      // whole matrix.
      const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-matrix-'));
      fs.writeFileSync(path.join(bin, 'npx'), '#!/bin/sh\nexit 1\n', {
        mode: 0o755,
      });
      try {
        const result = spawnSync(
          process.execPath,
          [
            path.resolve(__dirname, '../swarm-configs/smoke/run-matrix.mjs'),
            flag,
          ],
          {
            encoding: 'utf-8',
            env: {
              ...process.env,
              PATH: `${bin}${path.delimiter}${process.env.PATH}`,
            },
          },
        );

        expect(result.status).toBe(1);
        expect(result.stderr).toContain(flag);
        expect(result.stderr).toContain('--runs=N, --seed=N');
      } finally {
        fs.rmSync(bin, { recursive: true, force: true });
      }
    },
    60_000,
  );
});
