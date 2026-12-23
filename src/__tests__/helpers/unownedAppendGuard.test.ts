import { isAllowListedTestFile } from './unownedAppendGuard';

describe('unowned-append allow-list matching', () => {
  const entry = 'src/engine/__tests__/Example.test.ts';

  it.each([`/repo/${entry}`, `C:\\repo\\${entry.split('/').join('\\')}`])(
    'matches %s by its repo-relative path',
    (testPath) => {
      expect(isAllowListedTestFile(testPath, [entry])).toBe(true);
    },
  );

  it('does not match a file whose name only ends the same way', () => {
    expect(
      isAllowListedTestFile('/repo/src/engine/__tests__/MyExample.test.ts', [
        'Example.test.ts',
      ]),
    ).toBe(false);
  });
});
