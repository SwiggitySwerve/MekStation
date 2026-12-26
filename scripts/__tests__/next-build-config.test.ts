import { spawnSync } from 'child_process';
import path from 'path';

const repoRoot = path.resolve(__dirname, '../..');
// WSL config imports use tsx's nested esbuild, not hydration's root version.
const configTestEnv = {
  ...process.env,
  ESBUILD_BINARY_PATH:
    process.env.CONFIG_TEST_ESBUILD_BINARY_PATH ??
    process.env.ESBUILD_BINARY_PATH,
};

describe('production builder alias parity', () => {
  it.each([
    ['phase-development-server', 'false', false],
    ['phase-development-server', 'true', false],
    ['phase-production-build', 'false', true],
    ['phase-production-build', 'true', false],
    ['phase-analyze', 'false', true],
    ['phase-analyze', 'true', false],
  ])(
    'preserves harness opt-in for %s with E2E mode %s',
    (phase, e2e, excluded) => {
      const result = spawnSync(
        process.execPath,
        [
          '--import',
          'tsx',
          '--input-type=module',
          '--eval',
          `
          const loaded = (await import('./next.config.ts')).default;
          const configure = loaded.default ?? loaded;
          const phase = process.env.CONFIG_TEST_PHASE;
          const config = configure(phase);
          console.log(JSON.stringify({
            turbo: config.turbopack.resolveAlias,
            output: config.output,
            devIndicators: config.devIndicators,
            tracingRoot: config.outputFileTracingRoot,
            skipTypes: config.typescript.ignoreBuildErrors,
            preload: config.experimental.preloadEntriesOnStart,
          }));
        `,
        ],
        {
          cwd: repoRoot,
          encoding: 'utf8',
          env: {
            ...configTestEnv,
            CONFIG_TEST_PHASE: phase,
            NEXT_PUBLIC_E2E_MODE: e2e,
          },
        },
      );
      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      const config = JSON.parse(result.stdout) as {
        turbo: Record<string, string | { browser: string }>;
        output: string;
        devIndicators?: false;
        tracingRoot: string;
        skipTypes: boolean;
        preload: boolean;
      };
      const harness = '@/pages-modules/test-pages/TacticalMapE2EHarness';
      const target =
        './src/pages-modules/test-pages/emptyTacticalMapE2EHarness.tsx';
      expect(config.turbo[harness]).toBe(excluded ? target : undefined);
      const exposure = '@/lib/e2e/storeExposure';
      const exposureStub = './src/lib/e2e/emptyStoreExposure.ts';
      expect(config.turbo[exposure]).toBe(excluded ? exposureStub : undefined);
      for (const name of ['fs', 'path']) {
        expect(config.turbo[name]).toEqual({
          browser: './packages/engine/src/utils/construction/emptyModule.ts',
        });
      }
      expect(config.output).toBe('standalone');
      expect(config.tracingRoot).toBe(repoRoot);
      expect(config.skipTypes).toBe(true);
      // The first page would wait for all the others.
      expect(config.preload).toBe(false);
      expect(config.devIndicators).toBe(
        phase === 'phase-development-server' && e2e === 'true'
          ? false
          : undefined,
      );
    },
  );
});

describe('build identity', () => {
  it.each([
    ['phase-production-build', true],
    ['phase-development-server', true],
    ['phase-production-server', true],
    ['phase-test', false],
  ])('reads the sources and the catalog in %s: %s', (phase, named) => {
    // The process that runs Jest may have been given them.
    const env: NodeJS.ProcessEnv = { ...configTestEnv };
    delete env.NEXT_PUBLIC_RULES_FINGERPRINT;
    delete env.CATALOG_FINGERPRINT;
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '--input-type=module',
        '--eval',
        `
          const loaded = (await import('./next.config.ts')).default;
          const { env } = (loaded.default ?? loaded)('${phase}');
          console.log(JSON.stringify([
            env.NEXT_PUBLIC_RULES_FINGERPRINT,
            env.CATALOG_FINGERPRINT,
            process.env.NEXT_PUBLIC_RULES_FINGERPRINT,
            process.env.CATALOG_FINGERPRINT,
          ].map((value) => /^[0-9a-f]{64}$/.test(value ?? ''))));
        `,
      ],
      { cwd: repoRoot, encoding: 'utf8', env },
    );
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual(Array(4).fill(named));
  });
});
