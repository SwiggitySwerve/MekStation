import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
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

// One Node process bundles every fixture, one per input line: loading the
// bundler (esbuild and TypeScript) costs far more than bundling a fixture.
const WORKER = `
  import { createInterface } from 'node:readline';
  import { bundleServerRuntime } from ${JSON.stringify(bundlerUrl)};
  for await (const line of createInterface({ input: process.stdin })) {
    const [sourceDir, outDir, options] = JSON.parse(line);
    let refusal = null;
    try {
      await bundleServerRuntime(sourceDir, outDir, options);
    } catch (error) {
      refusal = error.message;
    }
    console.log(JSON.stringify({ refusal }));
  }`;

function startWorker() {
  const child = spawn(process.execPath, ['--input-type=module', '-e', WORKER], {
    cwd: repoRoot,
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  return {
    child,
    lines: createInterface({ input: child.stdout })[Symbol.asyncIterator](),
    closed: new Promise((resolve) => child.on('close', resolve)),
    stderr: () => stderr,
  };
}

let worker: ReturnType<typeof startWorker>;

beforeAll(() => {
  worker = startWorker();
});

afterAll(async () => {
  worker.child.stdin.end();
  expect(await worker.closed).toBe(0);
  expect(worker.stderr()).toBe('');
});

// Bundles a fixture whose entry is entry.ts through the hydration bundler and
// returns its refusal, or null when it bundled.
async function bundleFixture(
  files: Record<string, string>,
  // unknown: the malformed-entry tests pass shapes the guard must refuse.
  allowlist?: unknown[],
): Promise<string | null> {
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
  worker.child.stdin.write(
    `${JSON.stringify([sourceDir, path.join(sourceDir, 'out'), options])}\n`,
  );
  const response = await worker.lines.next();
  expect(worker.stderr()).toBe('');
  if (response.done) throw new Error('the bundling worker exited');
  return JSON.parse(response.value).refusal;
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
    [
      'import(template)',
      `${NAME}export default import(\`./d/\${name}\`);`,
      2,
      'import(template)',
    ],
    ['__dirname', 'export default __dirname;', 1, '__dirname'],
    [
      'shorthand { __dirname }',
      'export default { __dirname };',
      1,
      '__dirname',
    ],
    ['__filename', 'export default __filename;', 1, '__filename'],
    // esbuild bundles none of these, even with a literal: each resolves from
    // server-runtime/ at run time, and no-require-imports does not flag them.
    [
      'module.require(x)',
      `${NAME}export default module.require(name);`,
      2,
      'module.require',
    ],
    [
      "module.require('literal')",
      "export default module.require('./d/a');",
      1,
      'module.require',
    ],
    [
      "module['require']('literal')",
      "export default module['require']('./d/a');",
      1,
      'module.require',
    ],
    [
      "require?.('literal')",
      "export default require?.('./d/a');",
      1,
      'require?.()',
    ],
    // Any other reach for module gets to module.require the same way.
    [
      '(module as any).require',
      "export default (module as any).require('./d/a');",
      1,
      'module as a value',
    ],
    [
      "(module as any)['require']",
      "export default (module as any)['require']('./d/a');",
      1,
      'module as a value',
    ],
    [
      '(module).require',
      "export default (module).require('./d/a');",
      1,
      'module as a value',
    ],
    [
      'module!.require',
      "export default module!.require('./d/a');",
      1,
      'module as a value',
    ],
    [
      'an alias of module',
      "const m = module;\nexport default m.require('./d/a');",
      1,
      'module as a value',
    ],
    [
      'module.parent.require',
      "export default module.parent.require('./d/a');",
      1,
      'module as a value',
    ],
    [
      'process.mainModule.require',
      "export default process.mainModule.require('./d/a');",
      1,
      'process.mainModule',
    ],
    [
      "process.mainModule['require']",
      "export default process.mainModule['require']('./d/a');",
      1,
      'process.mainModule',
    ],
    // Destructuring reaches process.mainModule without a member access. Like
    // .mainModule, the name alone is refused, whatever object it comes from.
    [
      'const { mainModule } = process',
      "const { mainModule } = process;\nexport default mainModule!.require('./d/a');",
      1,
      'process.mainModule',
    ],
    [
      'const { mainModule: m } = process',
      "const { mainModule: m } = process;\nexport default m!.require('./d/a');",
      1,
      'process.mainModule',
    ],
    [
      "const { 'mainModule': m } = process",
      "const { 'mainModule': m } = process;\nexport default m!.require('./d/a');",
      1,
      'process.mainModule',
    ],
    [
      'let { mainModule } = globalThis.process',
      "let { mainModule } = globalThis.process;\nexport default mainModule!.require('./d/a');",
      1,
      'process.mainModule',
    ],
    [
      'a nested { process: { mainModule } }',
      "const { process: { mainModule } } = globalThis;\nexport default mainModule!.require('./d/a');",
      1,
      'process.mainModule',
    ],
    [
      'a { mainModule = default }',
      "const { mainModule = undefined } = process;\nexport default mainModule!.require('./d/a');",
      1,
      'process.mainModule',
    ],
    [
      'a { mainModule } from another object',
      'const obj = { mainModule: 1 };\nconst { mainModule } = obj;\nexport default mainModule;',
      2,
      'process.mainModule',
    ],
    [
      "a computed { ['mainModule']: m }",
      "const { ['mainModule']: m } = process;\nexport default m!.require('./d/a');",
      1,
      'process.mainModule',
    ],
    [
      'a computed template key',
      "const { [`mainModule`]: m } = process;\nexport default m!.require('./d/a');",
      1,
      'process.mainModule',
    ],
    [
      'a computed parenthesised key',
      "const { [('mainModule')]: m } = process;\nexport default m!.require('./d/a');",
      1,
      'process.mainModule',
    ],
    // Destructuring assignment is an object literal, not a binding pattern.
    [
      'an assignment ({ mainModule } = process)',
      "let mainModule: any;\n({ mainModule } = process);\nexport default mainModule.require('./d/a');",
      2,
      'process.mainModule',
    ],
    [
      'an assignment ({ mainModule: m } = process)',
      "let m: any;\n({ mainModule: m } = process);\nexport default m.require('./d/a');",
      2,
      'process.mainModule',
    ],
    [
      "an assignment ({ 'mainModule': m } = process)",
      "let m: any;\n({ 'mainModule': m } = process);\nexport default m.require('./d/a');",
      2,
      'process.mainModule',
    ],
    [
      'an assignment ({ mainModule = default } = process)',
      "let mainModule: any;\n({ mainModule = undefined } = process);\nexport default mainModule.require('./d/a');",
      2,
      'process.mainModule',
    ],
    [
      'an assignment [{ mainModule: m }] = [process]',
      "let m: any;\n[{ mainModule: m }] = [process];\nexport default m.require('./d/a');",
      2,
      'process.mainModule',
    ],
    [
      'a for-of assignment target',
      "let m: any;\nfor ({ mainModule: m } of [process]) m.require('./d/a');\nexport default m;",
      2,
      'process.mainModule',
    ],
    // The ESM spelling of const { mainModule } = require('node:process').
    [
      "import { mainModule } from 'node:process'",
      "import { mainModule } from 'node:process';\nexport default mainModule!.require('./d/a');",
      1,
      'process.mainModule',
    ],
    [
      "import { mainModule as m } from 'process'",
      "import { mainModule as m } from 'process';\nexport default m!.require('./d/a');",
      1,
      'process.mainModule',
    ],
    [
      "export { mainModule } from 'process'",
      "export { mainModule } from 'process';",
      1,
      'process.mainModule',
    ],
  ])(
    'refuses %s, naming the file, line and construct',
    async (_, entry, line, construct) => {
      const refusal = await bundleFixture({
        'entry.ts': entry,
        'd/a.ts': 'export {};',
      });

      expect(refusal).toMatch(
        new RegExp(
          `^\\s+entry\\.ts:${line}:\\d+ ${construct.replace(/[().?]/g, '\\$&')}$`,
          'm',
        ),
      );
    },
  );

  it('refuses a construct in a module the entry reaches, not only in the entry', async () => {
    const refusal = await bundleFixture({
      'entry.ts': "export { load } from './lib/hop';",
      'lib/hop.ts': "export { load } from './loader';",
      'lib/loader.ts': '\nexport const load = (name: string) => require(name);',
    });

    expect(refusal).toMatch(
      /^\s+lib\/loader\.ts:2:\d+ require\(non-literal\)$/m,
    );
    expect(refusal).not.toMatch(/hop\.ts/);
  });

  it('ignores files outside the bundled graph', async () => {
    expect(
      await bundleFixture({
        'entry.ts': 'export const ok = 1;',
        'unbundled.ts': 'export default require(process.argv[2]) + __dirname;',
      }),
    ).toBeNull();
  });

  it('accepts literal requires and imports, and the names inside strings, comments and member names', async () => {
    expect(
      await bundleFixture({
        'entry.ts': [
          "import fs = require('node:fs');",
          "const local = require('./d/a');",
          'const tagged = require(`./d/a`);',
          "export const later = () => [import('node:path'), import('./d/a')];",
          'const strings = ["require(x)", \'__dirname\', `__filename require.resolve(name)`];',
          '// require(name) __dirname',
          '/* import(name)\n   __filename */',
          'const member = { require: 1, __dirname: 2, __filename: 3, module: 4 };',
          'const [mainModule] = [{ mainModule: 1 }];',
          'let renamed: unknown;',
          '({ foo: renamed } = { foo: { mainModule: 1 } });',
          "import type { mainModule as erasedImport } from 'node:process';",
          'declare function erased({ mainModule }: { mainModule: 1 }): void;',
          'interface Erased { m({ mainModule }: { mainModule: 1 }): void }',
          'export type Kept = [typeof erased, Erased, typeof erasedImport];',
          'export default [fs, local, tagged, strings, member.require, member.__dirname, member.module, mainModule, renamed];',
        ].join('\n'),
        'd/a.ts': 'export const a = 1;',
      }),
    ).toBeNull();
  });

  it('accepts a use with an allowlist entry for its file and construct', async () => {
    const files = { 'entry.ts': 'export default __dirname;' };

    expect(
      await bundleFixture(files, [
        {
          file: 'entry.ts',
          construct: '__dirname',
          reason: 'fixture: logged only',
        },
      ]),
    ).toBeNull();
    expect(
      await bundleFixture(files, [
        {
          file: 'entry.ts',
          construct: '__filename',
          reason: 'other construct',
        },
      ]),
    ).toMatch(/entry\.ts:1:\d+ __dirname/);
  });

  it.each([
    [
      'without a reason',
      { file: 'entry.ts', construct: '__dirname', reason: ' ' },
    ],
    [
      'with a non-string reason',
      { file: 'entry.ts', construct: '__dirname', reason: 5 },
    ],
    ['that is null', null],
  ])('refuses an allowlist entry %s', async (_, entry) => {
    expect(
      await bundleFixture({ 'entry.ts': 'export default __dirname;' }, [entry]),
    ).toMatch(/allowlist entry needs a file, a construct and a reason/);
  });

  // A stale entry would silently pre-approve the next use of its construct.
  it('refuses an allowlist entry whose file is no longer in the bundled graph', async () => {
    const refusal = await bundleFixture(
      {
        'entry.ts': 'export default __dirname;',
        'gone.ts': 'export default __filename;',
      },
      [
        { file: 'entry.ts', construct: '__dirname', reason: 'fixture: used' },
        { file: 'gone.ts', construct: '__filename', reason: 'fixture: stale' },
      ],
    );

    expect(refusal).toMatch(
      /^\s+gone\.ts __filename: the file is no longer in the bundled graph$/m,
    );
    expect(refusal).not.toMatch(/entry\.ts/);
  });

  it('refuses an allowlist entry whose file no longer uses its construct', async () => {
    const refusal = await bundleFixture(
      { 'entry.ts': 'export const ok = 1;' },
      [{ file: 'entry.ts', construct: '__dirname', reason: 'fixture: stale' }],
    );

    expect(refusal).toMatch(
      /^\s+entry\.ts __dirname: the file no longer uses the construct$/m,
    );
  });
});
