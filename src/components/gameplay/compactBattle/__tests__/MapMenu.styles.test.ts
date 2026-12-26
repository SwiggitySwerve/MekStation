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
