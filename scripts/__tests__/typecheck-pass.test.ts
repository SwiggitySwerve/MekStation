import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// Runs the real `npm run typecheck` script in throwaway repositories with a
// stand-in compiler. It fails when a file it reads says BROKEN, and logs runs.
const script = path.resolve(__dirname, '../qc/typecheck.mjs');
const COMPILER = `
const fs = require('node:fs');
const path = require('node:path');
fs.appendFileSync(process.env.RUN_LOG, 'x');
if (process.env.EDIT_DURING_RUN) fs.writeFileSync('src/a.ts', process.env.EDIT_DURING_RUN);
const files = ['tsconfig.json'];
for (const folder of ['src', '.next/types', 'node_modules/lib'])
  if (fs.existsSync(folder))
    for (const name of fs.readdirSync(folder)) files.push(folder + '/' + name);
if (process.env.ALSO_READ) files.push(process.env.ALSO_READ);
if (process.argv.includes('--listFiles'))
  for (const file of files) console.log(path.resolve(file).replaceAll('\\\\', '/'));
const broken = files.filter((file) => fs.readFileSync(file, 'utf8').includes('BROKEN'));
for (const file of broken) console.log(file + '(1,1): error TS1: broken');
process.exitCode = broken.length ? 2 : 0;
`;
const PROJECTS = 6;
const temporary: string[] = [];

afterAll(() => {
  for (const folder of temporary)
    fs.rmSync(folder, { recursive: true, force: true });
});

function repository() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'typecheck-pass-'));
  temporary.push(base);
  const root = path.join(base, 'repo');
  const log = path.join(base, 'runs');
  const write = (file: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  const git = (...args: string[]): void => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr);
  };
  write('.gitignore', 'node_modules/\n.next/\n*debug*\n');
  write('tsconfig.json', '{}');
  write('package.json', '{}');
  write('package-lock.json', '{}');
  write('src/a.ts', 'export const a = 1;\n');
  write('.next/types/routes.d.ts', 'export {};\n');
  write('node_modules/lib/index.d.ts', 'export {};\n');
  write('node_modules/tsrs/bin/tsrs', COMPILER);
  git('init', '--quiet');
  git('add', '.');
  /** One `npm run typecheck`: its exit code, output and number of checks. */
  const typecheck = (args: string[] = [], env: Record<string, string> = {}) => {
    fs.writeFileSync(log, '');
    const result = spawnSync(process.execPath, [script, ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, CI: '', RUN_LOG: log, ...env },
    });
    return {
      status: result.status,
      output: result.stdout + result.stderr,
      checks: fs.readFileSync(log, 'utf8').length / PROJECTS,
    };
  };
  const hook = (env?: Record<string, string>) =>
    typecheck(['--reuse-pass'], env);
  return { root, write, git, typecheck, hook };
}

describe('the commit hook reuses a passed typecheck', () => {
  it('skips the same tree, staged or not, and a plain run always checks', () => {
    const { write, git, typecheck, hook } = repository();
    write('src/a.ts', 'export const a = 2;\n');
    write('src/new.ts', 'export const b = 2;\n');
    expect(typecheck()).toEqual({ status: 0, output: '', checks: 1 });
    git('add', '.');
    const reused = hook();
    expect(reused).toMatchObject({ status: 0, checks: 0 });
    expect(reused.output).toContain('already passed');
    expect(typecheck().checks).toBe(1);
  });

  it.each([
    ['a changed file', 'src/a.ts'],
    ['a new untracked file', 'src/new.ts'],
    ['a new file git ignores', 'src/debug.ts'],
    ['a tsconfig', 'tsconfig.json'],
    ['a generated type file', '.next/types/routes.d.ts'],
    ['an installed type file', 'node_modules/lib/index.d.ts'],
  ])('still catches an error in %s', (_, file) => {
    const { write, typecheck, hook } = repository();
    expect(typecheck().status).toBe(0);
    write(file, 'BROKEN');
    const run = hook();
    expect(run).toMatchObject({ status: 1, checks: 1 });
    expect(run.output).toContain(`${file}(1,1): error TS1: broken\n`);
    expect(run.output).not.toContain('routes.d.ts\n');
  });

  it('never remembers a failure', () => {
    const { write, hook } = repository();
    write('src/a.ts', 'BROKEN');
    expect(hook().status).toBe(1);
    expect(hook()).toMatchObject({ status: 1, checks: 1 });
  });

  it.each([
    ['package.json', '{"type":"module"}'],
    ['package-lock.json', '{"lockfileVersion":3}'],
    ['node_modules/tsrs/bin/tsrs', `${COMPILER}// another version\n`],
    ['node_modules/added/index.js', ''],
  ])('checks again after a change to %s', (file, text) => {
    const { write, typecheck, hook } = repository();
    typecheck();
    write(file, text);
    expect(hook()).toMatchObject({ status: 0, checks: 1 });
  });

  it('checks again after a deletion and an edit git was told to overlook', () => {
    const { root, write, git, typecheck, hook } = repository();
    write('src/b.ts', 'export {};\n');
    typecheck();
    fs.rmSync(path.join(root, 'src/b.ts'));
    expect(hook().checks).toBe(1);
    git('update-index', '--assume-unchanged', 'src/a.ts');
    typecheck();
    write('src/a.ts', 'BROKEN');
    expect(hook()).toMatchObject({ status: 1, checks: 1 });
  });

  it('finds a new file in a folder whose listing was kept', async () => {
    const { root, write, typecheck, hook } = repository();
    // A listing is kept only once its folder has been still for a second.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    typecheck();
    const kept = JSON.parse(
      fs.readFileSync(
        path.join(
          root,
          'node_modules/.cache/mekstation/typecheck-folders.json',
        ),
        'utf8',
      ),
    );
    expect(kept.src.names).toEqual(['a.ts']);
    write('src/new.ts', 'BROKEN');
    expect(hook()).toMatchObject({ status: 1, checks: 1 });
  });

  it('remembers nothing when the key misses a file the checker read', () => {
    const { write, typecheck, hook } = repository();
    write('.hidden/extra.ts', 'export {};\n');
    const env = { ALSO_READ: '.hidden/extra.ts' };
    expect(typecheck([], env).status).toBe(0);
    expect(hook(env).checks).toBe(1);
  });

  it('remembers nothing when a file changes during the run', () => {
    const { typecheck, hook } = repository();
    const env = { EDIT_DURING_RUN: 'export const a = 3;\n' };
    expect(typecheck([], env).status).toBe(0);
    expect(hook().checks).toBe(1);
  });

  it('neither reads nor writes the record on CI', () => {
    const { typecheck, hook } = repository();
    typecheck([], { CI: 'true' });
    expect(hook().checks).toBe(1);
    expect(hook({ CI: 'true' }).checks).toBe(1);
  });
});
