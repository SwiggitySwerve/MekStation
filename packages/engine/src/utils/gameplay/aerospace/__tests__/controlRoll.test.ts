/**
 * Aerospace control roll: 2d6 against piloting plus modifiers (MegaMek
 * TWGameManager.java:18622 resolveControl, Aero.java:1490 addEntityBonuses).
 */

import type { ICrewFatigueState } from '@/types/gameplay/CrewFatigue';

import { GameSide } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { IAerospaceCombatState } from '../state';

import { createAttackDeclaredEvent } from '../../gameEvents';
import { createGameSession } from '../../gameSession';
import { resolveAttack } from '../../gameSessionAttackResolution';
import {
  aerospaceControlChecks,
  aerospaceControlModifier,
  type IAerospaceControlCheck,
} from '../controlRoll';

const steady = {
  armorByArc: { nose: 10, leftWing: 10, rightWing: 10, aft: 10 },
  avionicsDamaged: false,
  baseSafeThrust: 5,
  thrustPenalty: 0,
  currentVelocity: 0,
};

const hover = {
  path: [],
  facings: [],
  straightHexes: 0,
  thrust: 0,
  thrustInOneHex: 0,
  descent: 0,
};

function modifier(
  state: Partial<IAerospaceCombatState> = {},
  causes = 0,
  pilotWounds = 0,
): number {
  return aerospaceControlModifier({
    state: { ...steady, ...state } as IAerospaceCombatState,
    causes,
    pilotWounds,
  });
}

/** One PPC hit on the nose of a fighter; returns its End phase control roll. */
function controlRollInBattle(
  piloting: number,
  controlDice: readonly [number, number],
  airborneState: 'airborne' | 'grounded' = 'airborne',
  crewFatigue?: ICrewFatigueState,
): IAerospaceControlCheck | undefined {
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
          altitude: airborneState === 'grounded' ? 0 : 2,
          airborneState,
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
  const dice = [3, 4];
  let index = 0;
  const resolved = resolveAttack(
    session,
    declared,
    () => ({ dice: [5, 5], total: 10, isSnakeEyes: false, isBoxcars: false }),
    () => dice[index++] ?? 4,
  );
  let controlDie = 0;
  return aerospaceControlChecks(
    { ...resolved.currentState.units.fighter, crewFatigue },
    resolved.events,
    () => controlDice[controlDie++] ?? 4,
  )[0];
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
      roll: 2,
      passed: false,
    });
  });

  it('the better pilot holds on where the worse pilot fails', () => {
    expect(controlRollInBattle(3, [2, 3])?.passed).toBe(true);
    expect(controlRollInBattle(7, [2, 3])?.passed).toBe(false);
  });

  it('needs 1 more once the crew is fatigued', () => {
    const inRound = (round: number) =>
      controlRollInBattle(5, [1, 1], 'airborne', { points: 1, round });
    expect(inRound(13)?.targetNumber).toBe(6);
    expect(inRound(14)?.targetNumber).toBe(7);
  });

  it('asks none of an aircraft on the ground', () => {
    expect(controlRollInBattle(5, [1, 1], 'grounded')).toBeUndefined();
  });
});

describe('aerospaceControlModifier', () => {
  it('starts at 1: 2 for flying in air, less 1 for a fighter', () => {
    expect(modifier()).toBe(1);
  });

  it('adds what the causes of the turn add', () => {
    expect(modifier({}, 2)).toBe(3);
  });

  it('adds 1 when the engine was pushed past its safe thrust', () => {
    const flight = { ...hover, overThrust: true as const };
    expect(modifier({ flight })).toBe(2);
  });

  it('adds avionics damage and pilot hits', () => {
    expect(modifier({ avionicsDamaged: true })).toBe(2);
    expect(modifier({}, 0, 2)).toBe(3);
  });

  it('adds the velocity above twice safe thrust', () => {
    expect(modifier({ currentVelocity: 10 })).toBe(1);
    expect(modifier({ currentVelocity: 12 })).toBe(3);
    expect(modifier({ currentVelocity: 10, thrustPenalty: 1 })).toBe(3);
  });
});
