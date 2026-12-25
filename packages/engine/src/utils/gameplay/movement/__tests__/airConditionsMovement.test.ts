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

  /** A platoon or squad on foot, as the battle holds it. */
  function troops(
    kind: 'platoon' | 'squad',
    state: object = {},
    pilot: Partial<IUnitGameState> = {},
  ): IUnitGameState {
    return {
      id: 't',
      combatState: { kind, state },
      ...pilot,
    } as unknown as IUnitGameState;
  }
  const onFoot: IMovementCapability = {
    walkMP: 3,
    runMP: 3,
    jumpMP: 3,
    movementMode: 'walk',
    movementTerrainProfile: 'infantry',
  };
  const { Jump } = MovementType;

  it('slows platoons in a gale and grounds their jump in a strong one', () => {
    const platoon = troops('platoon');
    expect(mp(platoon, onFoot, {})).toBe(3);
    expect(mp(platoon, onFoot, { wind: 'moderate' })).toBe(2);
    expect(mp(platoon, onFoot, { wind: 'moderate' }, Jump)).toBe(2);
    expect(mp(platoon, onFoot, { wind: 'strong' })).toBe(1);
    expect(mp(platoon, onFoot, { wind: 'strong' }, Jump)).toBe(0);
    // Gravity counts before the wind for a jump: 3 / 0.5 - 1.
    expect(mp(platoon, onFoot, { wind: 'moderate', gravity: 0.5 }, Jump)).toBe(
      5,
    );
  });

  it('leaves a slow platoon its one hex and a flying one nothing', () => {
    const platoon = troops('platoon');
    const slow = { ...onFoot, walkMP: 1, runMP: 1 };
    const flying = { ...onFoot, movementMode: 'vtol' as const };
    expect(mp(platoon, slow, { wind: 'strong' })).toBe(1);
    expect(mp(platoon, flying, { wind: 'moderate' })).toBe(2);
    expect(mp(platoon, flying, { wind: 'strong' })).toBe(0);
  });

  it('takes 1 walking MP from battle armor in a strong gale only', () => {
    const squad = troops('squad');
    expect(mp(squad, onFoot, { wind: 'moderate' })).toBe(3);
    expect(mp(squad, onFoot, { wind: 'strong' })).toBe(2);
    expect(mp(squad, onFoot, { wind: 'strong' }, Jump)).toBe(3);
    expect(mp(vehicle, hover, { wind: 'strong' })).toBe(8);
    expect(mp(mek, walker, { wind: 'strong' })).toBe(5);
  });

  it('gives an Environmental Specialist (Wind) 1 back in clear weather', () => {
    const pilot = {
      abilities: ['env_specialist'],
      designatedEnvironment: 'wind',
    };
    const platoon = troops('platoon', {}, pilot);
    expect(mp(platoon, onFoot, { wind: 'moderate' })).toBe(3);
    expect(mp(platoon, onFoot, { wind: 'moderate' }, Jump)).toBe(3);
    expect(mp(platoon, onFoot, { wind: 'strong' })).toBe(2);
    expect(mp(platoon, onFoot, { wind: 'strong' }, Jump)).toBe(0);
    expect(mp(troops('squad', {}, pilot), onFoot, { wind: 'strong' })).toBe(3);
    expect(
      mp(platoon, onFoot, { wind: 'strong', precipitation: 'heavy_rain' }),
    ).toBe(1);
  });

  it('slows a platoon in extreme temperatures unless it is trained for them', () => {
    const cold = { temperature: 'extreme_cold' } as const;
    expect(mp(troops('platoon'), onFoot, cold)).toBe(1);
    expect(mp(troops('platoon', { xct: true }), onFoot, cold)).toBe(3);
  });

  it('refuses an infantry platoon only in extreme temperatures', () => {
    expect(() => assertPlatoonCanFight('Rifles', 'normal')).not.toThrow();
    expect(() => assertPlatoonCanFight('Rifles', 'extreme_cold')).toThrow(
      /cannot fight in extreme heat or cold/,
    );
  });
});
