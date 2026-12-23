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
const compiler = 'node node_modules/tsrs/bin/tsrs';
const installedVersion = (name: string): string =>
  JSON.parse(read(`node_modules/${name}/package.json`)).version;

/** @spec openspec/specs/typescript-toolchain/spec.md */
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

  it('checks the root, scripts and script-test projects with the explicit compiler', () => {
    expect(manifest().scripts.typecheck).toBe(
      `${compiler} --noEmit --skipLibCheck && ${compiler} -p scripts/tsconfig.json --noEmit && ${compiler} -p scripts/tsconfig.test.json --noEmit`,
    );
    // `--fast` and TSRS_FAST do not promise the same errors for every program.
    expect(manifest().scripts.typecheck).not.toMatch(/fast/i);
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
    const workflow = read('.github/workflows/pr-checks.yml');
    const typeCheckJob = workflow.match(
      /\n  static-checks:\r?\n[\s\S]*?(?=\n  [\w-]+:)/,
    )?.[0];
    const typeCheck = typeCheckJob?.match(
      /- name: Type Check\r?\n(?:\s+if:[^\r\n]+\r?\n)?\s+run: ([^\r\n]+)/,
    );
    expect(typeCheck).toBeTruthy();
    expect(typeCheck?.[1]).toBe('npm run typecheck');
    // The pre-commit hook runs `npm run typecheck` once per commit itself; no
    // lint-staged task typechecks (it would run once per chunk).
    expect(read('.husky/pre-commit')).toMatch(
      /^\s*yes\) npm run typecheck \|\| exit \$\? ;;\r?$/m,
    );
    const roadmap = read('scripts/qc/roadmap-main-proof.mjs');
    expect(roadmap).toContain(
      "argv: ['node', 'node_modules/typescript7/bin/tsc', '--noEmit']",
    );
    const metrics = read('scripts/metrics/validate-refactoring-metrics.js');
    expect(metrics).toContain("execSync('npm run typecheck'");
    for (const gate of [
      pkg.scripts.typecheck,
      ...Object.values(pkg['lint-staged']).flat(),
      typeCheck?.[1] ?? '',
      ...Array.from(
        roadmap.matchAll(/argv:\s*(\[[^\]]+\])/g),
        (match) => match[1],
      ),
      metrics,
    ]) {
      expect(gate).not.toMatch(
        /(?:^|[\s;&'"`])(?:npx\s+)?tsc\b|node_modules[/\\]typescript[/\\]bin[/\\]tsc/,
      );
    }
  });

  it('keeps the desktop compiler unaliased on TypeScript 7', () => {
    const desktop = JSON.parse(read('desktop/package.json'));
    expect(desktop.devDependencies.typescript).toMatch(/^\^7\./);
    expect(desktop.devDependencies.typescript).not.toContain('npm:');
  });
});
