/**
 * MP the battle's air and temperature take (MegaMek 48fcb2f64
 * PlanetaryConditions.java:592-612, Mek.java:1952-1967).
 */
import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import { assertPlatoonCanFight } from '../../../../types/unit/CombatUnitFamily';
import { createEnvironmentalConditions } from '../../environmentalModifiers';
import { withBattleConditions } from '../../pilotingSkillRolls/weatherModifiers';
import { getMaxMP } from '../movementCapability';
import { resolveRuntimeMovementCapability } from '../runtimeCapability';

const vehicle = {
  id: 'v',
  combatState: {
    kind: 'vehicle',
    state: { motive: { engineHits: 0, immobilized: false, penaltyMP: 0 } },
  },
} as unknown as IUnitGameState;
const mek = { id: 'm' } as IUnitGameState;

function mp(
  unit: IUnitGameState,
  capability: IMovementCapability,
  chosen: Parameters<typeof createEnvironmentalConditions>[0],
  type = MovementType.Walk,
): number {
  const { [unit.id]: placed } = withBattleConditions(
    { [unit.id]: unit },
    createEnvironmentalConditions(chosen),
  );
  return getMaxMP(resolveRuntimeMovementCapability(placed!, capability)!, type);
}

describe('air pressure and temperature on MP', () => {
  const hover: IMovementCapability = {
    walkMP: 8,
    runMP: 12,
    jumpMP: 0,
    movementMode: 'hover',
  };
  const walker: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 6 };

  it('costs a hovercraft 2 MP in thin air and 2 in extreme heat', () => {
    expect(mp(vehicle, hover, {})).toBe(8);
    expect(mp(vehicle, hover, { atmosphere: 'thin' })).toBe(6);
    expect(mp(vehicle, hover, { temperature: 'extreme_heat' })).toBe(6);
    expect(
      mp(vehicle, hover, { atmosphere: 'thin', temperature: 'extreme_cold' }),
    ).toBe(4);
    // Running follows the reduced walk.
    expect(mp(vehicle, hover, { atmosphere: 'thin' }, MovementType.Run)).toBe(
      9,
    );
  });

  it("leaves a 'Mech's walk alone and takes 1 jump from its partial wing", () => {
    const winged = { ...walker, partialWingJumpBonus: 2 };
    expect(mp(mek, walker, { temperature: 'extreme_heat' })).toBe(5);
    expect(mp(mek, winged, { atmosphere: 'thin' }, MovementType.Jump)).toBe(5);
    expect(mp(mek, walker, { atmosphere: 'thin' }, MovementType.Jump)).toBe(6);
  });

  it('refuses an infantry platoon only in extreme temperatures', () => {
    expect(() => assertPlatoonCanFight('Rifles', 'normal')).not.toThrow();
    expect(() => assertPlatoonCanFight('Rifles', 'extreme_cold')).toThrow(
      /cannot fight in extreme heat or cold/,
    );
  });
});
