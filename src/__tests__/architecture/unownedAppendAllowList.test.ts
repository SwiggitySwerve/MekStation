import { locateAll, srcPath } from '../../../scripts/lib/package-roots.cjs';
/**
 * The unowned-append test-file allow-list (A6) may only shrink, and every
 * entry names a real test file with a category and a reason.
 * @spec openspec/specs/game-session-management/spec.md
 */
import {
  UNOWNED_APPEND_ALLOWED_TEST_FILES,
  UNOWNED_APPEND_CATEGORY_CEILINGS,
  type UnownedAppendCategory,
} from './unownedAppendAllowList';

const entries = Object.entries(UNOWNED_APPEND_ALLOWED_TEST_FILES);

describe('unowned-append test-file allow-list', () => {
  it('holds exactly the ceiling per category (it only shrinks: lower the ceiling with each removal)', () => {
    const counts: Record<UnownedAppendCategory, number> = {
      'production-path': 0,
      'fixture-fold-equal': 0,
      'fixture-fold-diverges': 0,
    };
    for (const [, entry] of entries) counts[entry.category] += 1;
    expect(counts).toEqual(UNOWNED_APPEND_CATEGORY_CEILINGS);
    expect(entries).toHaveLength(60);
  });

  it('names existing test files, each with a reason', () => {
    const problems = entries.flatMap(([file, entry]) => [
      ...(srcPath(file).startsWith('src/') &&
      locateAll(process.cwd(), file).length > 0
        ? []
        : [`${file}: missing`]),
      ...(/\.test\.tsx?$/.test(file) ? [] : [`${file}: not a test file`]),
      ...(entry.reason.trim() ? [] : [`${file}: no reason`]),
    ]);
    expect(problems).toEqual([]);
  });
});
