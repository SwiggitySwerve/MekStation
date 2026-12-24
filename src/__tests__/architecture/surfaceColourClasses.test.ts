import fs from 'node:fs';
import path from 'node:path';

const SRC = path.join(process.cwd(), 'src');

/**
 * Tailwind drops a class whose colour token does not exist, so the element is
 * painted with no background at all (the campaign Command menu was see-through).
 */
describe('surface colour classes', () => {
  it('use only surface tokens that globals.css defines', () => {
    const css = fs.readFileSync(path.join(SRC, 'styles/globals.css'), 'utf8');
    const defined = new Set(
      Array.from(css.matchAll(/--color-(surface-[a-z-]+):/g), (m) => m[1]),
    );
    const unknown = fs
      .readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !file.includes('__tests__'))
      .flatMap((file) =>
        Array.from(
          fs
            .readFileSync(path.join(SRC, file), 'utf8')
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
