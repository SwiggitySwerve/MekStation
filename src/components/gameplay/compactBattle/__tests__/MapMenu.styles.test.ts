/** Every custom property the map menu reads is one the theme defines; a name
 * that is not defined leaves the declaration invalid and draws nothing. */
import fs from 'fs';
import path from 'path';
import postcss from 'postcss';

const read = (file: string): string =>
  fs.readFileSync(path.join(process.cwd(), file), 'utf8');

it('reads only theme properties that are defined', () => {
  const used = read(
    'src/components/gameplay/compactBattle/MapMenu.module.css',
  ).matchAll(/var\((--[a-z-]*tactical[a-z-]*)\)/g);
  const theme = read('src/styles/globals.css');
  const undefinedNames = new Set(
    Array.from(used, ([, name]) => name).filter(
      (name) => !theme.includes(`${name}:`),
    ),
  );

  expect(Array.from(undefinedNames)).toEqual([]);
});

it('keeps keyboard focus on the battle menu distinct from a gold order', () => {
  const css = read('src/components/gameplay/compactBattle/MapTools.module.css');
  const focus = css.match(
    /\.parents button\[data-testid='compact-menu'\]:focus-visible\s*\{([^}]+)\}/,
  )?.[1];
  expect(focus).toContain('outline: 2px solid currentColor');
  expect(focus).toContain('color: var(--tactical-text-strong)');
});

it('paints the full map targets and allows eight pixels between them on tall phones', () => {
  const tools = read(
    'src/components/gameplay/compactBattle/MapTools.module.css',
  );
  const battle = read(
    'src/components/gameplay/compactBattle/CompactBattle.module.css',
  );
  expect(tools).toMatch(
    /\.parents button,\s*\.spin button\s*\{\s*background-clip: border-box;/,
  );
  expect(tools).toContain('gap: var(--turn-gap, 4px)');
  expect(battle).toMatch(
    /@container battle [^{]*portrait[^{]*height >= 720px[^{]*\{[^}]*\.roundTools[^}]*--tool-step: 52px;/,
  );
  expect(battle).toMatch(/\.controls \.status strong\s*\{\s*font-size: 14px;/);
});

it('hints only at content that can still scroll below an open host invitation', () => {
  const battle = read(
    'src/components/gameplay/compactBattle/CompactBattle.module.css',
  );
  expect(battle).toContain("[data-testid='home-door-control'] details[open]");
  expect(battle).toContain(
    '@container invitation scroll-state(scrollable: bottom)',
  );
  // Keep the cue in the panel header, clear of the scrolled GM controls.
  const cue = battle.match(/\.body::after\s*\{([^}]+)\}/)?.[1];
  expect(cue).toContain('position: absolute;');
  expect(cue).toContain('top: 0;');
  expect(cue).toContain('right: 52px;');
  expect(battle).toMatch(/\.body::after\s*\{[^}]*pointer-events: none;/);
});

describe('phone Match Details dock', () => {
  const selectors: string[] = [];
  postcss
    .parse(
      read('src/components/gameplay/compactBattle/CompactBattle.module.css'),
    )
    .walkAtRules('container', (rule) => {
      if (
        rule.params !== 'battle (width < 480px) and (height >= 600px)' ||
        rule.parent?.type !== 'rule'
      )
        return;
      if (
        rule.nodes?.some(
          (node) =>
            node.type === 'decl' &&
            node.prop === 'position' &&
            node.value === 'relative',
        )
      ) {
        selectors.push(...rule.parent.selectors);
      }
    });

  it.each([
    ['host-gm', false, true],
    ['guest-player', false, true],
    ['host-gm', true, true],
    ['guest-player', true, false],
    ['local', false, false],
    ['local', true, false],
  ] as const)('for %s with finished=%s, dock=%s', (role, finished, dock) => {
    const battle = document.createElement('div');
    battle.className = 'battle';
    battle.toggleAttribute('data-finished', finished);
    battle.innerHTML = `<section class="panel" data-battle-panel="details">
      <aside><div data-viewer-role="${role}"></div></aside>
    </section>`;
    const panel = battle.querySelector('section')!;
    if (role !== 'local')
      panel.querySelector('aside')!.dataset.testid = 'networked-surface-side';
    expect(selectors.some((selector) => panel.matches(selector))).toBe(dock);
  });
});

it('paints the whole phone map target and spaces its rows and rotation pair', () => {
  const root = read(
    'src/components/gameplay/compactBattle/CompactBattle.module.css',
  );
  const css = read('src/components/gameplay/compactBattle/MapTools.module.css');
  const step = Number(root.match(/--map-step: (\d+)px/)?.[1]);
  const size = Number(css.match(/height: (\d+)px;\s+width: \1px;/)?.[1]);
  expect(size).toBeGreaterThanOrEqual(44);
  expect(step - size).toBeGreaterThanOrEqual(8);
  expect(css).toMatch(
    /\.lens button,\s+\.spin button,\s+\.parents button\s*\{\s*border-width: 0;/,
  );
  expect(css).toMatch(
    /\.spin \[data-testid='isometric-rotation-controls'\]\s*\{\s*gap: 8px;/,
  );
  expect(css.match(/gap: calc\(var\(--map-step\) - 44px\)/g)).toHaveLength(2);
  expect(root).toContain('var(--zoom-rows) * var(--map-step)');
  expect(root).toContain('--fullscreen-space: var(--map-step)');
  expect(root).toMatch(/\.opponentTurn\s*\{\s*white-space: nowrap;/);
  expect(css).toMatch(/var\(--tool-rows\) \*\s+var\(--map-step\)/);
});
