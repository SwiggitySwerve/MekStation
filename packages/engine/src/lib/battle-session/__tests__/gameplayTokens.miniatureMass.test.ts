/**
 * The live map passes each session unit's type and tonnage to the token
 * adapter, so a light 'Mech miniature is not drawn at the default medium
 * size. Fogged contacts still carry no size.
 */

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { fogViewOf } from '@/testing/fogViewOf';
import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, type IGameState, type IHexGrid } from '@/types/gameplay';

import { buildTokens, weightOf } from './gameplayTokens.test-helpers';

const build = (grid: IHexGrid, fogView?: IGameState['fogView']) =>
  buildTokens(grid, {
    id: 'miniature-mass',
    wolverineTonnage: 55,
    waspTonnage: 20,
    fogView,
  });

describe('buildGameplayTokens miniature weight', () => {
  it('sizes visible mechs from the session unit tonnage', () => {
    const tokens = build(createMinimalGrid(4));
    expect(weightOf(tokens, 'wolverine')).toBe(WeightClass.MEDIUM);
    expect(weightOf(tokens, 'wasp')).toBe(WeightClass.LIGHT);
  });

  it('gives a fogged contact no size', () => {
    const tokens = build(
      createMinimalGrid(4),
      fogViewOf({
        wasp: {
          seen: false,
          lastKnown: { position: { q: 3, r: 0 }, facing: Facing.South },
        },
      }),
    );
    const wasp = tokens.find((token) => token.unitId === 'wasp');
    expect(wasp?.fogStatus).toBe('lastKnown');
    expect(wasp).not.toHaveProperty('weightClass');
    expect(weightOf(tokens, 'wolverine')).toBe(WeightClass.MEDIUM);
  });
});
