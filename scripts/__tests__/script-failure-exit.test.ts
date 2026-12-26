import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const projectRoot = path.resolve(__dirname, '..', '..');
const script = (...parts: string[]) =>
  path.join(projectRoot, 'scripts', ...parts);
// A full URL, so the loader is found from any working directory.
const tsxLoader = pathToFileURL(
  path.join(projectRoot, 'node_modules', 'tsx', 'dist', 'loader.mjs'),
).href;

const temporaryRoots: string[] = [];

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'script-failure-exit-'));
  temporaryRoots.push(root);
  return root;
}

function run(cwd: string, args: string[]) {
  return spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0))
    fs.rmSync(root, { recursive: true, force: true });
});

describe('repository scripts that fail', () => {
  jest.setTimeout(180_000);

  it('generate-icons exits 1 when the logo cannot be read', () => {
    // The script finds the logo from its own folder, so a copy of it in an
    // empty tree has no logo to read.
    const root = makeRoot();
    const copy = path.join(root, 'scripts', 'maintenance');
    fs.mkdirSync(copy, { recursive: true });
    fs.copyFileSync(
      script('maintenance', 'generate-icons.mjs'),
      path.join(copy, 'generate-icons.mjs'),
    );
    fs.symlinkSync(
      path.join(projectRoot, 'node_modules'),
      path.join(root, 'node_modules'),
      'junction',
    );

    const result = run(root, [path.join(copy, 'generate-icons.mjs')]);

    expect(result.stderr).toContain('mekstation-logo.png');
    expect(result.status).toBe(1);
  });

  it('fetch-assets exits 1 when its config cannot be read', () => {
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'config'));
    fs.writeFileSync(
      path.join(root, 'config', 'mm-data-assets.json'),
      '{ "version": "v0.3.1", ',
    );

    const result = run(root, [
      '--import',
      tsxLoader,
      script('mm-data', 'fetch-assets.ts'),
    ]);

    expect(result.stderr).toContain('SyntaxError');
    expect(result.status).toBe(1);
  });

  it('test-cdn-access exits 1 when it finds no sheets to test', () => {
    const result = run(makeRoot(), [
      '--import',
      tsxLoader,
      script('mm-data', 'test-cdn-access.ts'),
    ]);

    expect(result.stderr).toContain('public/record-sheets');
    expect(result.status).toBe(1);
  });

  it('engine-harness writes the profile and report into a new folder', () => {
    const out = path.join(makeRoot(), 'absent', 'engine.json');

    const result = run(projectRoot, [
      '--expose-gc',
      '--import',
      tsxLoader,
      script('perf', 'engine-harness.ts'),
      '--quick',
      '--cpu-prof',
      '--no-call-counts',
      '--no-cache',
      '--repeats=1',
      '--scenario=u8-32x34-e500',
      `--out=${out}`,
    ]);

    expect(result.stderr).not.toContain('ENOENT');
    expect(result.status).toBe(0);
    expect(fs.existsSync(out)).toBe(true);
    expect(fs.existsSync(out.replace(/\.json$/, '.cpuprofile'))).toBe(true);
  });
});
