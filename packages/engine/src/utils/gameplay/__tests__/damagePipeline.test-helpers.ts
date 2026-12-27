import { WeaponCategory } from '@/types/equipment/weapons/interfaces';
import {
  GamePhase,
  GameSide,
  RangeBracket,
  type IGameConfig,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay';

import type { IUnitDamageState } from '../damage';

import { createGameSession, startGame, declareAttack } from '../gameSession';
import { rollInitiative, advancePhase } from '../gameSession';
import { createTestState } from './damage.test-helpers';

export function createTestConfig(): IGameConfig {
  return {
    mapRadius: 10,
    turnLimit: 0,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

export function createTestUnit(overrides: Partial<IGameUnit> = {}): IGameUnit {
  return {
    id: 'unit-1',
    name: 'Test Mech',
    side: GameSide.Player,
    unitRef: 'test',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    heatSinks: 10,
    // Seed ammo bins so ammo-consuming weapon tests (AC/20, etc.) can
    // fire. Per wire-ammo-consumption, firing with no matching non-empty
    // bin emits AttackInvalid instead of AttackResolved.
    ammoConstruction: [
      {
        binId: 'bin-ac20-1',
        weaponType: 'AC/20',
        location: 'rt',
        maxRounds: 40,
        damagePerRound: 20,
        isExplosive: true,
      },
    ],
    ...overrides,
  };
}

/** The shared damage state with the pipeline suite's heavier rear armor. */
export function createTestDamageState(
  overrides: Partial<IUnitDamageState> = {},
): IUnitDamageState {
  return createTestState({
    rearArmor: {
      center_torso: 10,
      left_torso: 7,
      right_torso: 7,
    },
    ...overrides,
  });
}

/**
 * Start a new two-unit session, advance to weapon attack and declare one medium
 * laser at short range against the target.
 */
export function declareMediumLaserAttack(
  targetOverrides: Partial<IGameUnit>,
): IGameSession {
  const units = [
    createTestUnit({
      id: 'attacker',
      name: 'Attacker',
      side: GameSide.Player,
    }),
    createTestUnit({
      id: 'target',
      name: 'Target',
      side: GameSide.Opponent,
      ...targetOverrides,
    }),
  ];
  const config = createTestConfig();
  let session = createGameSession(config, units);
  session = startGame(session, GameSide.Player);

  session = rollInitiative(session);
  session = advancePhase(session);
  session = advancePhase(session);

  expect(session.currentState.phase).toBe(GamePhase.WeaponAttack);

  return declareAttack(
    session,
    'attacker',
    'target',
    [
      {
        weaponId: 'wpn-1',
        weaponName: 'Medium Laser',
        damage: 5,
        heat: 3,
        category: WeaponCategory.ENERGY,
        minRange: 0,
        shortRange: 3,
        mediumRange: 6,
        longRange: 9,
      },
    ],
    3,
    RangeBracket.Short,
  );
}
