/**
 * Aerospace control roll: 2d6 against piloting plus modifiers (MegaMek
 * TWGameManager.java:18622 resolveControl, Aero.java:1490 addEntityBonuses).
 */

import { GameEventType, GameSide } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { IAerospaceCombatState } from '../state';

import { createAttackDeclaredEvent } from '../../gameEvents';
import { createGameSession } from '../../gameSession';
import { resolveAttack } from '../../gameSessionAttackResolution';
import {
  aerospaceControlModifier,
  rollAerospaceControlCheck,
} from '../controlRoll';
import { AerospaceEventType, type IControlRollEvent } from '../events';

const steady = {
  armorByArc: { nose: 10, leftWing: 10, rightWing: 10, aft: 10 },
  avionicsDamaged: false,
  baseSafeThrust: 5,
  thrustPenalty: 0,
  currentVelocity: 0,
};

function modifier(
  state: Partial<IAerospaceCombatState> = {},
  damageThisPhase = 1,
  pilotWounds = 0,
): number {
  return aerospaceControlModifier({
    state: { ...steady, ...state } as IAerospaceCombatState,
    damageThisPhase,
    pilotWounds,
  });
}

/** One PPC hit on the nose of a fighter; returns its recorded control roll. */
function controlRollInBattle(
  piloting: number,
  controlDice: readonly [number, number],
): IControlRollEvent {
  const crew = { unitRef: 'x', pilotRef: 'p', gunnery: 4 };
  const session = createGameSession(
    {
      mapRadius: 3,
      turnLimit: 10,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      { ...crew, id: 'atlas', name: 'A', side: GameSide.Player, piloting: 5 },
      {
        ...crew,
        id: 'fighter',
        name: 'F',
        side: GameSide.Opponent,
        piloting,
        unitType: UnitType.AEROSPACE,
        aerospaceInit: {
          maxSI: 10,
          armorByArc: { nose: 40, leftWing: 40, rightWing: 40, aft: 40 },
          heatSinks: 10,
          fuelPoints: 40,
          safeThrust: 5,
          maxThrust: 8,
          altitude: 2,
          airborneState: 'airborne',
        },
      },
    ],
  );
  const declared = createAttackDeclaredEvent(
    session.id,
    session.events.length,
    1,
    'atlas',
    'fighter',
    ['ppc-1'],
    4,
    [],
    [
      {
        weaponId: 'ppc-1',
        weaponName: 'PPC',
        damage: 10,
        heat: 10,
        toHitNumber: 4,
      },
    ],
  );
  const dice = [3, 4, ...controlDice];
  let index = 0;
  const resolved = resolveAttack(
    session,
    declared,
    () => ({ dice: [5, 5], total: 10, isSnakeEyes: false, isBoxcars: false }),
    () => dice[index++] ?? 4,
  );
  const damage = resolved.events.find(
    (event) => event.type === GameEventType.DamageApplied,
  )?.payload as { aerospaceEvents: readonly IControlRollEvent[] };
  const roll = damage.aerospaceEvents.find(
    (event) => event.type === AerospaceEventType.CONTROL_ROLL,
  );
  if (!roll) throw new Error('Expected a control roll');
  return roll;
}

describe('control roll in a battle', () => {
  // Piloting plus 2 for flying in air, less 1 for a fighter.
  it.each([
    [3, 4],
    [5, 6],
    [7, 8],
  ])('piloting %i needs %i or more', (piloting, targetNumber) => {
    expect(controlRollInBattle(piloting, [1, 1])).toMatchObject({
      targetNumber,
      rollTotal: 2,
      passed: false,
    });
  });

  it('the better pilot holds on where the worse pilot fails', () => {
    expect(controlRollInBattle(3, [2, 3]).passed).toBe(true);
    expect(controlRollInBattle(7, [2, 3]).passed).toBe(false);
  });
});

describe('aerospaceControlModifier', () => {
  it('starts at 1: 2 for flying in air, less 1 for a fighter', () => {
    expect(modifier()).toBe(1);
  });

  it('adds 1 for every full 20 damage this phase', () => {
    expect([19, 20, 39, 40].map((damage) => modifier({}, damage))).toEqual([
      1, 2, 2, 3,
    ]);
  });

  it('adds avionics damage and pilot hits', () => {
    expect(modifier({ avionicsDamaged: true })).toBe(2);
    expect(modifier({}, 1, 2)).toBe(3);
  });

  it('adds the velocity above twice safe thrust', () => {
    expect(modifier({ currentVelocity: 10 })).toBe(1);
    expect(modifier({ currentVelocity: 12 })).toBe(3);
    expect(modifier({ currentVelocity: 10, thrustPenalty: 1 })).toBe(3);
  });
});

describe('rollAerospaceControlCheck', () => {
  it('passes on the target number and fails one below it', () => {
    const roll = (die: number) =>
      rollAerospaceControlCheck({
        unitId: 'asf-1',
        pilotSkill: 5,
        modifier: 1,
        diceRoller: () => die,
      });
    expect(roll(3)).toMatchObject({
      targetNumber: 6,
      rollTotal: 6,
      dice: [3, 3],
      modifier: 1,
      pilotSkill: 5,
      passed: true,
    });
    expect(roll(2).passed).toBe(false);
  });
});
