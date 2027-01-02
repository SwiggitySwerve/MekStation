/**
 * The runner, its AI and the saved log must agree from the first hex.
 */
import { catalogUnitById } from '@/__tests__/helpers/catalogUnits.test-helpers';
import { MAP_PRESETS } from '@/constants/scenario/mapPresets';
import {
  Facing,
  GameEventType,
  GameSide,
  type IGameState,
  type IGameCreatedPayload,
  type IUnitFellPayload,
} from '@/types/gameplay';
import { ScenarioObjectiveType } from '@/types/scenario/ScenarioInterfaces';
import { applyEvent, deriveState } from '@/utils/gameplay/gameState';
import {
  hexDistance,
  hexNeighbors,
  keyToCoord,
} from '@/utils/gameplay/hexMath';
import { getMovementStepCostBreakdown } from '@/utils/gameplay/movement/calculations';

import { StandStillAIPlayer } from '../ai/StandStillAIPlayer';
import { SeededRandom } from '../core/SeededRandom';
import { simulationDeployment } from '../deployment';
import {
  createDefaultTerrainWeights,
  createDefaultUnitWeights,
  ScenarioGenerator,
} from '../generator/ScenarioGenerator';
import { InvariantRunner } from '../invariants/InvariantRunner';
import { SimulationRunner } from '../runner/SimulationRunner';
import {
  createInitialState,
  synthesizeGameUnits,
  type UnitHydrationMap,
} from '../runner/SimulationRunnerState';
import { createRunnerBoard } from '../runner/SimulationRunnerSupport';

const config = {
  seed: 42,
  unitCount: { player: 1, opponent: 1 },
  mapRadius: 6,
  turnLimit: 6,
};
function roster(ref?: string): UnitHydrationMap | undefined {
  if (!ref) return undefined;
  const fullUnit = catalogUnitById(ref);
  if (!fullUnit) throw new Error('Missing test construction');
  return new Map(
    [GameSide.Player, GameSide.Opponent].map((side) => {
      const runnerUnitId = side + '-1';
      return [
        runnerUnitId,
        {
          side,
          runnerUnitId,
          fullUnit,
          position: { q: 0, r: 0 },
          gunnery: 4,
          piloting: 5,
        },
      ];
    }),
  );
}

function poses(state: IGameState) {
  return Object.fromEntries(
    Object.values(state.units).map(
      ({ id, position, facing, secondaryFacing }) => [
        id,
        { position, facing, secondaryFacing },
      ],
    ),
  );
}
const expected = {
  'player-1': {
    position: { q: -2, r: 5 },
    facing: Facing.North,
    secondaryFacing: Facing.North,
  },
  'opponent-1': {
    position: { q: -2, r: -4 },
    facing: Facing.South,
    secondaryFacing: Facing.South,
  },
};

it.each([undefined, 'atlas-as7-d', 'vehicles:schrek-ppc-carrier'])(
  'starts %s at the same hex and facing in the AI, live state, setup events and replay',
  (ref) => {
    const hydration = roster(ref);
    const ai = new StandStillAIPlayer();
    const seen = jest.spyOn(ai, 'playMovementPhase');
    const { events } = new SimulationRunner(
      config.seed,
      undefined,
      undefined,
      () => ai,
      undefined,
      hydration,
    ).run({ ...config, turnLimit: 1 });
    const state = createInitialState(config, hydration);
    const recorded = deriveState(
      events[0].gameId,
      JSON.parse(JSON.stringify(events.slice(0, 1))),
    );
    expect(poses(recorded)).toEqual(expected);
    expect(poses(state)).toEqual(expected);
    expect(seen).toHaveBeenCalledTimes(2);
    for (const [unit] of seen.mock.calls) {
      expect(unit.position).toEqual(recorded.units[unit.unitId].position);
      expect(unit.facing).toBe(recorded.units[unit.unitId].facing);
    }
    for (const event of events.filter(
      (e) => e.turn === 0 && e.type === GameEventType.MovementDeclared,
    )) {
      const unit = recorded.units[event.actorId!];
      expect(event.payload).toMatchObject({
        from: unit.position,
        to: unit.position,
        facing: unit.facing,
        mpUsed: 0,
      });
    }
  },
);

it.each([undefined, 'atlas-as7-d'])(
  'plays %s from the serialized opening with matching movement origins and turn-end facings',
  (ref) => {
    const observed = new Map<number, ReturnType<typeof poses>>();
    const inv = new InvariantRunner();
    inv.register({
      name: 'observe-positions',
      description: 'capture completed moves',
      severity: 'warning',
      check: (s) => {
        // A destruction can end the last turn in the attack phase.
        observed.set(s.turn, poses(s));
        return [];
      },
    });
    const result = new SimulationRunner(
      config.seed,
      inv,
      undefined,
      undefined,
      undefined,
      roster(ref),
    ).run(config);
    const [first, ...tail]: typeof result.events = JSON.parse(
      JSON.stringify(result.events),
    );
    let replay = deriveState(first.gameId, [first]);
    let moved = 0;
    for (const event of tail) {
      if (event.type === GameEventType.MovementDeclared) {
        const payload = event.payload as { unitId: string; from: unknown };
        expect(payload.from).toEqual(replay.units[payload.unitId].position);
        moved++;
      }
      replay = applyEvent(replay, event);
      if (event.type === GameEventType.TurnEnded)
        expect(poses(replay)).toEqual(observed.get(event.turn));
    }
    expect(moved).toBeGreaterThan(0);
    expect(observed.size).toBe(result.turns);
    expect(tail.at(-1)?.type).toBe(GameEventType.GameEnded);
    // A deadly fall can end the battle after the last check. It turns the
    // unit but does not move it.
    const last = { ...observed.get(result.turns) };
    for (const event of tail) {
      if (event.turn !== result.turns || event.type !== GameEventType.UnitFell)
        continue;
      const { newFacing, unitId } = event.payload as IUnitFellPayload;
      last[unitId] = {
        ...last[unitId],
        facing: newFacing,
        secondaryFacing: newFacing,
      };
    }
    expect(poses(deriveState(first.gameId, result.events))).toEqual(last);
  },
);

it.each([3, 4, 5, 6, 7, 12])(
  'keeps generated and played objectives aligned on radius %i',
  (mapRadius) => {
    const generator = new ScenarioGenerator(
      createDefaultUnitWeights(),
      createDefaultTerrainWeights(),
    );
    for (const objectiveType of [
      ScenarioObjectiveType.Breakthrough,
      ScenarioObjectiveType.Defend,
      ScenarioObjectiveType.Capture,
    ]) {
      const input = {
        ...config,
        mapRadius,
        objectiveType,
        unitCount: { player: 3, opponent: 3 },
        turnLimit: 1,
      };
      const scenario = generator.generate(input, new SeededRandom(input.seed));
      const { events } = new SimulationRunner(
        config.seed,
        undefined,
        undefined,
        () => new StandStillAIPlayer(),
      ).run(input);
      const initial = deriveState(events[0].gameId, [events[0]]);
      const roster = Object.values(initial.units);
      const placement = ({
        position,
        facing,
        secondaryFacing,
      }: IGameState['units'][string]) => ({
        position,
        facing,
        secondaryFacing,
      });
      expect(Object.values(scenario.currentState.units).map(placement)).toEqual(
        roster.map(placement),
      );
      const positions = roster.map((u) => u.position);
      expect(new Set(positions.map((p) => p.q + ',' + p.r)).size).toBe(6);
      for (const position of positions)
        expect(hexDistance(position, { q: 0, r: 0 })).toBeLessThanOrEqual(
          mapRadius,
        );
      const opening = events[0].payload as IGameCreatedPayload;
      expect(opening.objectives).toEqual(scenario.currentState.objectives);
      expect(opening.config.victoryConditions).toEqual(
        scenario.config.victoryConditions,
      );
      expect(opening.config.victoryConditions).toEqual([objectiveType]);
      const markers = Object.keys(opening.objectives ?? {}).map(keyToCoord);
      expect(markers.length).toBeGreaterThan(0);
      for (const { r } of markers) {
        if (objectiveType === ScenarioObjectiveType.Capture)
          expect(positions.map((p) => p.r)).not.toContain(r);
        if (objectiveType === ScenarioObjectiveType.Defend)
          expect(
            roster
              .filter((u) => u.side === GameSide.Opponent)
              .map((u) => u.position.r),
          ).toContain(r);
        if (objectiveType === ScenarioObjectiveType.Breakthrough)
          expect(r).toBe(-mapRadius);
      }
    }
  },
);

it.each(MAP_PRESETS.map((mapPreset) => [mapPreset.id, mapPreset] as const))(
  'puts no objective where wheels cannot go on %s',
  (_, mapPreset) => {
    const refused: string[] = [];
    const shut: number[] = [];
    for (const objectiveType of [
      ScenarioObjectiveType.Breakthrough,
      ScenarioObjectiveType.Defend,
      ScenarioObjectiveType.Capture,
    ])
      for (let seed = 1; seed <= 40; seed++) {
        const mapRadius = seed % 2 ? 8 : 4;
        const input = {
          ...config,
          seed,
          mapRadius,
          objectiveType,
          mapPreset,
        };
        const { grid } = createRunnerBoard(input);
        const { objectives } = simulationDeployment(
          input,
          synthesizeGameUnits(input, undefined),
        );
        // The hexes wheels can drive onto from a neighbouring one.
        const driven = [...grid.hexes].flatMap(([key, { coord }]) =>
          hexNeighbors(coord).some(
            (from) =>
              grid.hexes.has(`${from.q},${from.r}`) &&
              getMovementStepCostBreakdown(grid, coord, 'wheeled', from)
                .blockedReason === undefined,
          )
            ? [key]
            : [],
        );
        const [marker] = Object.keys(objectives);
        expect(marker).toBeDefined();
        if (driven.length === 0) shut.push(seed);
        else if (!driven.includes(marker))
          refused.push(`${objectiveType} ${seed}: ${marker}`);
      }
    // One small jungle has no way for wheels anywhere.
    expect(new Set(shut)).toEqual(
      new Set(mapPreset.id === 'tropical_jungle' ? [30] : []),
    );
    expect(refused).toEqual([]);
  },
);

it('rejects a force that cannot fit before running the AI', () => {
  const factory = jest.fn(() => new StandStillAIPlayer());
  const input = {
    ...config,
    mapRadius: 1,
    unitCount: { player: 3, opponent: 1 },
  };
  expect(() =>
    new SimulationRunner(config.seed, undefined, undefined, factory).run(input),
  ).toThrow(/does not fit/);
  expect(factory).not.toHaveBeenCalled();
  expect(() =>
    new ScenarioGenerator(
      createDefaultUnitWeights(),
      createDefaultTerrainWeights(),
    ).generate(input, new SeededRandom(input.seed)),
  ).toThrow(/does not fit/);
});

it('flies aircraft from the hex and facing they deploy at', () => {
  const hydration = roster('aerospace:stuka-stu-k5');
  const { events } = new SimulationRunner(
    config.seed,
    undefined,
    undefined,
    () => new StandStillAIPlayer(),
    undefined,
    hydration,
  ).run({ ...config, turnLimit: 1 });
  expect(poses(createInitialState(config, hydration))).toEqual(expected);
  const flown = events.filter(
    ({ type }) => type === GameEventType.MovementDeclared,
  );
  expect(flown.map(({ payload }) => payload)).toEqual(
    expect.arrayContaining(
      Object.entries(expected).map(([unitId, { position }]) =>
        expect.objectContaining({
          unitId,
          from: position,
          flight: expect.anything(),
        }),
      ),
    ),
  );
});
