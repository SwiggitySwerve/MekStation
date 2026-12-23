/** config/jest/lazy-swc-transform.js defers imports only in non-test files. */
const { createTransformer } =
  require('../../config/jest/lazy-swc-transform.js') as {
    createTransformer: (options: object) => {
      process: (
        source: string,
        file: string,
        options: object,
      ) => { code: string };
      getCacheKey: (source: string, file: string, options: object) => string;
    };
  };

const transformer = createTransformer({
  jsc: { parser: { syntax: 'typescript', tsx: true }, target: 'es2022' },
  module: { type: 'commonjs' },
});
const JEST = { supportsStaticESM: false, config: {}, configString: '{}' };
const SOURCE = [
  "import './effect';",
  "import { value } from './value';",
  "import * as all from '@/all';",
  "export { passed } from './passed';",
  'export const read = () => [value, all.item];',
].join('\n');

/** Load the output as `file`, recording the order its modules are required in. */
function load(file: string) {
  const { code } = transformer.process(SOURCE, file, JEST);
  const loaded: string[] = [];
  const modules: Record<string, object> = {
    './effect': {},
    './value': { __esModule: true, value: 1 },
    '@/all': { __esModule: true, item: 2 },
    './passed': { __esModule: true, passed: 3 },
  };
  const exports: { read?: () => number[]; passed?: number } = {};
  new Function('exports', 'require', code)(exports, (name: string) => {
    loaded.push(name);
    return modules[name];
  });
  return { exports, loaded };
}

it('evaluates a product module import on first use, side effects at once', () => {
  const { exports, loaded } = load('/repo/src/feature/owner.ts');
  expect(loaded).toEqual(['./effect']);
  expect(exports.read?.()).toEqual([1, 2]);
  expect(exports.passed).toBe(3);
  exports.read?.();
  expect(loaded).toEqual(['./effect', './value', '@/all', './passed']);
});

it.each([
  '/repo/src/feature/__tests__/owner.test.ts',
  '/repo/src/feature/__tests__/fixture.ts',
  '/repo/src/feature/owner.spec.tsx',
  '/repo/src/feature/owner.test-helpers.ts',
  '/repo/jest.setup.js',
])('keeps every import of %s eager and in order', (file) => {
  expect(load(file).loaded).toEqual([
    './effect',
    './value',
    '@/all',
    './passed',
  ]);
});

it('never shares a cached transform between the two forms', () => {
  const [product, test] = ['owner.ts', 'owner.test.ts'].map((file) =>
    transformer.getCacheKey(SOURCE, `/repo/src/${file}`, JEST),
  );
  expect(product).not.toBe(test);
});
