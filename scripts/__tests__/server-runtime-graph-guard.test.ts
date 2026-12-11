import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Hydration bundles the custom server's TypeScript into server-runtime/*.cjs.
// esbuild warns on import.meta, but not on constructs that silently break or
// change meaning once bundled: a non-literal require or import() resolves at
// run time from server-runtime/, and __dirname/__filename name server-runtime/
// instead of the source file's directory (W1.2-dynrequiretripwire). Hydration
// must refuse them anywhere in the bundled graph, and only there.

const repoRoot = path.resolve(__dirname, '..', '..');
const bundlerUrl = pathToFileURL(
  path.join(repoRoot, 'scripts/next/server-runtime-bundle.mjs'),
).href;
const tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// Bundles a fixture whose entry is entry.ts through the hydration bundler and
// returns its refusal, or null when it bundled.
function bundleFixture(
  files: Record<string, string>,
  allowlist?: { file: string; construct: string; reason: string }[],
): string | null {
  const sourceDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'mekstation-graph-guard-'),
  );
  tempRoots.push(sourceDir);
  fs.writeFileSync(path.join(sourceDir, 'tsconfig.json'), '{}');
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(sourceDir, name)), { recursive: true });
    fs.writeFileSync(path.join(sourceDir, name), content);
  }
  const options = {
    bundles: { fixture: { entry: 'entry.ts', output: 'fixture.cjs' } },
    ...(allowlist ? { allowlist } : {}),
  };
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { bundleServerRuntime } from ${JSON.stringify(bundlerUrl)};
       try {
         await bundleServerRuntime(${JSON.stringify(sourceDir)}, ${JSON.stringify(path.join(sourceDir, 'out'))}, ${JSON.stringify(options)});
         console.log(JSON.stringify({ refusal: null }));
       } catch (error) {
         console.log(JSON.stringify({ refusal: error.message }));
       }`,
    ],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout).refusal;
}

const NAME = "const name = process.env.MEK_FIXTURE ?? 'a';\n";

describe('server runtime bundle graph guard', () => {
  it.each([
    [
      'require(x)',
      `${NAME}export default require(name);`,
      2,
      'require(non-literal)',
    ],
    [
      'a concatenated require',
      `${NAME}export default require('./d/' + name);`,
      2,
      'require(concatenation)',
    ],
    [
      'a template require',
      `${NAME}export default require(\`./d/\${name}\`);`,
      2,
      'require(template)',
    ],
    [
      'a multiline require',
      `${NAME}export default require(\n  name\n);`,
      2,
      'require(non-literal)',
    ],
    [
      'require.resolve(x)',
      `${NAME}export default require.resolve(name);`,
      2,
      'require.resolve',
    ],
    [
      "require.resolve('package')",
      "export default require.resolve('typescript');",
      1,
      'require.resolve',
    ],
    [
      'require as a value',
      'const load = require;\nexport default load;',
      1,
      'require as a value',
    ],
    [
      'import(x)',
      `${NAME}export default import(name);`,
      2,
      'import(non-literal)',
    ],
    ['__dirname', 'export default __dirname;', 1, '__dirname'],
    ['__filename', 'export default __filename;', 1, '__filename'],
  ])(
    'refuses %s, naming the file, line and construct',
    (_, entry, line, construct) => {
      const refusal = bundleFixture({
        'entry.ts': entry,
        'd/a.ts': 'export {};',
      });

      expect(refusal).toMatch(
        new RegExp(
          `^\\s+entry\\.ts:${line}:\\d+ ${construct.replace(/[().]/g, '\\$&')}$`,
          'm',
        ),
      );
    },
  );

  it('refuses a construct in a module the entry reaches, not only in the entry', () => {
    const refusal = bundleFixture({
      'entry.ts': "export { load } from './lib/hop';",
      'lib/hop.ts': "export { load } from './loader';",
      'lib/loader.ts': '\nexport const load = (name: string) => require(name);',
    });

    expect(refusal).toMatch(
      /^\s+lib\/loader\.ts:2:\d+ require\(non-literal\)$/m,
    );
    expect(refusal).not.toMatch(/hop\.ts/);
  });

  it('ignores files outside the bundled graph', () => {
    expect(
      bundleFixture({
        'entry.ts': 'export const ok = 1;',
        'unbundled.ts': 'export default require(process.argv[2]) + __dirname;',
      }),
    ).toBeNull();
  });

  it('accepts literal requires and imports, and the names inside strings, comments and member names', () => {
    expect(
      bundleFixture({
        'entry.ts': [
          "import fs = require('node:fs');",
          "const local = require('./d/a');",
          'const tagged = require(`./d/a`);',
          "export const later = () => [import('node:path'), import('./d/a')];",
          'const strings = ["require(x)", \'__dirname\', `__filename require.resolve(name)`];',
          '// require(name) __dirname',
          '/* import(name)\n   __filename */',
          'const member = { require: 1, __dirname: 2, __filename: 3 };',
          'export default [fs, local, tagged, strings, member.require, member.__dirname];',
        ].join('\n'),
        'd/a.ts': 'export const a = 1;',
      }),
    ).toBeNull();
  });

  it('accepts a use with an allowlist entry for its file and construct', () => {
    const files = { 'entry.ts': 'export default __dirname;' };

    expect(
      bundleFixture(files, [
        {
          file: 'entry.ts',
          construct: '__dirname',
          reason: 'fixture: logged only',
        },
      ]),
    ).toBeNull();
    expect(
      bundleFixture(files, [
        {
          file: 'entry.ts',
          construct: '__filename',
          reason: 'other construct',
        },
      ]),
    ).toMatch(/entry\.ts:1:\d+ __dirname/);
  });

  it('refuses an allowlist entry without a reason', () => {
    expect(
      bundleFixture({ 'entry.ts': 'export default __dirname;' }, [
        { file: 'entry.ts', construct: '__dirname', reason: ' ' },
      ]),
    ).toMatch(/allowlist entry needs a file, a construct and a reason/);
  });
});
