import fs from 'fs';
import path from 'path';
import postcss from 'postcss';

const read = (file: string) =>
  postcss.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'src/components/gameplay/compactBattle', file),
      'utf8',
    ),
  );
const css = read('MoveTools.module.css');
const corner = read('OrderCorner.module.css');
/** The look `.strip` takes over from the shared button. */
const shared = read('BattleButton.module.css');

/** The value a selector sets, inside a container query or outside of any. */
function value(
  selector: string,
  prop: string,
  query = '',
  sheet = css,
): string | undefined {
  let found: string | undefined;
  sheet.walkRules((rule) => {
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

const portrait = 'battle (orientation: portrait)';
const areas = (query = '') =>
  value('.corner', 'grid-template', query, corner)!
    .match(/'[^']*'/g)!
    .map((row) => row.slice(1, -1).split(' '));

it('puts every order button in the one grid', () => {
  for (const button of [
    '.review',
    '.risk',
    '.facing',
    '.takeBack',
    '.passTurn',
    '.opener',
    '.advance',
    '.commitSlot',
  ]) {
    const area = value(button, 'grid-area', '', corner)!;
    expect(areas().flat()).toContain(area);
    expect(areas(portrait).flat()).toContain(area);
    expect(value(button, 'position', '', corner)).not.toBe('absolute');
  }
});

it('keeps the Heat action on glass while a correction owns the primary action', () => {
  const heat =
    ".battle[data-correcting] .advance:has([data-icon-name='flame'])";
  expect(value('.advance', 'background', '', corner)).toBe(
    'var(--tactical-primary)',
  );
  expect(value(heat, 'background', '', corner)).toBe('none');
  expect(
    value(
      ".frame[data-correcting] [data-testid='sp-advance-phase-button']:has([data-icon-name='flame'])",
      'background',
      '',
      shared,
    ),
  ).toBe('var(--tool-glass)');
  expect(value(heat + ' button', 'color', '', corner)).toBe(
    'var(--tactical-text-strong)',
  );
});

it('keeps Undo in the bottom row beside the main order, away from the pad', () => {
  for (const grid of [areas(), areas(portrait)]) {
    const last = grid.at(-1)!;
    expect(last).toContain('undo');
    expect(last.at(-1)).toBe('main');
    for (const row of grid.slice(0, -1)) expect(row).not.toContain('undo');
  }
});

it('counts no rows or columns for the place of a button', () => {
  for (const file of [
    'OrderCorner.module.css',
    'MoveTools.module.css',
    'CompactBattle.module.css',
  ])
    read(file).walkDecls((decl) =>
      expect(decl.toString()).not.toMatch(
        /--(order-rows|pad-space|pad-rise|pass-space)/,
      ),
    );
});

it('sets Pass apart from Hold in the row and in the column', () => {
  expect(value('.passTurn', 'margin-inline-end', '', corner)).toBe('8px');
  expect(
    value(
      '.corner[data-moving] > .passTurn',
      'margin-block-start',
      portrait,
      corner,
    ),
  ).toBe('8px');
});

it('leaves the last row and wide speed line in place before a draft', () => {
  const reserved = '.corner[data-settled]:not([data-wide])';
  expect(value(reserved, '--commit-row', '', corner)).toBe(
    'minmax(var(--tool-step), auto)',
  );
  expect(value('.corner', 'grid-template', portrait, corner)).toContain(
    "'undo main' var(--commit-row, auto)",
  );
  expect(
    value(
      '[data-wide] > .strip',
      'min-height',
      'battle (orientation: landscape)',
    ),
  ).toBe('calc(44px + var(--tool-step))');
});

it('keeps Undo and Lock In available when a phone panel replaces the pad', () => {
  const style = document.createElement('style');
  corner.walkRules((rule) => {
    if (rule.selector.includes('[data-away]')) style.append(rule.toString());
  });
  const frame = document.createElement('div');
  frame.className = 'corner';
  frame.innerHTML = `
    <button class="takeBack"></button>
    <div class="commitSlot"><button></button></div>
    <div class="facing"><button></button></div>
    <button class="opener"></button>`;
  document.body.append(style, frame);
  try {
    const visibility = () =>
      Array.from(
        frame.querySelectorAll('button'),
        (button) => getComputedStyle(button).visibility,
      );
    frame.dataset.away = 'true';
    expect(visibility()).toEqual(['visible', 'visible', 'hidden', 'hidden']);
    delete frame.dataset.away;
    expect(visibility()).toEqual(Array(4).fill('visible'));
  } finally {
    frame.remove();
    style.remove();
  }
});

it('gives each order a whole 44px square to touch', () => {
  for (const button of [
    '.corner > :is(.opener, .takeBack)',
    // Beside the unit on a wide board, in the corner on a phone.
    ':is(.corner, .row) .risk',
    '.passTurn button',
    '.commitSlot button',
    '.advance button',
  ]) {
    expect(value(button, 'width', '', corner)).toBe('44px');
    expect(value(button, 'height', '', corner)).toBe('44px');
  }
});

it('gives the words of a wait their own width, on a wide board as well', () => {
  const bar = read('TurnBar.module.css');
  const wait = '.controls .turnRow .waiting button';
  expect(value(wait, 'max-width', '', bar)).toBe('100%');
  expect(value(wait, 'white-space', '', bar)).toBe('nowrap');
  expect(value(wait, 'opacity', '', bar)).toBe('1');
});

it('centers the shared turn marker without drawing a second one on the button', () => {
  const bar = read('TurnBar.module.css');
  expect(value('.waiting button::after', 'content', '', bar)).toBeUndefined();
  expect(value('.waiting[data-side]', 'align-items', '', bar)).toBe('center');
  expect(value('.waiting[data-side]', 'grid-template-columns', '', bar)).toBe(
    'auto minmax(0, 1fr)',
  );
});

it('stands each posture order on the map as its own square of glass', () => {
  expect(value('.strip', 'composes')).toBe(
    "moveOrders from './BattleButton.module.css'",
  );
  const posture = '.moveOrders [data-posture-action]';
  expect(value(posture, 'background', '', shared)).toBe('var(--tool-glass)');
  expect(value(posture, 'border', '', shared)).toBe('0');
  // No panel stands behind them.
  expect(value('.strip', 'background')).toBeUndefined();
  expect(
    value(".strip [data-testid='movement-posture-palette']", 'background'),
  ).toBe('none');
});
