/**
 * The battle holds the whole map, some 23,500 elements. A `:has()` on it is
 * checked again at each change of the map, and so is one, in any sheet the
 * page is served, whose last part matches every element.
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import postcss from 'postcss';

const SRC = join(process.cwd(), 'src');

const selectors = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.css'))
  .flatMap((file) => {
    const found: { file: string; selector: string }[] = [];
    postcss
      .parse(readFileSync(join(SRC, file), 'utf8'))
      .walkRules(({ selectors: list }) => {
        for (const selector of list)
          if (selector.includes(':has('))
            found.push({ file, selector: selector.replace(/\s+/g, ' ') });
      });
    return found;
  });

/** The selector without what stands in brackets of any kind. */
function outline(selector: string): string {
  let text = selector;
  for (let before = ''; before !== text; ) {
    before = text;
    text = text.replace(/\([^()]*\)/g, '');
  }
  return text;
}

it('reads the rules it guards', () => {
  expect(selectors.length).toBeGreaterThan(50);
});

it('asks nothing of everything inside the battle', () => {
  expect(
    selectors.filter(({ selector }) =>
      /\.(battle|field)(\[[^\]]*\])*:has\(/.test(selector),
    ),
  ).toEqual([]);
});

it('ends no :has() rule in a part that matches any element', () => {
  expect(
    selectors.filter(({ selector }) =>
      /(^|[\s>+~])(\*|:not)$/.test(outline(selector)),
    ),
  ).toEqual([]);
});
