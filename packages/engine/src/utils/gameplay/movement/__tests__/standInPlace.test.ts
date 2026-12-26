import { MovementType, type IUnitGameState } from '@/types/gameplay';

import { standInPlaceOrder } from '../standInPlace';

const MECH = {
  walkMP: 5,
  runMP: 8,
  jumpMP: 0,
  movementHeatProfile: 'mek',
} as const;

/** A 'Mech that fell once this turn after spending 2 MP. */
const fallen = (heat: number) =>
  ({
    heat,
    prone: true,
    movingOnAfterFall: { mpSpent: 2, hexesMoved: 0 },
  }) as unknown as IUnitGameState;

it.each([
  [0, MovementType.Walk, 1],
  // 10 heat leaves 3 walk MP, and a second stand makes 4.
  [10, MovementType.Run, 2],
])(
  'at %i heat, a second stand counts as a %s',
  (heat, movementType, heatGenerated) => {
    expect(standInPlaceOrder(fallen(heat), MECH, false)).toMatchObject({
      mpUsed: 4,
      movementType,
      heatGenerated,
    });
  },
);
