/**
 * The simulator plays a turn as a battle does: initiative, sides alternating,
 * charges before shooting and melee resolved together.
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IAttackDeclaredPayload,
  type IGameEvent,
  type IGameState,
  type IInitiativeRolledPayload,
  type IPhysicalAttackDeclaredPayload,
  type IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import type { IAIPlayer, IAIUnitState } from '../../ai/IAIPlayer';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runMovementPhase } from '../phases/movement';
import { runPhysicalAttackPhase } from '../phases/physicalAttack';
import { SimulationRunner } from '../SimulationRunner';
import { createMinimalGrid } from '../SimulationRunnerSupport';
import { type IHydratedUnitData } from '../UnitHydration';
import {
  createState,
  createUnit,
  DeclaresMappedPhysicalAttackAI,
} from './physicalAttackRunner.behavior.test-helpers';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

/** One Atlas a side, or another 'Mech; the player's pilot may have abilities. */
function duel(
  seed: number,
  abilities: readonly string[] = [],
  mech: unknown = atlas,
) {
  const fullUnit = mech as IFullUnit;
  const hydration = new Map<string, IHydratedUnitData>(
    [GameSide.Player, GameSide.Opponent].map((side) => {
      const id = `${side}-1`;
      return [
        id,
        {
          runnerUnitId: id,
          side,
          position: { q: 0, r: 0 },
          fullUnit:
            side === GameSide.Player ? { ...fullUnit, abilities } : fullUnit,
          gunnery: 4,
          piloting: 5,
        },
      ];
    }),
  );
  return new SimulationRunner(
    seed,
    undefined,
    undefined,
    undefined,
    undefined,
    hydration,
  ).run({
    seed,
    turnLimit: 10,
    unitCount: { player: 1, opponent: 1 },
    mapRadius: 4,
  }).events;
}

const lances = (seed: number) =>
  new SimulationRunner(seed).run({
    seed,
    turnLimit: 6,
    unitCount: { player: 2, opponent: 2 },
    mapRadius: 6,
  }).events;

const turnsOf = (events: readonly IGameEvent[]) =>
  Array.from(new Set(events.map((event) => event.turn)))
    .filter((turn) => turn > 0)
    .map((turn) => events.filter((event) => event.turn === turn));

const initiativeOf = (turn: readonly IGameEvent[]) =>
  turn.find((event) => event.type === GameEventType.InitiativeRolled)
    ?.payload as IInitiativeRolledPayload | undefined;

const withoutTimes = (events: readonly IGameEvent[]) =>
  events.map(({ timestamp: _timestamp, id: _id, ...event }) => event);

describe('turn order in the simulator', () => {
  test('one seed gives one battle', () => {
    expect(withoutTimes(lances(7))).toEqual(withoutTimes(lances(7)));
    expect(withoutTimes(duel(3))).toEqual(withoutTimes(duel(3)));
  });

  test('rolls initiative at the start of every turn', () => {
    for (const turn of turnsOf(lances(2))) {
      const types = turn.map((event) => event.type);
      const rolled = types.indexOf(GameEventType.InitiativeRolled);
      // The last turn number may hold only the end of the battle.
      if (!types.includes(GameEventType.TurnStarted)) continue;
      expect(rolled).toBeGreaterThan(-1);
      expect(rolled).toBeLessThan(
        types.indexOf(GameEventType.MovementDeclared),
      );
    }
  });

  test('moves one unit of each side in turn, the initiative order first', () => {
    const firsts = new Set<GameSide>();
    for (const seed of SEEDS) {
      const [opening] = turnsOf(lances(seed));
      const initiative = initiativeOf(opening);
      expect(initiative).toBeDefined();
      const movers = opening
        .filter((event) => event.type === GameEventType.MovementDeclared)
        .map((event) => event.actorId as string);
      const lead = initiative!.movesFirst;
      const reply =
        lead === GameSide.Player ? GameSide.Opponent : GameSide.Player;
      expect(movers).toEqual([
        `${lead}-1`,
        `${reply}-1`,
        `${lead}-2`,
        `${reply}-2`,
      ]);
      firsts.add(lead);
    }
    expect(firsts.size).toBe(2);
  });

  test('asks units to move alternately, starting with the first mover', () => {
    const asked: string[] = [];
    const records: IAIPlayer = {
      evaluateRetreat: () => null,
      playMovementPhase: (unit: IAIUnitState) => {
        asked.push(unit.unitId);
        return null;
      },
      playAttackPhase: () => null,
      playPhysicalAttackPhase: () => null,
    };
    const base = createState();
    const state: IGameState = {
      ...base,
      firstMover: GameSide.Opponent,
      units: Object.fromEntries(
        [
          createUnit('player-1', GameSide.Player, { q: -2, r: 0 }),
          createUnit('player-2', GameSide.Player, { q: -2, r: 1 }),
          createUnit('opponent-1', GameSide.Opponent, { q: 2, r: 0 }),
          createUnit('opponent-2', GameSide.Opponent, { q: 2, r: -1 }),
        ].map((unit) => [unit.id, unit]),
      ),
    };

    runMovementPhase({
      state,
      botPlayer: records,
      grid: createMinimalGrid(4),
      invariantRunner: new InvariantRunner(),
      violations: [],
      events: [],
      gameId: state.gameId,
    });

    expect(asked).toEqual(['opponent-1', 'player-1', 'opponent-2', 'player-2']);
  });

  test('a Tactical Genius rolls initiative again, and no other pilot does', () => {
    const rerolls = (abilities: readonly string[]) =>
      SEEDS.flatMap((seed) => turnsOf(duel(seed, abilities)))
        .map((turn) => initiativeOf(turn)?.tacticalGeniusRerollSide)
        .filter((side) => side !== undefined);

    const withAbility = rerolls(['tactical_genius']);
    expect(withAbility.length).toBeGreaterThan(0);
    expect(new Set(withAbility)).toEqual(new Set([GameSide.Player]));
    expect(rerolls([])).toEqual([]);
  });

  test('any pilot charges or jumps onto a target before shooting', () => {
    let early = 0;
    // With all its guns the computer shoots instead: a volley does more.
    const gun = atlas.equipment.filter(({ id }) => id === 'medium-laser');
    const light = { ...atlas, equipment: gun.slice(0, 1) };
    const turns = SEEDS.flatMap((seed) => turnsOf(duel(seed, [], light)));
    for (const turn of turns) {
      const firstShot = turn.findIndex(
        (event) => event.type === GameEventType.AttackDeclared,
      );
      turn.forEach((event, at) => {
        if (event.type !== GameEventType.PhysicalAttackDeclared) return;
        const { attackType, attackerId } =
          event.payload as IPhysicalAttackDeclaredPayload;
        const movement = attackType === 'charge' || attackType === 'dfa';
        if (movement) {
          early++;
          // A charging unit has no weapon fire.
          expect(
            turn.filter(
              (other) =>
                other.type === GameEventType.AttackDeclared &&
                (other.payload as IAttackDeclaredPayload).attackerId ===
                  attackerId,
            ),
          ).toEqual([]);
        }
        if (firstShot === -1) return;
        if (movement) expect(at).toBeLessThan(firstShot);
        else expect(at).toBeGreaterThan(firstShot);
      });
    }
    expect(early).toBeGreaterThan(0);
  });
});

describe('melee resolves together in the simulator', () => {
  /** A unit any punch destroys, and whose punches cannot miss. */
  const brittle = (
    id: string,
    side: GameSide,
    position: { q: number; r: number },
  ) => {
    const unit = createUnit(id, side, position, { piloting: 0 });
    const each = (value: number) =>
      Object.fromEntries(
        Object.keys(unit.structure).map((key) => [key, value]),
      );
    return { ...unit, armor: each(0), structure: each(1) };
  };

  test('two units that destroy each other both strike as declared', () => {
    const state: IGameState = {
      ...createState(),
      phase: GamePhase.PhysicalAttack,
      units: {
        'player-1': brittle('player-1', GameSide.Player, { q: 0, r: 0 }),
        'player-2': brittle('player-2', GameSide.Player, { q: 2, r: -1 }),
        'opponent-1': brittle('opponent-1', GameSide.Opponent, { q: 1, r: 0 }),
      },
    };
    const events: IGameEvent[] = [];

    const result = runPhysicalAttackPhase({
      state,
      botPlayer: new DeclaresMappedPhysicalAttackAI({
        'player-1': { targetId: 'opponent-1', attackType: 'punch' },
        'player-2': { targetId: 'opponent-1', attackType: 'punch' },
        'opponent-1': { targetId: 'player-1', attackType: 'punch' },
      }),
      invariantRunner: new InvariantRunner(),
      violations: [],
      events,
      gameId: state.gameId,
      random: new SeededRandom(5),
    });

    expect(result.units['player-1'].destroyed).toBe(true);
    expect(result.units['opponent-1'].destroyed).toBe(true);
    const types = events.map((event) => event.type);
    expect(
      types.lastIndexOf(GameEventType.PhysicalAttackDeclared),
    ).toBeLessThan(types.indexOf(GameEventType.PhysicalAttackResolved));

    const resolved = events
      .filter((event) => event.type === GameEventType.PhysicalAttackResolved)
      .map((event) => event.payload as IPhysicalAttackResolvedPayload);
    // Declared in turn order: the player's side, one reply, the surplus.
    expect(resolved.map((blow) => blow.attackerId)).toEqual([
      'player-1',
      'opponent-1',
      'player-2',
    ]);
    expect(resolved[0].hit).toBe(true);
    expect(resolved[1].hit).toBe(true);
    // The third blow finds its target already destroyed and rolls nothing.
    expect(resolved[2]).toMatchObject({
      hit: false,
      roll: 0,
      location: 'TargetDestroyed',
    });
  });
});
