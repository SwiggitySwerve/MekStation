import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '../..');
// Git ignores this folder, and an install or a removed worktree clears it.
const fixtures = path.join(repoRoot, 'node_modules/.cache/build-reuse-test');

const write = (root: string, name: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  fs.writeFileSync(path.join(root, name), text);
};

const moveAway = (root: string, name: string) =>
  fs.renameSync(path.join(root, name), path.join(root, '.next/cache/moved'));

const git = (root: string, ...args: string[]) => {
  const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
  const result = spawnSync('git', [...identity, ...args], { cwd: root });
  expect(result.status).toBe(0);
};

/** A repository with the real build.mjs and small stand-ins for its steps. */
function repository(): string {
  fs.mkdirSync(fixtures, { recursive: true });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(fixtures, 'run-')));
  for (const name of [
    'scripts/next/build.mjs',
    'scripts/next/build-reuse.mjs',
    'scripts/jest/local-run.mjs',
  ])
    write(root, name, fs.readFileSync(path.join(repoRoot, name), 'utf8'));
  write(root, 'scripts/next/set-aside-previous-build.mjs', '');
  write(
    root,
    'scripts/next/run-next.mjs',
    `import fs from 'node:fs';
     fs.mkdirSync('.next/standalone', { recursive: true });
     fs.writeFileSync('.next/BUILD_ID', String(Date.now()));
     fs.writeFileSync('.next/env.json', JSON.stringify(process.env));
     if (process.env.STOP_BUILD) process.kill(process.pid, 'SIGKILL');
     if (process.env.EDIT_DURING_BUILD) fs.appendFileSync('src/app.ts', '//');`,
  );
  write(
    root,
    'scripts/next/hydrate-next-standalone-multiplayer-server.mjs',
    `import fs from 'node:fs';
     fs.writeFileSync('.next/standalone/server.js', 'server');`,
  );
  write(root, '.gitignore', 'node_modules/\n.next/\n.env.local\n*debug*\n');
  write(root, 'src/app.ts', 'app');
  write(root, 'public/data.json', '{}');
  write(root, 'config/a.json', '{}');
  write(root, 'package-lock.json', '{}');
  write(root, 'next.config.ts', 'config');
  write(root, 'e2e/a.spec.ts', 'spec');
  write(root, 'node_modules/next/index.js', 'next');
  git(root, 'init', '-q', '--template=');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'first');
  return root;
}

function build(root: string, env: Record<string, string> = {}, args = ['']) {
  const { CI: _ci, ...local } = process.env;
  const result = spawnSync(
    process.execPath,
    ['scripts/next/build.mjs', ...args.filter(Boolean)],
    { cwd: root, encoding: 'utf8', env: { ...local, ...env } as never },
  );
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    kept: result.stdout.includes('so it is kept'),
  };
}

/** A repository whose build is finished and would be kept. */
function builtRepository(): string {
  const root = repository();
  expect(build(root)).toMatchObject({ status: 0, kept: false });
  expect(build(root)).toMatchObject({ status: 0, kept: true });
  return root;
}

const rewrite = (name: string) => (root: string) =>
  write(root, name, 'changed');

describe('npm run build keeps a finished build', () => {
  it.each<[string, (root: string) => void]>([
    ['a source file', rewrite('src/app.ts')],
    ['a new source file', rewrite('src/new.ts')],
    ['a source file that git ignores', rewrite('src/debug.ts')],
    ['a source file that is gone', (root) => moveAway(root, 'src/app.ts')],
    ['a public file', rewrite('public/data.json')],
    ['a config file', rewrite('next.config.ts')],
    ['the lock file', rewrite('package-lock.json')],
    ['an installed package', rewrite('node_modules/next/index.js')],
    ['an .env file that git ignores', rewrite('.env.local')],
    ['the commit', (root) => git(root, 'commit', '--allow-empty', '-qm', 'b')],
  ])('but not after a change to %s', (_what, change) => {
    const root = builtRepository();
    change(root);
    expect(build(root)).toMatchObject({ status: 0, kept: false });
    expect(build(root)).toMatchObject({ status: 0, kept: true });
  });

  it.each([
    ['NEXT_PUBLIC_E2E_MODE', 'true'],
    ['NODE_ENV', 'development'],
    ['SOME_NEW_FLAG', '1'],
  ])('but not with another %s', (name, value) => {
    const root = builtRepository();
    expect(build(root, { [name]: value }).kept).toBe(false);
    expect(build(root, { [name]: value }).kept).toBe(true);
    expect(build(root).output).toContain(`$${name}`);
  });

  it('when only a browser test or a server setting changed, which the build never sees', () => {
    const root = builtRepository();
    write(root, 'e2e/a.spec.ts', 'changed');
    const server = { PORT: '4000', DATABASE_PATH: '/x', npm_command: 'exec' };
    expect(build(root, server).kept).toBe(true);
    build(root, server, ['--force']);
    const seen = JSON.parse(fs.readFileSync(`${root}/.next/env.json`, 'utf8'));
    for (const name of Object.keys(server))
      expect(seen).not.toHaveProperty(name);
  });

  it('never one that was interrupted, also after an earlier finished build', () => {
    const root = builtRepository();
    expect(build(root, { STOP_BUILD: '1' }).status).not.toBe(0);
    expect(build(root).output).toContain('there is no finished build');
  });

  it('not when a source changed while it was built', () => {
    const root = repository();
    const edited = build(root, { EDIT_DURING_BUILD: '1' });
    expect(edited.output).toContain('A file changed during this build');
    expect(build(root).output).toContain('there is no finished build');
  });

  it('not when a file of it is gone', () => {
    const root = builtRepository();
    moveAway(root, '.next/standalone/server.js');
    expect(build(root).kept).toBe(false);
    expect(fs.existsSync(`${root}/.next/standalone/server.js`)).toBe(true);
  });

  it('without the databases a server run left in it', () => {
    const root = builtRepository();
    write(root, '.next/standalone/data/mekstation.db', 'games');
    expect(build(root).kept).toBe(true);
    expect(fs.existsSync(`${root}/.next/standalone/data/mekstation.db`)).toBe(
      false,
    );
  });

  it('not with --force, on a hosted machine or outside git', () => {
    const root = builtRepository();
    expect(build(root, {}, ['--force']).kept).toBe(false);
    expect(build(root, { CI: 'true' }).kept).toBe(false);
    expect(build(root, {}, ['--fast']).status).toBe(2);
    moveAway(root, '.git');
    const outside = { GIT_CEILING_DIRECTORIES: path.dirname(root) };
    expect(build(root, outside).kept).toBe(false);
    expect(build(root, outside).kept).toBe(false);
  });
});

it('Tailwind does not read the folders the build check leaves out', () => {
  const css = fs.readFileSync(`${repoRoot}/src/styles/globals.css`, 'utf8');
  expect(css).toContain("@source not '../../e2e';");
  expect(css).toContain("@source not '../../docs';");
});
