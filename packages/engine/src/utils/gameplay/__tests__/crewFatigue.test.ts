/**
 * Campaign fatigue in battle: MegaMek Crew.java:1529-1600, Entity.java:8224
 * and :8958, ComputeAttackerToHitMods.java:418.
 */
import {
  GameEventType,
  GameSide,
  RangeBracket,
  type IAttackDeclaredPayload,
  type IGameConfig,
  type IGameSession,
  type IGameUnit,
  type IPSRResolvedPayload,
  type IWeaponAttack,
} from '@/types/gameplay';

import { readBattleOpening } from '../../../lib/events/replay/RecordedBattleOpening';
import { crewFatigueTurns } from '../crewFatigue';
import { createPSRTriggeredEvent } from '../gameEvents';
import {
  advancePhase,
  createGameSession,
  declareAttack,
  rollInitiative,
  startGame,
} from '../gameSessionCore';
import { appendEvent } from '../gameSessionEvents';
import { resolvePendingPSRs } from '../gameSessionPSR';
import { deriveState } from '../gameState/gameStateReducer';
import { createDamagePSR } from '../pilotingSkillRolls';
import { unitSystemStatus } from '../unitOrders';
import { turnUnit } from './sequencedRoster';

describe('crewFatigueTurns', () => {
  it.each([
    [6, 10, 14],
    [5, 14, 17],
    [4, 14, 17],
    [3, 17, 20],
    [2, 17, 20],
    [1, 20, Infinity],
    [0, 20, Infinity],
  ])('rating %i tires piloting at %i and gunnery at %i', (rating, p, g) => {
    expect(crewFatigueTurns(rating, { points: 0 })).toEqual({
      piloting: p,
      gunnery: g,
    });
  });

  it.each([
    [0, 1, 0],
    [4, 1, 0],
    [5, 1, 1],
    [9, 1, 2],
    [13, 1, 3],
    [17, 1, 4],
    [30, 1, 4],
    [5, 2, 0],
    [9, 2, 1],
    [17, 2, 2],
    [9, 3, 0],
    [13, 3, 1],
  ])(
    'fatigue %i with %i crew slots comes %i rounds sooner',
    (points, slots, sooner) => {
      expect(crewFatigueTurns(5, { points, slots }).piloting).toBe(14 - sooner);
    },
  );
});

const config: IGameConfig = {
  mapRadius: 5,
  turnLimit: 0,
  victoryConditions: ['elimination'],
  optionalRules: [],
} as IGameConfig;

const laser: IWeaponAttack = {
  weaponId: 'medium-laser-1',
  weaponName: 'Medium Laser',
  damage: 5,
  heat: 3,
  minRange: 0,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  isCluster: false,
} as IWeaponAttack;

function battle(attacker: Partial<IGameUnit>): IGameSession {
  return startGame(
    createGameSession(config, [
      turnUnit('player', {
        side: GameSide.Player,
        piloting: 6,
        ...attacker,
      }),
      turnUnit('other'),
    ]),
    GameSide.Player,
  );
}

/** Play on until the weapon phase of `turn`. */
function weaponPhase(session: IGameSession, turn: number): IGameSession {
  let next = session;
  while (
    next.currentState.turn < turn ||
    next.currentState.phase !== 'weapon_attack'
  )
    next =
      next.currentState.phase === 'initiative'
        ? advancePhase(rollInitiative(next))
        : advancePhase(next);
  return next;
}

function toHitLines(session: IGameSession): readonly string[] {
  const after = declareAttack(
    session,
    'player',
    'other',
    [laser],
    3,
    RangeBracket.Short,
  );
  const declared = after.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  )!.payload as IAttackDeclaredPayload;
  return declared.modifiers.map(({ name, value }) => `${name} ${value}`);
}

function pilotingTarget(session: IGameSession): number | undefined {
  const psr = createDamagePSR('player');
  const queued = appendEvent(
    session,
    createPSRTriggeredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      unitId: 'player',
      reason: psr.reason,
      additionalModifier: psr.additionalModifier,
      triggerSource: psr.triggerSource,
    }),
  );
  const after = resolvePendingPSRs(queued, () => ({
    dice: [6, 6],
    total: 12,
    isSnakeEyes: false,
    isBoxcars: true,
  }));
  return (
    after.events.findLast((event) => event.type === GameEventType.PSRResolved)!
      .payload as IPSRResolvedPayload
  ).targetNumber;
}

describe('a tired crew in battle', () => {
  // Piloting 6 and 9 fatigue: piloting from round 8, gunnery from round 12.
  const tired = () => battle({ crewFatigue: { points: 9 } });

  it('adds 1 to piloting rolls from its piloting round', () => {
    const fresh = pilotingTarget(weaponPhase(tired(), 7))!;
    expect(pilotingTarget(weaponPhase(tired(), 8))).toBe(fresh + 1);
  });

  it('adds 1 to hit from its gunnery round', () => {
    expect(toHitLines(weaponPhase(tired(), 11))).not.toContain(
      'Pilot Fatigue 1',
    );
    expect(toHitLines(weaponPhase(tired(), 12))).toContain('Pilot Fatigue 1');
  });

  it('says on the unit that the crew is fatigued, once it is', () => {
    const status = (turn: number) =>
      unitSystemStatus(
        weaponPhase(tired(), turn).currentState.units.player,
      ).filter((line) => line.startsWith('Crew Fatigued'));
    expect(status(7)).toEqual([]);
    expect(status(8)).toEqual(['Crew Fatigued: +1 piloting']);
    expect(status(12)).toEqual(['Crew Fatigued: +1 piloting and to hit']);
  });

  /** The rounds of 5, 7, 8, 12 and 13 in which a unit arriving on 5 is tired. */
  const tiredRounds = (fromArrival?: true): number[] => {
    const waiting = weaponPhase(
      battle({
        crewFatigue: { points: 9, ...(fromArrival && { fromArrival }) },
        arrivesOnTurn: 5,
      }),
      5,
    );
    const arrived = appendEvent(waiting, {
      ...waiting.events.at(-1)!,
      id: 'arrival',
      sequence: waiting.events.length,
      type: GameEventType.UnitArrived,
      payload: {
        unitId: 'player',
        position: { q: 0, r: 0 },
        facing: 0,
        turn: 5,
      },
    });
    return [5, 7, 8, 12, 13].filter((turn) =>
      unitSystemStatus(
        weaponPhase(arrived, turn).currentState.units.player,
      ).some((line) => line.startsWith('Crew Fatigued')),
    );
  };

  it('counts the rounds of a late unit from its arrival', () => {
    // The round it arrives in does not count, so round 13 is its eighth.
    expect(tiredRounds(true)).toEqual([13]);
  });

  it('goes on counting from round 1 in a battle recorded without the mark', () => {
    expect(tiredRounds()).toEqual([8, 12, 13]);
  });

  it('never tires a crew without the number', () => {
    const late = weaponPhase(battle({}), 30);
    expect(toHitLines(late)).not.toContain('Pilot Fatigue 1');
    expect(pilotingTarget(late)).toBe(
      pilotingTarget(weaponPhase(battle({}), 1)),
    );
    expect(late.currentState.units.player).not.toHaveProperty('crewFatigue');
  });

  it('records the number and replays to the same state', () => {
    const late = weaponPhase(tired(), 12);
    expect(() =>
      readBattleOpening(late.events[0].payload as never),
    ).not.toThrow();
    const events = JSON.parse(JSON.stringify(late.events));
    expect(deriveState(late.id, events).units.player.crewFatigue).toEqual(
      late.currentState.units.player.crewFatigue,
    );
    expect(late.currentState.units.player.crewFatigue).toEqual({
      points: 9,
      round: 12,
    });
  });
});
