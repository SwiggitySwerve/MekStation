/** One grid places the map, the rails and every panel of the battle, and every
 * panel has one look. */
import fs from 'fs';
import path from 'path';
import postcss, { type Rule } from 'postcss';

const DIR = path.join(process.cwd(), 'src/components/gameplay/compactBattle');

const rules: { file: string; rule: Rule }[] = fs
  .readdirSync(DIR)
  .filter((file) => file.endsWith('.css'))
  .flatMap((file) => {
    const found: { file: string; rule: Rule }[] = [];
    postcss
      .parse(fs.readFileSync(path.join(DIR, file), 'utf8'))
      .walkRules((rule) => void found.push({ file, rule }));
    return found;
  });

/** The rules whose last part is the panel itself, and not something in it. */
const ofPanel = rules.filter(
  ({ file, rule }) =>
    rule.selectors.some((selector) =>
      /(^|[\s>])(?:\[data-battle-window\])?\.(panel|flyout)(\[[^\]]*\]|:[\w-]+(\((?:[^()]|\([^()]*\))*\))?)*$/.test(
        selector.replace(/\s+/g, ' '),
      ),
    ) && file !== 'MoveTools.module.css',
);

const declared = (props: RegExp) =>
  ofPanel.flatMap(({ file, rule }) =>
    rule.nodes.flatMap((node) =>
      node.type === 'decl' && props.test(node.prop)
        ? [`${file} ${rule.selector}: ${node}`]
        : [],
    ),
  );

it('keeps message actions at least 44px in both directions', () => {
  const sizes = rules
    .filter(
      ({ file, rule }) =>
        file === 'BattleWindow.module.css' &&
        rule.selectors.includes('.action'),
    )
    .flatMap(({ rule }) =>
      rule.nodes.flatMap((node) =>
        node.type === 'decl' && /^min-(width|height)$/.test(node.prop)
          ? [node.toString()]
          : [],
      ),
    );
  expect(sizes).toEqual(
    expect.arrayContaining(['min-width: 44px', 'min-height: 44px']),
  );
  expect(sizes.every((size) => Number.parseInt(size.split(':')[1]) >= 44)).toBe(
    true,
  );
});

it('finds the rules of the panels', () => {
  expect(ofPanel.length).toBeGreaterThan(15);
});

it('places every panel by an area of the frame, not by counted pixels', () => {
  expect(
    declared(/^(top|bottom|left|right|inset|transform|translate)$/),
  ).toEqual([]);
  const placement = declared(/^grid-/).join('\n');
  expect(placement).toContain(
    'grid-area: under-bar / rail-start / foot / rail-end',
  );
  expect(placement).toContain('grid-row-start: under-rails');
  expect(placement).toContain('grid-column: between-start / between-end');
});

it('counts the height of the rails once', () => {
  const counted = rules.flatMap(({ file, rule }) =>
    rule.nodes.flatMap((node) =>
      node.type === 'decl' &&
      node.value.includes('var(--tool-rows)') &&
      node.value.includes('var(--map-step)')
        ? [`${file} ${node.prop}`]
        : [],
    ),
  );
  expect(counted).toEqual(['CompactBattle.module.css --rail-height']);
});

it('gives every panel the glass of the buttons', () => {
  const grounds = declared(/^background/).map(
    (line) => line.split(/: background[\w-]*: /)[1],
  );
  // One place gives it, and the sheets of single panels only take it away.
  expect(declared(/^composes/)).toEqual([]);
  expect(
    rules
      .filter(({ rule }) => rule.selector === '.window')
      .map(({ rule }) => rule.toString())
      .join(),
  ).toContain("composes: frame glass focus from './BattleButton.module.css'");
  expect(new Set(grounds)).toEqual(new Set(['none']));
  expect(
    new Set(
      declared(/^border-radius/).map((line) => line.split('radius: ')[1]),
    ),
  ).toEqual(new Set(['0']));
});
