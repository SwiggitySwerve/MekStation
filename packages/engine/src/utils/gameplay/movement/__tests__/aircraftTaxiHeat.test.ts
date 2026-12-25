/**
 * Heat takes no thrust from an aircraft, so none from its taxiing on the ground
 * either (MegaMek 48fcb2f64 Aero.java:471-520); a 'Mech still slows down.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { adapted } from '@/engine/__tests__/catalogBattle';
import { GameSide, MovementType } from '@/types/gameplay';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';

import { getMaxMP, resolveRuntimeMovementCapability } from '..';

const HEAT_LOSS = 2;

it('taxis a hot fighter at half its thrust', () => {
  const fighter = adapted('aerospace/Ahab AHB-443', GameSide.Player, 'a');
  const landed = {
    ...fighter,
    combatState: {
      kind: 'aero',
      state: createAerospaceCombatState({
        maxSI: 10,
        armorByArc: { nose: 20, leftSide: 20, rightSide: 20, aft: 20 },
        heatSinks: 10,
        fuelPoints: 100,
        safeThrust: fighter.walkMP,
        maxThrust: fighter.runMP,
        altitude: 0,
      }),
    },
  } as unknown as IUnitGameState;
  const capability = resolveRuntimeMovementCapability(landed, {
    walkMP: fighter.walkMP,
    runMP: fighter.runMP,
    jumpMP: 0,
    movementHeatProfile: fighter.movementHeatProfile,
  })!;
  const taxi = Math.floor(fighter.walkMP / 2);

  expect(taxi).toBeGreaterThan(0);
  expect(getMaxMP(capability, MovementType.Walk, HEAT_LOSS)).toBe(taxi);
});

it("slows a hot 'Mech", () => {
  const capability = {
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    movementHeatProfile: 'mek' as const,
  };
  expect(getMaxMP(capability, MovementType.Walk, HEAT_LOSS)).toBe(2);
  expect(getMaxMP(capability, MovementType.Run, HEAT_LOSS)).toBe(3);
});
