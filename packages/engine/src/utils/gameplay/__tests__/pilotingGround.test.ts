/**
 * The ground a 'Mech stands on counts in its piloting rolls (MegaMek 48fcb2f64
 * TWGameManager.java:18387-18400, Entity.java:13586-13627,
 * Terrain.java:310-384), except in the few checks that never read it.
 */
import { describe, expect, it } from '@jest/globals';

import {
  fixedRandom,
  makeState,
  makeUnit as runnerUnit,
} from '@/simulation/runner/__tests__/psrPhase.behavior.test-helpers';
import { runPSRPhase } from '@/simulation/runner/phases/postCombatPsr';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  PSRTrigger,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHex,
  type IHexGrid,
  type IPSRResolvedPayload,
} from '@/types/gameplay';
import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { createPSRTriggeredEvent, createUnitFellEvent } from '../gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareMovement,
  startGame,
} from '../gameSessionCore';
import {
  appendInteractiveMovementTerrainEffects,
  forecastMovementChecks,
} from '../gameSessionMovementTerrain';
import { attemptStandUp, resolvePendingPSRs } from '../gameSessionPSR';
import { createDiceRoll } from '../hitLocation';
import { createDamagePSR } from '../pilotingSkillRolls';

const ICE: ITerrainFeature = { type: TerrainType.Ice, level: 1 };
const feature = (type: TerrainType, level = 1): ITerrainFeature => ({
  type,
  level,
});

const GROUNDS: readonly (readonly [string, ITerrainFeature[], number])[] = [
  ['ice', [ICE], 4],
  ['mud', [feature(TerrainType.Mud)], 1],
  ['deep snow', [feature(TerrainType.Snow, 2)], 1],
  ['thin snow', [feature(TerrainType.Snow, 1)], 0],
  ['swamp', [feature(TerrainType.Swamp)], 1],
  ['heavy jungle', [feature(TerrainType.Jungle, 2)], 2],
  ['a bridge over ice', [ICE, feature(TerrainType.Bridge)], 0],
];

/** A board of clear hexes but for those named by `q,r`. */
function board(hexes: Readonly<Record<string, ITerrainFeature[]>>): IHexGrid {
  const all = new Map<string, IHex>();
  for (let q = -9; q <= 9; q++) {
    for (let r = -9; r <= 9; r++) {
      const key = `${q},${r}`;
      all.set(key, {
        coord: { q, r },
        occupantId: null,
        terrain: hexes[key] ? JSON.stringify(hexes[key]) : TerrainType.Clear,
        elevation: 0,
      });
    }
  }
  return { config: { radius: 9 }, hexes: all };
}

function battle(abilities: readonly string[] = []): IGameSession {
  const unit = (id: string, side: GameSide): IGameUnit => ({
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: id,
    gunnery: 4,
    piloting: 5,
    unitType: UnitType.BATTLEMECH,
    tonnage: 50,
    abilities,
  });
  return advancePhase(
    startGame(
      createGameSession(
        {
          mapRadius: 9,
          turnLimit: 0,
          victoryConditions: ['elimination'],
          optionalRules: [],
        },
        [unit('m1', GameSide.Player), unit('opp', GameSide.Opponent)],
      ),
      GameSide.Player,
    ),
  );
}

const rolled = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.PSRResolved)
    .map(({ payload }) => payload as IPSRResolvedPayload);
const targets = (events: readonly IGameEvent[]) =>
  rolled(events).map(({ targetNumber }) => targetNumber);
const twelve = () => createDiceRoll(6, 6);

/** Under `m1` when it does not move. */
function under(session: IGameSession, ground: ITerrainFeature[]): IHexGrid {
  const { q, r } = session.currentState.units.m1!.position;
  return board({ [`${q},${r}`]: ground });
}

/** `m1` moves straight on over `grounds` and makes the checks on the way. */
function move(
  grounds: readonly ITerrainFeature[][],
  { type = MovementType.Walk, abilities = [] as readonly string[] } = {},
) {
  const session = battle(abilities);
  const { position, facing } = session.currentState.units.m1!;
  const path = [position];
  // The player starts facing North or South, along r.
  const step = facing === Facing.North ? -1 : 1;
  for (const _ of grounds)
    path.push({ q: position.q, r: path[path.length - 1]!.r + step });
  const grid = board(
    Object.fromEntries(
      grounds.map((ground, i) => [
        `${path[i + 1]!.q},${path[i + 1]!.r}`,
        ground,
      ]),
    ),
  );
  const declared = declareMovement(
    session,
    'm1',
    position,
    path[path.length - 1]!,
    facing,
    type,
    grounds.length,
    1,
    type === MovementType.Jump ? undefined : path,
  );
  const input = {
    grid,
    fromFacing: facing,
    capability: { walkMP: 6, runMP: 9, jumpMP: 6 },
  };
  const forecast = forecastMovementChecks(session, {
    ...input,
    declared: declared.events.at(-1)!.payload as never,
    mover: declared.currentState.units.m1!,
  });
  const after = appendInteractiveMovementTerrainEffects(declared, {
    ...input,
    unitId: 'm1',
    d6Roller: () => 6,
  });
  const done = resolvePendingPSRs(after, twelve, grid);
  return {
    forecast: forecast.map(({ reasonCode, targetNumber }) => [
      reasonCode,
      targetNumber,
    ]),
    rolls: rolled(done.events).map(({ reasonCode, targetNumber }) => [
      reasonCode,
      targetNumber,
    ]),
  };
}

describe('the ground under a piloting roll', () => {
  it.each(GROUNDS)(
    'counts after damage and when standing up: %s',
    (_name, ground, modifier) => {
      const session = battle();
      const grid = under(session, ground);
      const psr = createDamagePSR('m1');
      const common = {
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: session.currentState.phase,
        unitId: 'm1',
      };
      const target = (map: IHexGrid) =>
        targets(
          resolvePendingPSRs(
            appendEvent(
              session,
              createPSRTriggeredEvent({ ...common, ...psr }),
            ),
            twelve,
            map,
          ).events,
        )[0]!;
      expect(target(grid)).toBe(target(board({})) + modifier);

      const down = appendEvent(
        session,
        createUnitFellEvent(
          session.id,
          session.events.length,
          session.currentState.turn,
          session.currentState.phase,
          'm1',
          0,
          Facing.North,
          0,
        ),
      );
      const stand = (map: IHexGrid) =>
        targets(
          attemptStandUp(down, 'm1', twelve, 'normal', undefined, map).events,
        );
      expect(stand(board({}))).toEqual([5]);
      expect(stand(grid)).toEqual([5 + modifier]);
    },
  );

  it.each(GROUNDS)('counts in the simulator: %s', (_name, ground, modifier) => {
    const events: IGameEvent[] = [];
    const unit = runnerUnit({ unitType: UnitType.BATTLEMECH });
    const roll = (grid: IHexGrid) => {
      events.length = 0;
      runPSRPhase({
        state: makeState({
          ...unit,
          pendingPSRs: [createDamagePSR(unit.id)],
        }),
        events,
        gameId: 'g',
        random: fixedRandom(0.99),
        grid,
      });
      return targets(events)[0]!;
    };
    expect(roll(board({ '0,0': ground }))).toBe(roll(board({})) + modifier);
  });

  // Entity.java:9539-9612: the hex entered, not the one the move ends in.
  it('is that of the hex where the check is met', () => {
    const bog = move([[feature(TerrainType.Swamp)], [ICE]]);
    expect(bog.rolls).toEqual([
      [PSRTrigger.SwampBogDown, 6],
      [PSRTrigger.MovingOnIce, 5],
    ]);
    expect(bog.forecast).toEqual(bog.rolls);
    const ultra = move([[feature(TerrainType.Rubble, 6)]]);
    expect(ultra.rolls).toEqual([[PSRTrigger.EnteringRubble, 7]]);
    expect(ultra.forecast).toEqual(ultra.rolls);
  });

  // Entity.java:9241-9294, 9641-9677.
  it('is not read by the rolls for ice and for water', () => {
    const wetJungle = [feature(TerrainType.Water), feature(TerrainType.Jungle)];
    for (const type of [MovementType.Walk, MovementType.Jump]) {
      const water = move([wetJungle], { type });
      expect(water.rolls).toEqual([[PSRTrigger.EnteringWater, 4]]);
      expect(water.forecast).toEqual(water.rolls);
    }
    expect(move([[ICE]]).rolls).toEqual([[PSRTrigger.MovingOnIce, 5]]);
  });
});
