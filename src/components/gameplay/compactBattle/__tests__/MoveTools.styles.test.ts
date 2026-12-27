import fs from 'fs';
import path from 'path';
import postcss from 'postcss';

const css = postcss.parse(
  fs.readFileSync(
    path.join(
      process.cwd(),
      'src/components/gameplay/compactBattle/MoveTools.module.css',
    ),
    'utf8',
  ),
);

/** The value a selector sets, inside a container query or outside of any. */
function value(selector: string, prop: string, query = ''): string | undefined {
  let found: string | undefined;
  css.walkRules((rule) => {
    const parent = rule.parent;
    const params = parent?.type === 'atrule' ? String(parent.params) : '';
    if (
      params !== query ||
      !rule.selectors.some(
        (own) =>
          own.replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')') ===
          selector,
      )
    )
      return;
    rule.walkDecls(prop, (decl) => {
      found = decl.value;
    });
  });
  return found;
}

it('sets Pass apart from Hold in the row and in the phone column', () => {
  const pass =
    ".strip[data-battle-panel] > div > div:has(> [aria-label='Pass Activation'])";
  expect(value(pass, 'margin-inline-start')).toBe('8px');
  const portrait = 'battle (orientation:portrait)';
  expect(value(pass, 'margin-inline-start', portrait)).toBe('0');
  // The touch pitch already leaves 8px.
  expect(value(pass, 'margin-block-end', portrait)).toBe(
    'calc(52px - var(--tool-step))',
  );
});

it('names Hold, Pass and More at 12px inside their 44px circles', () => {
  const words =
    "section.strip[data-battle-panel='orders'] :is(button:not([data-budget-mode]) > [data-button-word], [data-commit-name]:has([data-long-name]))";
  expect(value(words, 'font-size')).toBe('12px');
  for (const button of [
    ".strip [aria-label='Pass Activation']",
    ".strip [data-testid='movement-lock-in-btn']",
  ]) {
    expect(value(button, 'width')).toBe('44px');
    expect(value(button, 'height')).toBe('44px');
  }
});

it('fills the whole 44px circle of Pass and More', () => {
  expect(value(".strip [aria-label='Pass Activation']", 'border')).toBe('0');
});
