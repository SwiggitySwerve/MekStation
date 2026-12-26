/** Every custom property the map menu reads is one the theme defines; a name
 * that is not defined leaves the declaration invalid and draws nothing. */
import fs from 'fs';
import path from 'path';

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
