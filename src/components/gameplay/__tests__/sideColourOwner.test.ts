import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Check the two regressions that still look right from the first seat:
// selecting paint by a raw side in a component or in a CSS selector.
const rawSelector = /\[data-side\s*=\s*['"]?(?:player|opponent)\b/;
const rawPaletteCall =
  /\b(?:sideColor|tabletopSideColor|sculptPalette|tokenSideBodyColor|landedAerospaceBodyColor)\(\s*\w+\.side\b/;
const rawPaint =
  /(?:\b(?:side|forceType)\s*[!=]==?\s*(?:GameSide\.(?:Player|Opponent)|['"](?:player|opponent)['"])|\b(?:isPlayer|isOpponent))\s*\?\s*['"][^'"]*(?:#[a-f0-9]{3,8}|blue|cyan|red|tactical-(?:allied|opposing)|(?:allied|opposing)-mark)/i;

function choosesPaint(source: string): boolean {
  return (
    rawSelector.test(source) ||
    rawPaint.test(source) ||
    rawPaletteCall.test(source)
  );
}

it('rejects independent choices of side colour and shape', () => {
  expect(
    choosesPaint(
      "unit.side === GameSide.Player ? 'text-tactical-allied' : 'text-tactical-opposing'",
    ),
  ).toBe(true);
  expect(
    choosesPaint("[data-side='opponent']::before { transform: rotate(45deg) }"),
  ).toBe(true);

  expect(choosesPaint('sculptPalette(token.side, destroyed)')).toBe(true);
  const offenders: string[] = [];
  for (const folder of [
    'gameplay',
    'multiplayer',
    'quickgame',
    'campaign/gm',
    'audit/replay',
    'replay-library',
    '../pages-modules/gameplay',
    '../pages-modules/multiplayer',
    '../pages/multiplayer',
  ]) {
    const root = join(__dirname, '../..', folder);
    for (const file of readdirSync(root, {
      recursive: true,
      encoding: 'utf8',
    })) {
      if (
        !/\.(?:tsx?|css)$/.test(file) ||
        /__tests__|\.test\.|sideLook\.ts$/.test(file)
      )
        continue;
      if (choosesPaint(readFileSync(join(root, file), 'utf8')))
        offenders.push(join(folder, file));
    }
  }
  expect(offenders).toEqual([]);
});
