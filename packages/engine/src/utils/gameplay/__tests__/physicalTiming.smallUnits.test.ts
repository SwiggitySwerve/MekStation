/** Infantry and ProtoMechs make no charge and no Death From Above. */
import { MovementType, type IUnitGameState } from '@/types/gameplay';

import { movementAttack } from '../physicalTiming';

const moved = (kind: string | undefined, movementThisTurn: MovementType) =>
  movementAttack({
    movementThisTurn,
    hexesMovedThisTurn: 3,
    ...(kind && {
      combatState: { kind } as IUnitGameState['combatState'],
    }),
  });

// Infantry.java:396-403, ProtoMek.java:1024-1031.
it.each(['squad', 'platoon', 'proto'])(
  'a %s opens no early melee by jumping or running',
  (kind) => {
    expect(moved(kind, MovementType.Jump)).toBeNull();
    expect(moved(kind, MovementType.Run)).toBeNull();
  },
);

it("a 'Mech still does", () => {
  expect(moved(undefined, MovementType.Jump)).toBe('dfa');
  expect(moved(undefined, MovementType.Run)).toBe('charge');
});
