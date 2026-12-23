import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const moduleUrl = pathToFileURL(
  path.resolve(__dirname, '../next/copy-directory.mjs'),
).href;
const roots: string[] = [];
function fixture(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-copy-directory-'));
  roots.push(root);
  fs.mkdirSync(path.join(root, 'input/nested/empty'), { recursive: true });
  fs.writeFileSync(path.join(root, 'input/.hidden'), 'hidden');
  fs.writeFileSync(path.join(root, 'input/nested/unicode-λ.txt'), 'λ');
  fs.writeFileSync(path.join(root, 'input/run.sh'), '#!/bin/sh\nexit 0\n');
  fs.chmodSync(path.join(root, 'input/run.sh'), 0o755);
  fs.writeFileSync(
    path.join(root, 'input/readonly.bin'),
    Buffer.from([0, 255]),
  );
  fs.chmodSync(path.join(root, 'input/readonly.bin'), 0o444);
  return root;
}
function run(
  root: string,
  setup = '',
  filter = 'undefined',
  captureErrors = false,
) {
  return spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import fs from 'node:fs'; import path from 'node:path';
       import { copyDirectory } from ${JSON.stringify(moduleUrl)};
       const root = ${JSON.stringify(root)};
       ${setup}
       const filter = ${filter};
       // A filter makes every Node 24 keep the folders' permissions; without one only 24.24 and later do.
       async function copy(operation) {
         try { await operation(); return null; }
         catch (error) {
           if (!${captureErrors}) throw error;
           return { code: error.code, syscall: error.syscall };
         }
       }
       const expectedError = await copy(() => fs.cpSync(path.join(root, 'input'), path.join(root, 'expected'), { recursive: true, force: true, filter: filter ?? (() => true) }));
       const actualError = await copy(() => copyDirectory(path.join(root, 'input'), path.join(root, 'actual'), { filter }));
       if (expectedError || actualError) {
         console.log(JSON.stringify({ expectedError, actualError }));
         process.exit(0);
       }
       function snapshot(directory, relative = '', rows = [{ name: '.', directory: true, mode: fs.lstatSync(directory).mode }]) {
         for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
           const file = path.join(directory, entry.name), name = path.posix.join(relative, entry.name);
           const stats = fs.lstatSync(file);
           if (stats.isSymbolicLink()) rows.push({ name, link: fs.readlinkSync(file) });
           else if (stats.isDirectory()) { rows.push({ name, directory: true, mode: stats.mode }); snapshot(file, name, rows); }
           else rows.push({ name, mode: stats.mode, data: fs.readFileSync(file).toString('hex') });
         }
         return rows;
       }
       console.log(JSON.stringify({ actual: snapshot(path.join(root, 'actual')), expected: snapshot(path.join(root, 'expected')) }));`,
    ],
    { cwd: root, encoding: 'utf8' },
  );
}
afterEach(() => {
  for (const root of roots.splice(0))
    fs.rmSync(root, { recursive: true, force: true });
});

describe('standalone complete directory copying', () => {
  it.each([false, true])(
    'filters files and directories like fs.cpSync (linked tree: %s)',
    (linked) => {
      const root = fixture();
      const result = run(
        root,
        `fs.writeFileSync(path.join(root, 'input/skip.map'), 'debug map');
         fs.mkdirSync(path.join(root, 'input/__tests__'));
         fs.writeFileSync(path.join(root, 'input/__tests__/fixture.json'), '{}');
         ${linked ? "fs.symlinkSync(path.join(root, 'input/nested'), path.join(root, 'input/linked'), process.platform === 'win32' ? 'junction' : 'dir');" : ''}`,
        "(file) => !file.endsWith('.map') && path.basename(file) !== '__tests__'",
        true,
      );
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      const output = JSON.parse(result.stdout);
      if (output.expectedError || output.actualError) {
        // Node's filtered cp uses symlinkSync without the junction type on
        // Windows. Without symlink privileges, preserve its permission failure.
        expect(linked).toBe(true);
        expect(process.platform).toBe('win32');
        expect(output.expectedError).toEqual({
          code: 'EPERM',
          syscall: 'symlink',
        });
        expect(output.actualError).toEqual(output.expectedError);
        return;
      }
      expect(output.actual).toEqual(output.expected);
      expect(
        output.actual.some(
          ({ name }: { name: string }) =>
            name.includes('__tests__') || name.endsWith('.map'),
        ),
      ).toBe(false);
    },
  );

  (process.platform === 'win32' ? it.skip : it).each([
    [0o700, false],
    [0o555, false],
    [0o700, true],
    [0o555, true],
  ] as const)(
    'uses directory permissions like fs.cpSync for source mode %s (filtered: %s)',
    (mode, filtered) => {
      const root = fixture();
      const directories = ['input', 'input/nested'];
      try {
        for (const directory of directories)
          fs.chmodSync(path.join(root, directory), mode);
        const result = run(
          root,
          'process.umask(0o022);',
          filtered ? '() => true' : 'undefined',
        );
        expect(result.status).toBe(0);
        expect(result.stderr).toBe('');
        const output = JSON.parse(result.stdout);
        expect(output.actual).toEqual(output.expected);
      } finally {
        for (const tree of ['input', 'expected', 'actual'])
          for (const suffix of ['', '/nested']) {
            const directory = path.join(root, tree + suffix);
            if (fs.existsSync(directory)) fs.chmodSync(directory, 0o755);
          }
      }
    },
  );

  (process.platform === 'win32' ? it : it.skip).each([false, true])(
    'uses directory permissions like fs.cpSync for a Windows read-only directory (filtered: %s)',
    (filtered) => {
      const root = fixture();
      const directory = path.join(root, 'input/nested');
      try {
        expect(spawnSync('attrib.exe', ['+r', directory]).status).toBe(0);
        expect(fs.statSync(directory).mode & 0o222).toBe(0);
        const result = run(root, '', filtered ? '() => true' : 'undefined');
        expect(result.status).toBe(0);
        expect(result.stderr).toBe('');
        const output = JSON.parse(result.stdout);
        expect(output.actual).toEqual(output.expected);
      } finally {
        for (const tree of ['input', 'expected', 'actual']) {
          const target = path.join(root, tree, 'nested');
          if (fs.existsSync(target)) spawnSync('attrib.exe', ['-r', target]);
        }
      }
    },
  );

  it('bounds parallel file copying and drains in-flight work before rejecting', () => {
    const root = fixture();
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import fs from 'node:fs'; import path from 'node:path';
         import { copyDirectory } from ${JSON.stringify(moduleUrl)};
         const root = ${JSON.stringify(root)};
         const original = fs.promises.copyFile;
         let active = 0, peak = 0, error = null;
         fs.promises.copyFile = async (source, target) => {
           active++; peak = Math.max(peak, active);
           try {
             await new Promise(resolve => setTimeout(resolve, 10));
             if (path.basename(source) === '.hidden') throw new Error('fixture-copy-failure');
             await original(source, target);
           } finally { active--; }
         };
         try { await copyDirectory(path.join(root, 'input'), path.join(root, 'actual')); }
         catch (failure) { error = failure.message; }
         console.log(JSON.stringify({ active, peak, error }));`,
      ],
      { cwd: root, encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    const output = JSON.parse(result.stdout);
    expect(output.error).toBe('fixture-copy-failure');
    expect(output.active).toBe(0);
    expect(output.peak).toBeGreaterThan(1);
    expect(output.peak).toBeLessThanOrEqual(8);
  });

  function runLinked(root: string, setup = '') {
    return spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import fs from 'node:fs'; import path from 'node:path';
         import { copyDirectory } from ${JSON.stringify(moduleUrl)};
         const root = ${JSON.stringify(root)};
         ${setup}
         const filter = (file) => !file.endsWith('.map');
         fs.writeFileSync(path.join(root, 'input/skip.map'), 'debug map');
         fs.cpSync(path.join(root, 'input'), path.join(root, 'expected'), { recursive: true, filter });
         await copyDirectory(path.join(root, 'input'), path.join(root, 'actual'), { filter, link: true });
         function snapshot(directory, relative = '', rows = []) {
           for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
             const file = path.join(directory, entry.name), name = path.posix.join(relative, entry.name);
             const stats = fs.lstatSync(file);
             if (stats.isDirectory()) { rows.push({ name, directory: true }); snapshot(file, name, rows); }
             else rows.push({ name, mode: stats.mode, data: fs.readFileSync(file).toString('hex') });
           }
           return rows;
         }
         const sameFile = (relative) => {
           const a = fs.statSync(path.join(root, 'input', relative), { bigint: true });
           const b = fs.statSync(path.join(root, 'actual', relative), { bigint: true });
           return a.ino === b.ino && a.dev === b.dev;
         };
         const result = {
           actual: snapshot(path.join(root, 'actual')),
           expected: snapshot(path.join(root, 'expected')),
           shared: ['.hidden', 'nested/unicode-λ.txt', 'run.sh', 'readonly.bin'].map(sameFile),
         };
         fs.rmSync(path.join(root, 'actual'), { recursive: true, force: true });
         result.sourceAfterDelete = snapshot(path.join(root, 'input')).filter(({ name }) => name !== 'skip.map');
         console.log(JSON.stringify(result));`,
      ],
      { cwd: root, encoding: 'utf8' },
    );
  }

  it('hard-links files with link: true, matching fs.cpSync bytes, modes and filter', () => {
    const root = fixture();
    const result = runLinked(root);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const output = JSON.parse(result.stdout);
    expect(output.actual).toEqual(output.expected);
    expect(output.shared).toEqual([true, true, true, true]);
    // Deleting the linked tree (what Next's clean and the set-aside deleter do)
    // drops names only; the checkout's bytes stay.
    expect(output.sourceAfterDelete).toEqual(output.expected);
  });

  it('copies a file the filesystem refuses to link', () => {
    const root = fixture();
    const result = runLinked(
      root,
      `fs.promises.link = async () => {
         throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' });
       };`,
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const output = JSON.parse(result.stdout);
    expect(output.actual).toEqual(output.expected);
    expect(output.shared).toEqual([false, false, false, false]);
  });

  it('refuses a target that has not been cleared by the hydration owner', () => {
    const root = fixture();
    fs.mkdirSync(path.join(root, 'actual'));
    fs.writeFileSync(path.join(root, 'actual/sentinel'), 'preserve');
    const result = run(root);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Directory copy target must be absent');
    expect(fs.readFileSync(path.join(root, 'actual/sentinel'), 'utf8')).toBe(
      'preserve',
    );
    expect(fs.readdirSync(path.join(root, 'actual'))).toEqual(['sentinel']);
  });

  it('preserves fresh-file permissions under a restrictive umask', () => {
    const root = fixture();
    const result = run(root, 'process.umask(0o077);');
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    const output = JSON.parse(result.stdout);
    expect(output.actual).toEqual(output.expected);
  });

  it('preserves bytes, modes, hidden files and empty directories like fs.cpSync', () => {
    const root = fixture();
    const result = run(root);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const output = JSON.parse(result.stdout);
    expect(output.actual).toEqual(output.expected);
  });

  it('preserves directory-link behavior like fs.cpSync', () => {
    const root = fixture();
    const result = run(
      root,
      `fs.symlinkSync(path.join(root, 'input/nested'), path.join(root, 'input/linked'), process.platform === 'win32' ? 'junction' : 'dir');`,
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const output = JSON.parse(result.stdout);
    expect(output.actual).toEqual(output.expected);
  });

  (process.platform === 'win32' ? it.skip : it)(
    'preserves file links and permissions despite a restrictive umask',
    () => {
      const root = fixture();
      const result = run(
        root,
        `process.umask(0o077); fs.symlinkSync(path.join(root, 'input/run.sh'), path.join(root, 'input/linked-file'));`,
      );
      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      const output = JSON.parse(result.stdout);
      expect(output.actual).toEqual(output.expected);
    },
  );
});
