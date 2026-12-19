/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { GameSide } from '@/types/gameplay';

import { miniaturePalette } from '../../../sprites/mechMiniatureProfiles';
import { MechPartMaterial as M } from '../../mechKitParts';
import { sculptPalette } from '../../mechPalette';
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
      hasTintOverride: false,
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
