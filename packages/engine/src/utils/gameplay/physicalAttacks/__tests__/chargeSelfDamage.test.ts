/**
 * The computer weighs a charge by what it does to the target less what it does
 * to the charger, so one that hurts the charger as much or more is not made.
 */
import type { IAIUnitState } from '@/simulation/ai/types';
import type { IGameSession, IGameUnit, IHexGrid } from '@/types/gameplay';

import { chooseAIPhysicalAttack } from '@/engine/aiPhysicalAttack';
import { toAIUnitState } from '@/engine/GameEngine.helpers';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameSide,
  type IComponentDamageState,
  MovementType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { createMovementDeclaredEvent } from '../../gameEvents';
import { createGameSession } from '../../gameSession';
import { appendEvent } from '../../gameSessionEvents';
import { buildPhysicalAttackInput } from '../../gameSessionPhysicalInput';
import { coordToKey } from '../../hexMath';
import { chooseBestPhysicalAttack } from '../decision';
import { calculatePhysicalDamage } from '../physicalDamage';

const unit = (id: string, side: GameSide): IGameUnit => ({
  id,
  name: id,
  side,
  unitRef: id,
  pilotRef: id,
  unitType: UnitType.BATTLEMECH,
  gunnery: 4,
  piloting: 5,
});

/** The attacker has run three hexes up to the target. */
function ranIntoContact() {
  let session: IGameSession = createGameSession(
    {
      mapRadius: 5,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [unit('attacker', GameSide.Player), unit('target', GameSide.Opponent)],
  );
  for (const [unitId, from, to, movementType] of [
    ['attacker', { q: 0, r: 3 }, { q: 0, r: 0 }, MovementType.Run],
    ['target', { q: 0, r: -1 }, { q: 0, r: -1 }, MovementType.Stationary],
  ] as const) {
    session = appendEvent(
      session,
      createMovementDeclaredEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: 1,
        unitId,
        from,
        to,
        facing: Facing.North,
        movementType,
        mpUsed: movementType === MovementType.Run ? 3 : 0,
        heatGenerated: 0,
      }),
    );
  }
  const grid: IHexGrid = {
    config: { radius: 5 },
    hexes: new Map(
      [-2, -1, 0].map((r) => [
        coordToKey({ q: 0, r }),
        { coord: { q: 0, r }, occupantId: null, terrain: '', elevation: 0 },
      ]),
    ),
  };
  return { session, grid, units: session.currentState.units };
}

/** What the computer declares when a charge is all that is open. */
function computerCharge(attackerTonnage: number, targetTonnage: number) {
  const { session, grid, units } = ranIntoContact();
  return chooseAIPhysicalAttack({
    session,
    unit: units.attacker,
    enemies: [toAIUnitState(units.target, [], 4)],
    botPlayer: new BotPlayer(new SeededRandom(1)),
    weaponsByUnit: new Map(),
    gunneryByUnit: new Map(),
    pilotingByUnit: new Map(),
    tonnageByUnit: new Map([
      ['attacker', attackerTonnage],
      ['target', targetTonnage],
    ]),
    grid,
    attackTypes: ['charge'],
  });
}

const undamaged: IComponentDamageState = {
  engineHits: 0,
  gyroHits: 0,
  sensorHits: 0,
  lifeSupport: 0,
  cockpitHit: false,
  actuators: {},
  weaponsDestroyed: [],
  heatSinksDestroyed: 0,
  jumpJetsDestroyed: 0,
};

/** The pick for a 20-ton 'Mech that ran four hexes. */
const pick = (targetTonnage: number) =>
  chooseBestPhysicalAttack(20, 5, undamaged, {
    canReachForCharge: true,
    hexesMoved: 4,
    targetTonnage,
    targetDistance: 1,
  });

describe('a charge that hurts the charger', () => {
  // 20 tons after three hexes: 4 damage done, 10 taken back from 100 tons.
  it('is not declared by the computer', () => {
    expect(computerCharge(20, 100)).toBeNull();
    expect(computerCharge(100, 20)?.payload.attackType).toBe('charge');
  });

  // 6 done beats a kick's 4, but 10 comes back from 100 tons.
  it('is not picked by the automatic choice', () => {
    expect(pick(100)).toBe('kick');
    expect(pick(10)).toBe('charge');
  });
});

describe('a charge in a battle', () => {
  it('hurts the charger by the weight of its target', () => {
    const { session, units } = ranIntoContact();
    const input = buildPhysicalAttackInput({
      session: {
        ...session,
        units: session.units.map((each) =>
          each.id === 'target' ? { ...each, tonnage: 85 } : each,
        ),
      },
      attackerId: 'attacker',
      targetId: 'target',
      attackType: 'charge',
      context: { attackerTonnage: 20, pilotingSkill: 5 },
      attackerState: units.attacker,
      targetState: units.target,
    });
    expect(calculatePhysicalDamage(input).attackerDamage).toBe(9);
  });
});

describe('the bot’s weighing of a charge', () => {
  const { units } = ranIntoContact();
  const attacker: IAIUnitState = {
    ...toAIUnitState(units.attacker, [], 4),
    hexesMoved: 4,
  };
  const target = toAIUnitState(units.target, [], 4);
  const declare = (targetTonnage: number) =>
    new BotPlayer(new SeededRandom(1)).playPhysicalAttackPhase(
      attacker,
      [target],
      {
        attackTypes: ['charge'],
        attackerTonnage: 40,
        targetTonnages: new Map([['target', targetTonnage]]),
        toHitFor: () => 5,
      },
    );

  // 12 done: worth it against 100 tons (10 back), not against 120.
  it('takes its own damage off the target’s', () => {
    expect(declare(100)?.payload.attackType).toBe('charge');
    expect(declare(120)).toBeNull();
  });
});
