import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const root = path.resolve(__dirname, '../..');
const read = (file: string): string =>
  fs.readFileSync(path.join(root, file), 'utf8');
const manifest = (): {
  scripts: Record<string, string>;
  devDependencies: Record<string, string>;
  'lint-staged': Record<string, string[]>;
} => JSON.parse(read('package.json'));
const projects = (): [string, string[]][] => {
  const listed = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import { PROJECTS } from './scripts/qc/typecheck.mjs'; console.log(JSON.stringify(PROJECTS));",
    ],
    { cwd: root, encoding: 'utf8' },
  );
  return JSON.parse(listed.stdout);
};
const installedVersion = (name: string): string =>
  JSON.parse(read(`node_modules/${name}/package.json`)).version;

describe('TypeScript compiler gates', () => {
  it('runs a TypeScript 7 compiler from the pinned tsrs package', () => {
    // An exact pin: a new checker release is a reviewed change, never a range.
    const pin = manifest().devDependencies.tsrs;
    expect(pin).toMatch(/^7\.\d+\.\d+$/);
    expect(installedVersion('tsrs')).toBe(pin);
    const result = spawnSync(
      process.execPath,
      ['node_modules/tsrs/bin/tsrs', '--version'],
      { cwd: root, encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^Version 7\./);
    // The side-check can only blame tsrs for a difference when Microsoft's
    // compiler is the same TypeScript version.
    expect(result.stdout).toContain(
      `Version ${installedVersion('typescript7')} `,
    );
  });

  it('checks the root, every package, scripts and script tests with the explicit compiler', () => {
    expect(manifest().scripts.typecheck).toBe('node scripts/qc/typecheck.mjs');
    expect(projects().map(([name]) => name)).toEqual([
      'root',
      'engine',
      'play',
      'server',
      'scripts',
      'script tests',
    ]);
    const runner = read('scripts/qc/typecheck.mjs');
    expect(runner).toContain("COMPILER = 'node_modules/tsrs/bin/tsrs'");
    // `--fast` and TSRS_FAST do not promise the same errors for every program.
    expect(runner).not.toMatch(/--fast|TSRS_FAST/);
  });

  it('refuses browser objects in the engine', () => {
    // Outside the source folders: other tests read every file there meanwhile.
    // Inside node_modules, so that the engine's type packages are still found.
    const dir = fs.mkdtempSync(path.join(root, 'node_modules/.engine-probe-'));
    const config = path.join(dir, 'tsconfig.json');
    fs.writeFileSync(
      path.join(dir, 'browserProbe.ts'),
      'export const width = window.innerWidth;\n',
    );
    fs.writeFileSync(
      config,
      JSON.stringify({
        extends: path.join(root, 'packages/engine/tsconfig.json'),
        include: ['./browserProbe.ts'],
      }),
    );
    try {
      const result = spawnSync(
        process.execPath,
        ['node_modules/tsrs/bin/tsrs', '-p', config, '--noEmit'],
        { cwd: root, encoding: 'utf8' },
      );
      expect(result.stdout).toContain("Cannot find name 'window'");
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  it('leaves no TypeScript file outside every project', () => {
    const run = (command: string, args: string[]): string[] => {
      const result = spawnSync(command, args, {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      });
      expect(result.status).toBe(0);
      return result.stdout.split(/\r?\n/).filter(Boolean);
    };
    const posix = (file: string): string =>
      path.relative(root, path.resolve(root, file)).split(path.sep).join('/');
    const checked = new Set(
      ['tsconfig.json', 'scripts/tsconfig.json', 'scripts/tsconfig.test.json']
        .flatMap((project) =>
          run(process.execPath, [
            'node_modules/tsrs/bin/tsrs',
            '-p',
            project,
            '--listFilesOnly',
          ]),
        )
        .map(posix),
    );
    const tracked = run('git', [
      'ls-files',
      '*.ts',
      '*.tsx',
      '*.mts',
      '*.cts',
    ]).filter(
      (file) =>
        // Desktop has its own compiler and projects. The miniature tests move
        // to their own repository.
        !file.startsWith('desktop/') &&
        !file.startsWith('scripts/miniatures/__tests__/'),
    );
    expect(tracked.length).toBeGreaterThan(1000);
    expect(tracked.filter((file) => !checked.has(file))).toEqual([]);
  });

  it('routes root gates without the ambiguous TypeScript 6 binary', () => {
    const pkg = manifest();
    const listed = spawnSync(
      process.execPath,
      ['scripts/ci/static-checks.mjs', '--list'],
      { cwd: root, encoding: 'utf8' },
    );
    const checks: { name: string; run: string[] }[] = JSON.parse(listed.stdout);
    const typeCheck =
      checks.find(({ name }) => name === 'Type Check')?.run ?? [];
    expect(typeCheck).toContain('npm run typecheck');
    // The pre-commit hook runs `npm run typecheck` once per commit itself; no
    // lint-staged task typechecks (it would run once per chunk).
    expect(read('.husky/pre-commit')).toMatch(
      /^\s*yes\) npm run typecheck -- --reuse-pass \|\| exit \$\? ;;\r?$/m,
    );
    for (const gate of [
      pkg.scripts.typecheck,
      ...Object.values(pkg['lint-staged']).flat(),
      ...typeCheck,
    ]) {
      expect(gate).not.toMatch(
        /(?:^|[\s;&'"`])(?:npx\s+)?tsc\b|node_modules[/\\]typescript[/\\]bin[/\\]tsc/,
      );
    }
  });

  it("compiles the desktop app with the root's TypeScript 7", () => {
    const desktop = JSON.parse(read('desktop/package.json'));
    expect(desktop.devDependencies).not.toHaveProperty('typescript');
    const tsc = 'node ../node_modules/typescript7/bin/tsc';
    expect(desktop.scripts.build).toBe(tsc);
    expect(desktop.scripts['type-check']).toBe(
      `${tsc} --noEmit && ${tsc} -p tsconfig.test.json --noEmit`,
    );
  });
});
