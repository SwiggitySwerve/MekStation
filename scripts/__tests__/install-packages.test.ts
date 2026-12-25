import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '../..');
// Git ignores this folder, and an install or a removed worktree clears it.
const fixtures = path.join(repoRoot, 'node_modules/.cache/install-test');

const write = (file: string, text: string, mode = 0o644) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode });
};

/**
 * Two worktrees of one project and an empty store. `npm`, `btrfs` and `cp` are stand-ins
 * so that the test needs neither packages nor a file system that can take snapshots.
 */
function machine() {
  fs.mkdirSync(fixtures, { recursive: true });
  const base = fs.mkdtempSync(path.join(fixtures, 'run-'));
  write(
    `${base}/bin/npm`,
    `#!/bin/sh
     if [ "$1" = "--version" ]; then echo "\${NPM_VERSION:-11}"; exit; fi
     echo ci >> "${base}/installs"
     [ -z "$FAIL_INSTALL" ] || exit 9
     mkdir -p node_modules/a && echo fresh > node_modules/a/index.js`,
    0o755,
  );
  write(
    `${base}/bin/cp`,
    `#!/bin/sh
     [ "$1 $2" = "-a --reflink=always" ] || exit 64
     exec /bin/cp -a "$3" "$4"`,
    0o755,
  );
  write(
    `${base}/bin/btrfs`,
    `#!/bin/sh
     [ -z "$NO_BTRFS" ] || exit 1
     case "$1 $2" in
       "subvolume create") exec mkdir "$3" ;;
       "subvolume snapshot") exec /bin/cp -a "$3" "$4" ;;
     esac
     exit 64`,
    0o755,
  );
  const worktree = (name: string) => {
    const root = `${base}/${name}`;
    for (const file of [
      'scripts/maintenance/install-packages.mjs',
      'scripts/jest/local-run.mjs',
    ])
      write(`${root}/${file}`, fs.readFileSync(`${repoRoot}/${file}`, 'utf8'));
    write(`${root}/package-lock.json`, '{"lock":1}');
    write(
      `${root}/package.json`,
      JSON.stringify({
        dependencies: { a: '1' },
        scripts: {
          postinstall: 'echo post >> ran',
          prepare: 'echo prep >> ran',
        },
      }),
    );
    return root;
  };
  const setup = (
    root: string,
    env: Record<string, string> = {},
    args: string[] = [],
  ) => {
    const { CI: _ci, ...local } = process.env;
    const before = installs();
    const { status } = spawnSync(
      process.execPath,
      ['scripts/maintenance/install-packages.mjs', ...args],
      {
        cwd: root,
        env: {
          ...local,
          HOME: base,
          XDG_CACHE_HOME: `${base}/cache`,
          PATH: `${base}/bin:${process.env.PATH}`,
          ...env,
        } as never,
      },
    );
    return { status, copied: installs() === before };
  };
  const installs = () =>
    fs.existsSync(`${base}/installs`)
      ? fs.readFileSync(`${base}/installs`, 'utf8').length
      : 0;
  const store = `${base}/cache/mekstation/node-modules`;
  return { base, store, setup, one: worktree('one'), two: worktree('two') };
}

const read = (file: string) => fs.readFileSync(file, 'utf8').trim();

// The script leaves Windows to `npm ci`, and the stand-ins are shell scripts.
const onUnix = process.platform === 'win32' ? describe.skip : describe;

onUnix('npm run setup', () => {
  it('copies the packages of an equal worktree and runs the project scripts', () => {
    const { one, two, setup } = machine();
    expect(setup(one)).toEqual({ status: 0, copied: false });
    write(`${two}/node_modules/old/index.js`, 'old');
    expect(setup(two)).toEqual({ status: 0, copied: true });
    expect(read(`${two}/node_modules/a/index.js`)).toBe('fresh');
    expect(fs.existsSync(`${two}/node_modules/old`)).toBe(false);
    expect(read(`${two}/ran`)).toBe('post\nprep');
    expect(fs.readdirSync(two).filter((name) => /^temp-/.test(name))).toEqual(
      [],
    );
  });

  it('gives each worktree its own copy', () => {
    const { one, two, setup } = machine();
    setup(one);
    write(`${one}/node_modules/a/index.js`, 'edited');
    setup(two);
    expect(read(`${two}/node_modules/a/index.js`)).toBe('fresh');
    write(`${two}/node_modules/a/index.js`, 'edited');
    expect(setup(one).copied).toBe(true);
    expect(read(`${one}/node_modules/a/index.js`)).toBe('fresh');
  });

  it.each<[string, Record<string, string>, (root: string) => void]>([
    ['lock file', {}, (root) => write(`${root}/package-lock.json`, '{}')],
    ['.npmrc', {}, (root) => write(`${root}/.npmrc`, 'omit=dev')],
    ['package list', {}, (root) => write(`${root}/package.json`, '{}')],
    ['npm version', { NPM_VERSION: '12' }, () => undefined],
    ['npm setting', { npm_config_omit: 'dev' }, () => undefined],
    ['NODE_ENV', { NODE_ENV: 'production' }, () => undefined],
  ])('installs again with another %s', (_what, env, change) => {
    const { one, two, setup } = machine();
    setup(one);
    change(two);
    expect(setup(two, env)).toEqual({ status: 0, copied: false });
  });

  it('installs where there is no btrfs, and stores nothing', () => {
    const { one, two, store, setup } = machine();
    const noBtrfs = { NO_BTRFS: '1' };
    expect(setup(one, noBtrfs)).toEqual({ status: 0, copied: false });
    expect(fs.readdirSync(store)).toEqual([]);
    setup(one);
    expect(setup(two, noBtrfs)).toEqual({ status: 0, copied: false });
    expect(read(`${two}/node_modules/a/index.js`)).toBe('fresh');
  });

  it('never stores a failed install', () => {
    const { one, two, setup } = machine();
    expect(setup(one, { FAIL_INSTALL: '1' }).status).toBe(9);
    expect(setup(two)).toEqual({ status: 0, copied: false });
  });

  it('installs with --fresh and on a hosted machine', () => {
    const { one, setup } = machine();
    setup(one);
    expect(setup(one, {}, ['--fresh']).copied).toBe(false);
    expect(setup(one, { CI: 'true' }).copied).toBe(false);
    expect(setup(one).copied).toBe(true);
  });

  it('drops a stored install that nobody used for a week', () => {
    const { one, two, store, setup } = machine();
    setup(one);
    const [entry] = fs.readdirSync(store);
    const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    fs.utimesSync(`${store}/${entry}`, old, old);
    write(`${two}/package-lock.json`, '{}');
    setup(two);
    expect(fs.readdirSync(store)).toHaveLength(1);
    expect(fs.existsSync(`${store}/${entry}`)).toBe(false);
  });
});
