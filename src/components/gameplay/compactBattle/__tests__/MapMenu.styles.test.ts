/** Every custom property the map menu reads is one the theme defines; a name
 * that is not defined leaves the declaration invalid and draws nothing. */
import fs from 'fs';
import path from 'path';
import postcss from 'postcss';

const read = (file: string): string =>
  fs.readFileSync(path.join(process.cwd(), file), 'utf8');

/** What the shared button sheet sets on `selector`, outside any query. */
function sharedLook(selector: string): string {
  const found: string[] = [];
  postcss
    .parse(
      read('src/components/gameplay/compactBattle/BattleButton.module.css'),
    )
    .walkRules((rule) => {
      if (rule.parent?.type === 'root' && rule.selectors.includes(selector))
        rule.walkDecls((decl) => void found.push(`${decl};`));
    });
  return found.join('\n');
}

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
  const css = read('src/components/gameplay/compactBattle/TurnBar.module.css');
  const focus = css.match(
    /\.menuTrigger button:focus-visible\s*\{([^}]+)\}/,
  )?.[1];
  expect(focus).toContain('color: var(--tactical-text-strong)');
  // The frame is the open state's size, not the taller 44px tap.
  const frame = css.match(
    /\.menuTrigger button:focus-visible::after\s*\{([^}]+)\}/,
  )?.[1];
  expect(frame).toContain('outline: 2px solid currentColor');
  expect(frame).toContain('height: var(--round-face, 28px)');
});

it('draws the open rim inside the round bar while the tap is still 44px', () => {
  const css = read('src/components/gameplay/compactBattle/TurnBar.module.css');
  const rim = css.match(
    /\.turnRow button:is\([^)]*aria-expanded[^)]*\)::after\s*\{([^}]+)\}/,
  )?.[1];
  expect(rim).toContain('height: var(--round-face, 28px)');
  expect(rim).toContain('box-shadow: var(--selected-rim)');
  expect(rim).toContain('pointer-events: none');
  expect(css).toMatch(/\.turnRow\s*\{[^}]*--round-face: 44px;/);
});

it('uses the shared open rim on both map rails and the standalone strip', () => {
  const tools = read(
    'src/components/gameplay/compactBattle/MapTools.module.css',
  );
  const desktop = read(
    'src/components/gameplay/HexMapDisplay/HexMapDisplay.desktopControls.module.css',
  );
  // Replay can render the strip without an enclosing battle. The strip
  // itself must compose the frame that provides the rim.
  expect(desktop).toMatch(/\.strip\s*\{[^}]*composes: window from/);
  expect(
    read('src/components/gameplay/compactBattle/BattleWindow.module.css'),
  ).toMatch(/\.window\s*\{[^}]*composes: frame\b/);
  expect(sharedLook('.frame')).toContain('--selected-rim:');
  for (const [css, selector] of [
    [tools, '.parents'],
    [tools, '.lens'],
    [desktop, '.strip'],
  ]) {
    const composed: string[] = [];
    postcss.parse(css).walkRules((rule) => {
      if (rule.selector === selector)
        rule.walkDecls('composes', (decl) => void composed.push(decl.value));
    });
    expect(composed.join(' ')).toMatch(
      /\bmarksOpen\b.*BattleButton\.module\.css/,
    );
  }
  for (const css of [tools, desktop]) {
    postcss.parse(css).walkRules((rule) => {
      if (
        /aria-pressed|aria-expanded|data-control-tone|:active|:focus-visible/.test(
          rule.selector,
        )
      )
        expect(rule.toString()).not.toContain('--tactical-primary');
    });
  }
});

it('paints the full map targets and allows eight pixels between them on tall phones', () => {
  const tools = read(
    'src/components/gameplay/compactBattle/MapTools.module.css',
  );
  const battle = read(
    'src/components/gameplay/compactBattle/CompactBattle.module.css',
  );
  const turnBar = read(
    'src/components/gameplay/compactBattle/TurnBar.module.css',
  );
  // No border to leave unpainted: the rim is drawn inside the button.
  const glass = sharedLook('.buttons button');
  expect(glass).toContain('border: 0;');
  expect(glass).toContain('background: var(--tool-glass);');
  expect(glass).not.toContain('background-clip');
  expect(tools).not.toContain('background-clip');
  expect(tools).toContain('gap: var(--turn-gap, 4px)');
  expect(battle).toMatch(
    /@container battle [^{]*portrait[^{]*height >= 720px[^{]*\{[^}]*\.roundTools[^}]*--tool-step: 52px;/,
  );
  // One flat line at every size, with one text size on it.
  expect(turnBar).toMatch(/\.turnRow\s*\{[^}]*grid-template-rows: 28px;/);
  // The result of a finished battle is a heading, not a line of the bar.
  const lines = turnBar.replace(
    /\.battle\[data-finished\] \.controls \.status strong\s*\{[^}]*\}/,
    '',
  );
  expect(new Set(lines.match(/font-size: [^;]+;/g))).toEqual(
    new Set(['font-size: 12px;']),
  );
  expect(turnBar).not.toMatch(/phoneBar|data-phone-battle/);
});

it('gives the tools in the phone menu the glass of the other map tools', () => {
  const tools = read(
    'src/components/gameplay/compactBattle/MapTools.module.css',
  );
  expect(tools).toMatch(
    /\.phoneTools\s*\{\s*composes: buttons from '\.\/BattleButton\.module\.css';/,
  );
  // No corner of their own: every map tool has the corner of the one button.
  const corners = tools.match(/border-radius: \d+px;/g) ?? [];
  expect(corners).not.toContain('border-radius: 5px;');
});

it('uses the shared rim beside overflowing details without an arrow in the heading', () => {
  const css = read(
    'src/components/gameplay/compactBattle/BattlePanels.module.css',
  );
  expect(css).toContain(
    "[data-battle-panel='details'] > [data-wheel-rim][data-scrolling] + .body",
  );
  expect(css).toMatch(
    /\[data-scrolling\] \+ \.body\s*\{[^}]*scrollbar-width: none;[^}]*padding-right: 8px;/,
  );
  expect(css).not.toContain('.body::after');
});

it('floats Match Details over the same map for every hosted role', () => {
  const css = postcss.parse(
    read('src/components/gameplay/compactBattle/BattlePanels.module.css'),
  );
  const limits: string[] = [];
  css.walkRules((rule) => {
    if (!rule.selector.includes("[data-battle-panel='details']")) return;
    expect(rule.selector).not.toContain('data-viewer-role');
    if (rule.selector.includes('[data-phone-battle]'))
      rule.walkDecls('max-height', (decl) => {
        limits.push(decl.value.replace(/\s+/g, ''));
      });
  });
  expect(limits).toContain(
    'calc(min(100%,clamp(90px,round(down,var(--details-height,22cqmax),45px),225px))-var(--row-trim,0px))',
  );
});

it('keeps the same finished board layout when a different seat opens Match Details', () => {
  const css = postcss.parse(
    read('src/components/gameplay/compactBattle/FinishedBattle.module.css'),
  );
  css.walkRules((rule) => {
    expect(rule.selector).not.toContain('data-viewer-role');
  });
});

it('uses the same whole action rows before and after the result', () => {
  const css = read(
    'src/components/gameplay/compactBattle/FinishedBattle.module.css',
  );
  const panels = read(
    'src/components/gameplay/compactBattle/BattlePanels.module.css',
  );
  expect(css).not.toMatch(
    /\[data-battle-panel='details'\][^{]*\{[^}]*max-height:/,
  );
  const heading = 44 + 1;
  const action = 44 + 1;
  expect(panels).toContain(
    `clamp(${heading + action}px, round(down, var(--details-height, 22cqmax), ${action}px), ${heading + 4 * action}px)`,
  );
  // With the shot count and inbox on a short phone, add the second row
  // later. The heading and controls still use the same 45px step.
  expect(panels).toMatch(
    /@container battle \(width < 360px\) or \(height < 360px\)\s*\{\s*\.battle\[data-finished\]\[data-phone-battle\]\s*> \.panel\[data-battle-panel='details'\]\s*\{[^}]*--details-height: 18cqmax;/,
  );
});

it('keeps disabled confirmation checks neutral across battle buttons', () => {
  const buttons = read(
    'src/components/gameplay/compactBattle/BattleButton.module.css',
  );
  expect(buttons).toMatch(
    /button:disabled:has\(\[data-icon-name='check'\]\)\s*\{[^}]*filter: grayscale\(1\);/,
  );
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
  // At every size, so also on touch.
  expect(css).toMatch(
    /\.lens > button,\s+\.parents > button,\s+\.spin button\s*\{\s*border: 0;/,
  );
  expect(css).not.toMatch(/border-width: [^0]/);
  expect(css).toMatch(
    /\.spin \[data-testid='isometric-rotation-controls'\]\s*\{\s*gap: 8px;/,
  );
  expect(css.match(/gap: calc\(var\(--map-step\) - 44px\)/g)).toHaveLength(2);
  expect(root).toContain('var(--zoom-rows) * var(--map-step)');
  expect(root).toContain('--fullscreen-space: var(--map-step)');
  expect(
    read('src/components/gameplay/compactBattle/TurnBar.module.css'),
  ).toMatch(/\.opponentTurn\s*\{\s*white-space: nowrap;/);
  // The one place that counts the height of the rails.
  expect(root).toMatch(/var\(--tool-rows\) \*\s+var\(--map-step\)/);
  expect(css).not.toContain('--tool-rows');
});
