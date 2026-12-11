import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const repoRoot = path.resolve(__dirname, '..', '..');
const SCRIPT_PATH = path.join(
  repoRoot,
  'scripts/next/set-aside-previous-build.mjs',
);
const tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function writeFile(filePath: string, contents = 'x'): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents);
}

// A tree holding a previous build: output Next would clean, plus the entries
// its clean keeps (cache/, dev/, lock).
function makeBuiltTree(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mekstation-set-aside-'));
  tempRoots.push(root);
  writeFile(path.join(root, '.next/BUILD_ID'), 'old');
  writeFile(path.join(root, '.next/standalone/server.js'));
  writeFile(path.join(root, '.next/standalone/public/data/a.json'));
  writeFile(path.join(root, '.next/server/pages/index.js'));
  writeFile(path.join(root, '.next/cache/images/keep.bin'));
  writeFile(path.join(root, '.next/dev/keep.txt'));
  writeFile(path.join(root, '.next/lock'), '');
  return root;
}

function runSetAside(root: string, env: Record<string, string> = {}) {
  const cleanEnv = { ...process.env };
  delete cleanEnv.CAMP01_NEXT_DIST_DIR;
  delete cleanEnv.CAMP01_RUNTIME_LEASE;
  delete cleanEnv.MEKSTATION_NEXT_DIST_DIR;
  const result = spawnSync(process.execPath, [SCRIPT_PATH], {
    cwd: root,
    env: { ...cleanEnv, ...env },
    encoding: 'utf8',
  });
  expect(result.status).toBe(0);
  return result.stdout;
}

function asideRoot(root: string): string {
  return path.join(root, '.next/cache/build-aside');
}

async function waitForBackgroundDelete(root: string): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (fs.readdirSync(asideRoot(root)).length === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `background delete left ${fs.readdirSync(asideRoot(root)).join(', ')}`,
  );
}

describe('set-aside-previous-build', () => {
  it('moves what next build would clean, keeps cache/ and dev/, and deletes it in the background', async () => {
    const root = makeBuiltTree();

    const stdout = runSetAside(root);

    expect(stdout).toMatch(/moved 3 of 3 \.next entries/);
    // The lock file goes with the lock: Next's unlock removes it, as it does
    // after every next build.
    expect(fs.readdirSync(path.join(root, '.next')).sort()).toEqual([
      'cache',
      'dev',
    ]);
    expect(fs.existsSync(path.join(root, '.next/cache/images/keep.bin'))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(root, '.next/dev/keep.txt'))).toBe(true);
    await waitForBackgroundDelete(root);
  });

  it('does nothing without a previous build', () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), 'mekstation-set-aside-'),
    );
    tempRoots.push(root);

    expect(runSetAside(root)).toBe('');
    expect(fs.existsSync(path.join(root, '.next'))).toBe(false);

    writeFile(path.join(root, '.next/cache/images/keep.bin'));
    expect(runSetAside(root)).toBe('');
    expect(fs.existsSync(asideRoot(root))).toBe(false);
  });

  it('leaves a custom Next dist dir to next build', () => {
    const root = makeBuiltTree();

    runSetAside(root, { CAMP01_NEXT_DIST_DIR: '.next-camp' });
    runSetAside(root, {
      CAMP01_RUNTIME_LEASE: 'a'.repeat(64),
      MEKSTATION_NEXT_DIST_DIR: '.next-leased',
    });

    expect(fs.existsSync(path.join(root, '.next/standalone/server.js'))).toBe(
      true,
    );
    expect(fs.existsSync(asideRoot(root))).toBe(false);
  });

  it('never deletes through a link inside the set-aside tree', async () => {
    const root = makeBuiltTree();
    const outside = path.join(root, 'real-node-modules/pkg');
    writeFile(path.join(outside, 'index.js'), 'keep');
    fs.mkdirSync(path.join(root, '.next/node_modules'));
    fs.symlinkSync(
      outside,
      path.join(root, '.next/node_modules/pkg'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );

    runSetAside(root);
    await waitForBackgroundDelete(root);

    expect(fs.readFileSync(path.join(outside, 'index.js'), 'utf8')).toBe(
      'keep',
    );
  });

  // `cd .next/standalone && node ../../scripts/e2e/relaunching-server.mjs`
  // (nightly) keeps its cwd in the old output. Windows refuses to rename a
  // directory that is some process's cwd; that entry stays for Next's clean,
  // exactly as before this step, and the rest still moves.
  (process.platform === 'win32' ? it : it.skip)(
    'leaves an entry a running server holds open and moves the rest',
    async () => {
      const root = makeBuiltTree();
      const server = spawn(
        process.execPath,
        ['-e', "console.log('up'); process.stdin.resume();"],
        {
          cwd: path.join(root, '.next/standalone'),
          stdio: ['pipe', 'pipe', 'inherit'],
        },
      );
      try {
        await new Promise((resolve) => server.stdout.once('data', resolve));

        const stdout = runSetAside(root);

        expect(stdout).toMatch(/could not move \.next\/standalone/);
        expect(stdout).toMatch(/moved 2 of 3 \.next entries/);
        expect(
          fs.existsSync(path.join(root, '.next/standalone/server.js')),
        ).toBe(true);
        expect(fs.existsSync(path.join(root, '.next/BUILD_ID'))).toBe(false);
      } finally {
        server.stdin.end();
        await new Promise((resolve) => server.once('exit', resolve));
      }
      await waitForBackgroundDelete(root);
    },
  );

  it('leaves the previous build alone while another next build holds .next/lock', async () => {
    const root = makeBuiltTree();
    const holder = spawn(
      process.execPath,
      [
        '-e',
        `const { createRequire } = require('module');
         const req = createRequire(${JSON.stringify(path.join(repoRoot, 'package.json'))});
         req('next/dist/build/swc').loadBindings().then(() => {
           const lock = req('next/dist/build/lockfile').Lockfile.tryAcquire(${JSON.stringify(path.join(root, '.next/lock'))});
           console.log(lock ? 'locked' : 'not-locked');
           process.stdin.on('end', () => process.exit(0)).resume();
         });`,
      ],
      { stdio: ['pipe', 'pipe', 'inherit'] },
    );
    try {
      const state = await new Promise<string>((resolve) =>
        holder.stdout.once('data', (data) => resolve(String(data).trim())),
      );
      expect(state).toBe('locked');

      expect(runSetAside(root)).toMatch(
        /another next build holds \.next\/lock/,
      );
      expect(fs.existsSync(path.join(root, '.next/standalone/server.js'))).toBe(
        true,
      );
    } finally {
      holder.stdin.end();
      await new Promise((resolve) => holder.once('exit', resolve));
    }
  });

  it('sweeps set-aside dirs whose deleter died and skips ones still being deleted', async () => {
    const root = makeBuiltTree();
    const dead = path.join(asideRoot(root), 'dead');
    const live = path.join(asideRoot(root), 'live');
    writeFile(path.join(dead, 'standalone/server.js'));
    writeFile(path.join(live, 'standalone/server.js'));
    // A pid that has exited, and one that is running (this test process).
    const exited = spawnSync(
      process.execPath,
      ['-e', 'console.log(process.pid)'],
      {
        encoding: 'utf8',
      },
    ).stdout.trim();
    fs.writeFileSync(`${dead}.pid`, exited);
    fs.writeFileSync(`${live}.pid`, String(process.pid));

    expect(runSetAside(root)).toMatch(/deleting 2 set-aside dir\(s\)/);

    const remaining = () => fs.readdirSync(asideRoot(root)).sort();
    const deadline = Date.now() + 20_000;
    while (remaining().length > 2 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(remaining()).toEqual(['live', 'live.pid']);
    expect(fs.existsSync(path.join(live, 'standalone/server.js'))).toBe(true);
  });
});
