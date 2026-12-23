import { execFileSync } from 'node:child_process';
import * as path from 'node:path';

import { srcPath } from '../lib/package-roots.cjs';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const deferred = require('../../config/jest/deferred-tests') as {
  GROUPS: Record<string, { tests: RegExp[]; keepWhen: RegExp[] }>;
  deferredGroups: (changed: string[]) => string[];
  deferredMatcher: (value?: string) => (file: string) => boolean;
  deferredPatterns: (value?: string) => string[];
};

const root = path.resolve(__dirname, '../..');
const testFiles = execFileSync('git', ['ls-files', '*.test.ts', '*.test.tsx'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean);

describe('test groups a pull request leaves to main', () => {
  it('defers nothing without a value, as on main and in the daily run', () => {
    expect(testFiles.filter(deferred.deferredMatcher(''))).toEqual([]);
    expect(deferred.deferredPatterns(undefined)).toEqual([]);
  });

  it('defers every group for an engine change and keeps the engine tests', () => {
    const groups = deferred.deferredGroups([
      'packages/engine/src/utils/gameplay/toHit/calculate.ts',
    ]);
    expect(groups).toEqual(Object.keys(deferred.GROUPS));
    const cut = testFiles.filter(deferred.deferredMatcher(groups.join(',')));
    expect(
      cut.filter((file) =>
        /^src\/(engine|simulation|lib|stores|types|utils)\//.test(
          srcPath(file),
        ),
      ),
    ).toEqual([]);
  });

  it.each([
    'jest.setup.js',
    'config/jest/lazy-swc-transform.js',
    'package.json',
  ])('defers nothing when %s changes', (file) => {
    expect(deferred.deferredGroups([file])).toEqual([]);
  });

  it('keeps the tooling tests that check product source', () => {
    const isDeferred = deferred.deferredMatcher('all');
    expect(
      isDeferred('scripts/__tests__/server-runtime-graph-guard.test.ts'),
    ).toBe(false);
    expect(isDeferred('scripts/__tests__/check-domain-ownership.test.ts')).toBe(
      false,
    );
    expect(isDeferred('scripts/__tests__/lint-units.test.ts')).toBe(true);
  });

  it.each(Object.entries(deferred.GROUPS))(
    'brings %s back when one of its tests changes',
    (name, { tests }) => {
      const own = testFiles.find((file) =>
        tests.some((p) => p.test(srcPath(file))),
      );
      expect(own).toBeDefined();
      expect(deferred.deferredGroups([own!])).not.toContain(name);
    },
  );

  it('matches the same files as Jest ignore patterns and as repo paths', () => {
    const patterns = deferred
      .deferredPatterns('all')
      .map((p) => new RegExp(p.replace('<rootDir>', '/repo')));
    const isDeferred = deferred.deferredMatcher('all');
    expect(
      testFiles.filter((f) => patterns.some((p) => p.test(`/repo/${f}`))),
    ).toEqual(testFiles.filter(isDeferred));
  });

  it('refuses a group it does not know', () => {
    expect(() => deferred.deferredMatcher('modles')).toThrow('modles');
  });
});
