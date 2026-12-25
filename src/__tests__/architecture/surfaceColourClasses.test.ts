import fs from 'node:fs';
import path from 'node:path';

import { locateAll } from '../../../scripts/lib/package-roots.cjs';

const ROOT = process.cwd();

/**
 * Tailwind drops a class whose colour token does not exist, so the element is
 * painted with no background at all (the campaign Command menu was see-through).
 */
describe('surface colour classes', () => {
  it('use only surface tokens that globals.css defines', () => {
    const css = fs.readFileSync(
      path.join(ROOT, 'src/styles/globals.css'),
      'utf8',
    );
    const defined = new Set(
      Array.from(css.matchAll(/--color-(surface-[a-z-]+):/g), (m) => m[1]),
    );
    // Every source root: the app's src and each package's.
    const files = locateAll(ROOT, 'src').flatMap((root) =>
      fs
        .readdirSync(path.join(ROOT, root), {
          recursive: true,
          encoding: 'utf8',
        })
        .filter((file) => /\.tsx?$/.test(file) && !file.includes('__tests__'))
        .map((file) => path.posix.join(root, file)),
    );
    const unknown = files.flatMap((file) =>
      Array.from(
        fs
          .readFileSync(path.join(ROOT, file), 'utf8')
          .matchAll(/\bbg-((?:surface|background|content)-[a-z-]+)/g),
        (m) => m[1],
      )
        .filter((token) => !defined.has(token))
        .map((token) => `${file}: bg-${token}`),
    );
    expect(defined.size).toBeGreaterThan(0);
    expect(unknown).toEqual([]);
  });
});
