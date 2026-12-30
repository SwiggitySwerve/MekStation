import { GameSide } from '@/types/gameplay';

import {
  FACTION_PAINTS,
  paintColors,
  TEAM_PAINT,
} from '../../../miniatureAssets/paint';
import { miniaturePalette } from '../../../sprites/mechMiniatureProfiles';
import { MechPartMaterial as M } from '../../mechKitParts';
import { paintedPalette, sculptPalette } from '../../mechPalette';
import { tabletopChannels } from '../../tabletopColor';

const paint = (side: GameSide, wreck = false) => sculptPalette(side, wreck);
const brightness = (c: string) =>
  tabletopChannels(c).reduce((s, n) => s + n, 0) / 3;
it('keeps blue and orange distinct in deep enamel with readable trim, visor and metal', () => {
  const blue = paint(GameSide.Player),
    orange = paint(GameSide.Opponent);
  const [br, , bb] = tabletopChannels(blue[M.Armor]);
  const [or, , ob] = tabletopChannels(orange[M.Armor]);
  expect(bb - br).toBeGreaterThan(100);
  expect(or - ob).toBeGreaterThan(100);
  for (const side of [GameSide.Player, GameSide.Opponent]) {
    const live = paint(side);
    const team = miniaturePalette({
      side,
      isDestroyed: false,
    });
    expect(brightness(live[M.Armor])).toBeLessThan(
      brightness(team.accent) - 15,
    );
    expect(brightness(live[M.Trim])).toBeGreaterThan(
      brightness(live[M.Armor]) + 25,
    );
    expect(brightness(live[M.Frame])).toBeLessThan(
      brightness(live[M.Weapon]) - 15,
    );
    expect(brightness(live[M.Helmet])).toBeLessThan(220);
    expect(brightness(live[M.Eye])).toBeGreaterThan(200);
    expect(live).toBe(paint(side));
  }
});
it('keeps a trace of side hue on a legible grey wreck and extinguishes the eye and glint', () => {
  for (const side of [GameSide.Player, GameSide.Opponent]) {
    const wreck = paint(side, true);
    const [r, g, b] = tabletopChannels(wreck[M.Armor]);
    expect(Math.sign(b - r)).toBe(side === GameSide.Player ? 1 : -1);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(25);
    expect(brightness(wreck[M.Armor])).toBeGreaterThan(96);
    expect(brightness(wreck[M.Helmet])).toBeLessThan(155);
    expect(wreck[M.Eye]).toBe(wreck[M.Glint]);
    expect(brightness(wreck[M.Eye])).toBeLessThan(43);
  }
});

it.each(Object.values(GameSide))(
  'preserves %s team colors, hardware and wrecks',
  (side) => {
    const team = paint(side);
    const original = { ...team };
    const custom = {
      kind: 'custom',
      armor: '#000000',
      trim: '#ffffff',
    } as const;
    expect(paintedPalette(side, false, { kind: 'team' })).toBe(team);
    expect(paintedPalette(side, true, custom)).toBe(paint(side, true));
    const live = paintedPalette(side, false, custom);
    expect(live).toEqual({
      ...original,
      [M.Armor]: custom.armor,
      [M.Trim]: custom.trim,
    });
    expect(paintedPalette(side, false, { ...custom })).toBe(live);
    const changed = paintedPalette(side, false, { ...custom, trim: '#AB1234' });
    expect(changed).toEqual({ ...live, [M.Trim]: '#ab1234' });
    expect(live[M.Trim]).toBe(custom.trim);
    expect(team).toEqual(original);
    expect(paintedPalette(side, false, { ...custom, trim: '#abc' })).toBe(team);
    expect(
      paintedPalette(side, false, { kind: 'faction', code: 'unknown' }),
    ).toBe(team);
  },
);

it('uses each named pair exactly as shown on the swatches', () => {
  const codes = new Set(FACTION_PAINTS.map(({ code }) => code));
  expect(codes.size).toBe(FACTION_PAINTS.length);
  expect(paintColors(TEAM_PAINT)).toBeUndefined();
  for (const { code, armor, trim } of FACTION_PAINTS) {
    const choice = { kind: 'faction', code } as const;
    expect(armor).toMatch(/^#[0-9a-f]{6}$/);
    expect(trim).toMatch(/^#[0-9a-f]{6}$/);
    expect(armor).not.toBe(trim);
    expect(paintColors(choice)).toEqual({ armor, trim });
    const side = GameSide.Third;
    const live = paintedPalette(side, false, choice);
    expect(live).toEqual({ ...paint(side), [M.Armor]: armor, [M.Trim]: trim });
    expect(paintedPalette(side, true, choice)).toBe(paint(side, true));
    paintedPalette(GameSide.Player, false, choice);
    expect(paintedPalette(side, false, choice)).toBe(live);
  }
});
