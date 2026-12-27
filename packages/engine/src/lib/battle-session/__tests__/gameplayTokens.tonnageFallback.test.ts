/**
 * The token builder accepts a display-only tonnage fallback for session units
 * that omit tonnage. The session's own tonnage wins, the fallback never
 * reaches a unit outside the session roster, and fogged contacts still carry
 * no size.
 */

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { fogViewOf } from '@/testing/fogViewOf';
import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, type IGameState, type IHexGrid } from '@/types/gameplay';

import { buildTokens, weightOf } from './gameplayTokens.test-helpers';

const build = (
  grid: IHexGrid,
  tonnageFallbackByUnitId: Readonly<Record<string, number>>,
  waspTonnage?: number,
  fogView?: IGameState['fogView'],
) =>
  buildTokens(grid, {
    id: 'tonnage-fallback',
    stray: true,
    tonnageFallbackByUnitId,
    waspTonnage,
    fogView,
  });

const FALLBACK = { wolverine: 55, wasp: 20, stray: 100 } as const;

describe('buildGameplayTokens tonnage fallback', () => {
  it('sizes session units that omit tonnage from the fallback', () => {
    const tokens = build(createMinimalGrid(4), FALLBACK);
    expect(weightOf(tokens, 'wolverine')).toBe(WeightClass.MEDIUM);
    expect(weightOf(tokens, 'wasp')).toBe(WeightClass.LIGHT);
  });

  it('keeps the session tonnage over the fallback', () => {
    const tokens = build(createMinimalGrid(4), FALLBACK, 70);
    expect(weightOf(tokens, 'wasp')).toBe(WeightClass.HEAVY);
  });

  it('gives no fallback to a unit outside the session roster', () => {
    const tokens = build(createMinimalGrid(4), FALLBACK);
    expect(weightOf(tokens, 'stray')).toBeUndefined();
  });

  it('gives a fogged contact no size from the fallback', () => {
    const fogView = fogViewOf({
      wasp: {
        seen: false,
        lastKnown: { position: { q: 3, r: 0 }, facing: Facing.South },
      },
    });
    const tokens = build(createMinimalGrid(4), FALLBACK, undefined, fogView);
    const wasp = tokens.find((token) => token.unitId === 'wasp');
    expect(wasp?.fogStatus).toBe('lastKnown');
    expect(wasp).not.toHaveProperty('weightClass');
    expect(weightOf(tokens, 'wolverine')).toBe(WeightClass.MEDIUM);
  });
});
