/* eslint-disable @typescript-eslint/no-require-imports */
import { spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { makeTempFolder } from '../../packages/engine/src/test-utils/tempFolders';

const skip = require('../../config/jest/jest-dom-skip.js') as {
  JEST_DOM_MATCHERS: string[];
  jestDomStubs: (testPath: string) => Record<string, () => never>;
  relativeTestPath: (testPath: unknown) => string | null;
  setUpJestDom: (
    expectApi: { extend: (matchers: object) => void },
    testPath: string,
    load: () => void,
  ) => void;
  skipsJestDom: (testPath: string) => boolean;
};
const usage = require('../jest/jest-dom-usage.js') as {
  classify: (root: string) => { free: string[]; needs: Map<string, string> };
};

const cache = require('../jest/cached-tests.js') as {
  buildFileIndex: (root: string) => Map<string, string>;
  createKeyer: (opts: {
    root: string;
    index: Map<string, string>;
    env: Record<string, string>;
  }) => { keyFor: (file: string) => { repoWide?: boolean; why?: string[] } };
};

const ROOT = path.resolve(__dirname, '..', '..');
const list = require('../../config/jest/no-jest-dom-tests.json') as string[];

describe('the shared setup closure and the result cache', () => {
  // Every test file's closure includes jest.setup.js and what it imports. A dynamic
  // `require(<expression>)` anywhere in it makes the keyer key every test file on the
  // WHOLE repo, so no PR with any edit ever hits the cache (this happened once).
  it('keys narrowly: nothing in the setup closure forces a repo-wide key', () => {
    const keyed = cache
      .createKeyer({ root: ROOT, index: cache.buildFileIndex(ROOT), env: {} })
      .keyFor('jest.setup.js');
    expect({ repoWide: keyed.repoWide, why: keyed.why }).toEqual({
      repoWide: false,
      why: [],
    });
  });
});

describe('jest-dom skip list', () => {
  it('stubs every matcher the installed @testing-library/jest-dom registers', () => {
    const registered = Object.keys(
      require('@testing-library/jest-dom/matchers'),
    );
    expect(registered.length).toBeGreaterThan(20);
    expect(
      registered.filter((m) => !skip.JEST_DOM_MATCHERS.includes(m)),
    ).toEqual([]);
  });

  it('is sorted, unique, and names only existing unit-project test files', () => {
    expect(list.length).toBeGreaterThan(1000);
    expect(list).toEqual([...new Set(list)].sort());
    const bad = list.filter(
      (file) =>
        !/\.(?:test|spec)\.(?:js|ts|tsx)$/.test(file) ||
        /\.a11y\.test\./.test(file) ||
        !/^(?:src|scripts|packages\/[^/]+\/src)\//.test(file) ||
        !fs.existsSync(path.join(ROOT, file)),
    );
    expect(bad).toEqual([]);
  });
});

describe('skipsJestDom / setUpJestDom', () => {
  const listed = list[0];

  it('loads jest-dom for a file that is not listed, is outside the repo, or is not a path', () => {
    expect(
      skip.skipsJestDom(path.join(ROOT, 'src', 'not-listed.test.ts')),
    ).toBe(false);
    expect(skip.skipsJestDom(path.join(os.tmpdir(), listed))).toBe(false);
    expect(skip.relativeTestPath(undefined)).toBeNull();
    expect(skip.relativeTestPath(ROOT)).toBeNull();
  });

  it('extends expect with throwing stubs for a listed file and does not load jest-dom', () => {
    const extended: Record<string, () => never>[] = [];
    const load = jest.fn();
    skip.setUpJestDom(
      { extend: (m) => extended.push(m as Record<string, () => never>) },
      path.join(ROOT, ...listed.split('/')),
      load,
    );
    expect(load).not.toHaveBeenCalled();
    expect(Object.keys(extended[0])).toEqual(skip.JEST_DOM_MATCHERS);
    expect(() => extended[0].toBeInTheDocument()).toThrow(
      /toBeInTheDocument is a @testing-library\/jest-dom matcher.*no-jest-dom-tests\.json/,
    );
  });

  it('still installs window.CSS.escape (jest-dom pulls the css.escape polyfill) for a listed file', () => {
    // user-event calls window.CSS.escape for radio-group keyboard navigation.
    const css = (window as unknown as { CSS: { escape?: unknown } }).CSS;
    const original = css.escape;
    delete css.escape;
    try {
      jest.isolateModules(() => {
        skip.setUpJestDom(
          { extend: jest.fn() },
          path.join(ROOT, ...listed.split('/')),
          jest.fn(),
        );
      });
      expect(typeof css.escape).toBe('function');
    } finally {
      css.escape = original;
    }
  });

  it('loads jest-dom, and extends nothing, for any other file', () => {
    const extend = jest.fn();
    const load = jest.fn();
    skip.setUpJestDom(
      { extend },
      path.join(ROOT, 'src', 'not-listed.test.ts'),
      load,
    );
    expect(load).toHaveBeenCalledTimes(1);
    expect(extend).not.toHaveBeenCalled();
  });
});

describe('classify (which test files need jest-dom)', () => {
  const make = (files: Record<string, string>) => {
    const root = makeTempFolder('jest-dom-usage-');
    for (const [rel, text] of Object.entries(files)) {
      const abs = path.join(root, ...rel.split('/'));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, text);
    }
    return root;
  };

  it('keeps jest-dom for a matcher named in the test, in a helper, or imported directly, and frees the rest', () => {
    const root = make({
      'jest.setup.js': "import '@testing-library/jest-dom';\n",
      'src/helpers/render.ts':
        'export const check = (el: unknown) => expect(el).toBeVisible();\n',
      'src/helpers/plain.ts': 'export const double = (n: number) => n * 2;\n',
      'src/a.test.ts': "it('a', () => { expect(1).toBe(1); });\n",
      'src/b.test.ts':
        "it('b', () => { expect(document.body).not.toBeInTheDocument(); });\n",
      'src/c.test.ts':
        "import { check } from './helpers/render';\nit('c', () => check(null));\n",
      'src/d.test.ts':
        "import { double } from './helpers/plain';\nit('d', () => expect(double(2)).toBe(4));\n",
      'src/e.test.tsx':
        "import '@testing-library/jest-dom';\nit('e', () => {});\n",
      'src/f.a11y.test.tsx': "it('f', () => {});\n",
    });
    const { free, needs } = usage.classify(root);
    expect(free).toEqual(['src/a.test.ts', 'src/d.test.ts']);
    expect([...needs.keys()].sort()).toEqual([
      'src/b.test.ts',
      'src/c.test.ts',
      'src/e.test.tsx',
    ]);
    expect(needs.get('src/c.test.ts')).toBe('src/helpers/render.ts');
  });

  it('hashes nothing per test: the verdict needs the closure, not a result key', () => {
    const root = make({
      'data/x': '',
      'src/a.test.ts': "fs.readFileSync('data/x');",
      'src/b.test.ts': "import './missing';",
      'src/c.test.ts': "import './a.test'; expect(1).toBeVisible();",
    });
    const createHash = jest.spyOn(
      jest.requireActual<typeof crypto>('node:crypto'),
      'createHash',
    );
    try {
      cache.createKeyer({ root, index: cache.buildFileIndex(root), env: {} });
      const setup = createHash.mock.calls.length;
      createHash.mockClear();
      const { free, needs } = usage.classify(root);
      expect(free).toEqual(['src/a.test.ts', 'src/b.test.ts']);
      expect([...needs]).toEqual([['src/c.test.ts', 'src/c.test.ts']]);
      expect(setup).toBeGreaterThan(0);
      expect(createHash).toHaveBeenCalledTimes(setup);
    } finally {
      createHash.mockRestore();
    }
  });

  it('keeps jest-dom for a test whose closure is refused, and says why', () => {
    const root = make({
      'data/x': '',
      'src/data.test.ts': "fs.readFileSync('data/x');",
      'src/env.test.ts': "import './env';",
      'src/env.ts': 'export const all = { ...process.env };',
      'src/plain.test.ts': 'expect(1).toBe(1);',
    });
    fs.symlinkSync('x', path.join(root, 'data/link'));
    const { free, needs } = usage.classify(root);
    expect(free).toEqual(['src/plain.test.ts']);
    expect([...needs]).toEqual([
      [
        'src/data.test.ts',
        '(unkeyable: symlink data/link inside a data domain)',
      ],
      [
        'src/env.test.ts',
        '(unkeyable: src/env.ts: uses process.env as a whole object)',
      ],
    ]);
  });

  it('treats a matcher that appears only in a comment-free string or name as a use (conservative)', () => {
    const root = make({
      'jest.setup.js': '',
      'src/g.test.ts':
        "it('g', () => { const toHaveClass = 1; expect(toHaveClass).toBe(1); });\n",
    });
    const { free, needs } = usage.classify(root);
    expect(free).toEqual([]);
    expect([...needs.keys()]).toEqual(['src/g.test.ts']);
  });
});

describe('jest-dom usage --check', () => {
  let root: string;
  let listFile: string;
  let store: string;

  const write = (relative: string, text: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const check = (listed: string[], prelude = '') => {
    const original = JSON.stringify(listed);
    fs.writeFileSync(listFile, original);
    const result = spawnSync(
      process.execPath,
      [
        '-e',
        prelude +
          'process.exitCode = require(process.argv[1]).run(["--check"], process.argv[2]);',
        path.join(ROOT, 'scripts/jest/jest-dom-usage.js'),
        root,
      ],
      {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, MEKSTATION_PARSE_STORE: store },
      },
    );
    expect(result.error).toBeUndefined();
    expect(fs.readFileSync(listFile, 'utf8')).toBe(original);
    return result;
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'jest-dom-check-'));
    store = fs.mkdtempSync(path.join(os.tmpdir(), 'jest-dom-store-'));
    listFile = path.join(root, 'config/jest/no-jest-dom-tests.json');
    write('jest.setup.js', "import '@testing-library/jest-dom';\n");
    write('config/jest/no-jest-dom-tests.json', '[]');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(store, { recursive: true, force: true });
  });

  it.each([
    'src/renamed.ts',
    'src/access.a11y.test.tsx',
    'e2e/browser.test.ts',
  ])(
    'fails when a listed file is no longer a unit-project test: %s',
    (file) => {
      write(file, 'expect(1).toBe(1);');
      const result = check([file]);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`${file}: not a unit-project test file`);
    },
  );

  it('fails when a listed test gains a matcher through its import closure', () => {
    write('src/plain.test.ts', "import './helper';");
    write('src/helper.ts', 'expect(1).toBe(1);');
    expect(check(['src/plain.test.ts']).status).toBe(0);
    write('src/helper.ts', 'expect(document.body).toBeVisible();');
    const result = check(['src/plain.test.ts']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'src/plain.test.ts: needs jest-dom (src/helper.ts)',
    );
  });

  it('reports every unsafe listed entry', () => {
    write('src/matcher.test.ts', 'expect(document.body).toBeVisible();');
    const result = check(['src/deleted.test.ts', 'src/matcher.test.ts']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'src/deleted.test.ts: file no longer exists',
    );
    expect(result.stderr).toContain('src/matcher.test.ts: needs jest-dom');
  });

  it('succeeds with an advisory for an unlisted free test', () => {
    write('src/plain.test.ts', 'expect(1).toBe(1);');
    const result = check([]);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.trim()).toBe(
      '1 unlisted test files could skip jest-dom (run --write)',
    );
  });

  // Without the parser the keyer keeps type-only edges and skips the extra
  // call-argument edges, so the closure differs in both directions and a
  // verdict from such a host is wrong (a trial worktree with no node_modules
  // once reported a false "needs jest-dom" here).
  it('refuses to classify when @swc/core does not load', () => {
    write('src/plain.test.ts', 'expect(1).toBe(1);');
    const blockSwc =
      "const M = require('node:module'); const load = M._load;" +
      "M._load = function (request, ...rest) { if (request === '@swc/core') throw new Error('binding missing'); return load.call(this, request, ...rest); };";
    const result = check(['src/plain.test.ts'], blockSwc);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(
      'cannot classify: @swc/core did not load (binding missing)',
    );
    expect(result.stdout).toBe('');
  });

  it('succeeds with count zero for a clean list', () => {
    write('src/plain.test.ts', 'expect(1).toBe(1);');
    write('src/matcher.test.ts', 'expect(document.body).toBeVisible();');
    const result = check(['src/plain.test.ts']);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.trim()).toBe(
      '0 unlisted test files could skip jest-dom (run --write)',
    );
  });

  describe('analyses kept between runs', () => {
    // Prints how many files the parser was given, besides run()'s own probe.
    const countParses =
      `const swc = require(${JSON.stringify(require.resolve('@swc/core'))});` +
      'const parse = swc.parseSync; let parsed = 0;' +
      'swc.parseSync = (text, ...rest) => { if (text) parsed += 1; return parse(text, ...rest); };' +
      "process.on('exit', () => console.log('parsed ' + parsed));";
    const helper = 'src/helper.ts';
    const typed = "import type { T } from './types';\n";

    beforeEach(() => {
      write('src/types.ts', 'export type T = 1; // toBeVisible\n');
      write(helper, `${typed}expect(1).toBe(1);`);
      write('src/plain.test.ts', `${typed}import './helper';`);
    });

    it('parses unchanged files once, and gives the same verdict', () => {
      const first = check(['src/plain.test.ts'], countParses);
      expect(first.stdout).toContain('parsed 2');
      const second = check(['src/plain.test.ts'], countParses);
      expect(second.stdout).toBe(first.stdout.replace('parsed 2', 'parsed 0'));
      expect([first.status, second.status]).toEqual([0, 0]);
      expect(second.stderr).toBe('');
    });

    it('judges a changed file by its text, though its size and time are the same', () => {
      write('src/other.ts', 'expect(document.body).toBeVisible();');
      write(helper, `${typed}import './types2';`);
      write('src/types2.ts', '');
      const file = path.join(root, helper);
      const { atime, mtime } = fs.statSync(file);
      expect(check(['src/plain.test.ts']).status).toBe(0);
      write(helper, `${typed}import './other' ;`);
      fs.utimesSync(file, atime, mtime);
      const result = check(['src/plain.test.ts'], countParses);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('needs jest-dom (src/other.ts)');
      expect(result.stdout).toContain('parsed 1');
    });

    it('does not lend an analysis to the same text in another folder', () => {
      const text = "fs.readFileSync(path.join(__dirname, 'x'));";
      write('src/a/same.test.ts', text);
      write('src/b/same.test.ts', text);
      fs.symlinkSync('same.test.ts', path.join(root, 'src/b/link'));
      for (let run = 0; run < 2; run += 1) {
        const result = check(['src/a/same.test.ts', 'src/b/same.test.ts']);
        expect(result.stderr.trim()).toBe(
          'src/b/same.test.ts: needs jest-dom ((unkeyable: symlink src/b/link inside a data domain))',
        );
      }
    });

    it('analyzes a file again when a folder it names appears', () => {
      write(
        'src/plain.test.ts',
        "fs.readFileSync('config/x'); fs.readFileSync('docs/x');",
      );
      expect(check(['src/plain.test.ts']).status).toBe(0);
      write('docs/x', '');
      fs.symlinkSync('x', path.join(root, 'docs/link'));
      const result = check(['src/plain.test.ts']);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('symlink docs/link inside a data domain');
    });
  });
});
