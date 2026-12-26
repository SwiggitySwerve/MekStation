import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import { selectRouteCheckedBudgetOptions } from '@/lib/battle-session/planning/movementIntent';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  TerrainType,
  type IMovementIntentState,
  type IMovementCapability,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { setHex } from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';
import { declaredMovementHeatForUnit } from '@/utils/gameplay/movement/declaredHeat';
import { chooseFirstMover } from '@/utils/gameplay/turnSequence';

function fixture(
  distance = 3,
  facing: Facing = Facing.Northeast,
  bend = false,
) {
  const config = {
    mapRadius: 8,
    turnLimit: 10,
    optionalRules: [],
    victoryConditions: ['elimination'],
    seed: 12,
  };
  const game = startGame(
    createGameSession(
      config,
      [turnUnit('p', { unitType: UnitType.BATTLEMECH }), turnUnit('o')],
      { id: 'route-risks', sequencedTurns: true },
    ),
    GameSide.Player,
  );
  const rolled = rollInitiative(game, undefined, () => 4);
  const session = advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
  const unit = session.currentState.units.p;
  const from = unit.position;
  const capability: IMovementCapability = {
    walkMP: 5,
    runMP: 8,
    jumpMP: 5,
    movementMode: 'walk',
    movementHeatProfile: 'mek',
  };
  // With a bend the last step goes northeast, after a turn on the pavement.
  const path = Array.from({ length: distance }, (_, i) => ({
    q: from.q + (bend && i === distance - 1 ? 1 : 0),
    r: from.r - i - 1,
  }));
  const paved = path[path.length - (bend ? 2 : 1)];
  const turnCost = facing === Facing.North ? 0 : 1;
  const to = path[path.length - 1];
  const grid = setHex(
    createHexGrid({ radius: 8 }),
    paved,
    TerrainType.Pavement,
  );
  const intent: IMovementIntentState = {
    items: [
      {
        kind: 'locomotion',
        legs: [
          {
            from: { hex: from, facingChange: 0 },
            to: { hex: to, facingChange: 0 },
            path,
            mpCost: distance + (bend ? turnCost : 0),
          },
        ],
        finalFacing: facing,
        finalFacingMpCost: bend ? 0 : turnCost,
      },
    ],
    lockedMode: null,
  };
  const options = () =>
    selectRouteCheckedBudgetOptions(
      intent,
      { session, unit, unitId: unit.id, currentHeat: unit.heat, capability },
      { grid },
    );
  const commit = (movementType: MovementType) =>
    applyInteractiveSessionMovement({
      session,
      grid,
      movementByUnit: new Map([[unit.id, capability]]),
      unitId: unit.id,
      to,
      facing,
      movementType,
      path: [from, ...path],
      // The skid roll passes; a failed one ends in a fall that turns the unit.
      diceRoller: () => ({
        dice: [6, 6],
        total: 12,
        isSnakeEyes: false,
        isBoxcars: true,
      }),
    });
  return { session, options, commit, paved };
}

it('forecasts a turn on paved ground for Run only, with the exact declaration cost and actual trigger', () => {
  const { session, options, commit, paved } = fixture(
    3,
    Facing.Northeast,
    true,
  );
  const before = JSON.stringify(session);
  const modes = options();
  expect(options()).toEqual(modes);
  expect(JSON.stringify(session)).toBe(before);
  const run = modes.find((option) => option.mode === MovementType.Run);
  const walk = modes.find((option) => option.mode === MovementType.Walk);
  const jump = modes.find((option) => option.mode === MovementType.Jump);
  expect(walk).toMatchObject({
    affordable: true,
    checks: [],
    evasion: 1,
    attackerToHitModifier: 1,
  });
  expect(run).toMatchObject({
    affordable: true,
    evasion: 1,
    attackerToHitModifier: 2,
  });
  expect(jump).toMatchObject({
    affordable: true,
    checks: [],
    evasion: 2,
    attackerToHitModifier: 3,
  });
  expect(run?.checks).toHaveLength(1);
  const result = commit(MovementType.Run);
  const rolls = result.events.filter(
    (e) => e.type === GameEventType.PSRTriggered,
  );
  expect(rolls).toHaveLength(1);
  const triggered = rolls[0].payload as {
    reason: string;
    additionalModifier: number;
  };
  expect(run?.checks?.[0]).toMatchObject({
    hex: paved,
    reason: triggered.reason,
    additionalModifier: triggered.additionalModifier,
    targetNumber: 5 + triggered.additionalModifier,
  });
  expect(declaredMovementHeatForUnit(result.events, 'p')).toBe(
    run?.heatGenerated,
  );
  expect(result.currentState.units.p.facing).toBe(Facing.Northeast);
  expect(
    commit(MovementType.Walk).events.filter(
      (e) => e.type === GameEventType.PSRTriggered,
    ),
  ).toHaveLength(0);
});

it('spending an extra MP to turn does not give the next displacement bonus', () => {
  const { options } = fixture(2);
  expect(options().find((o) => o.mode === MovementType.Run)).toMatchObject({
    ledgerMp: 3,
    evasion: 0,
  });
});

it.each([
  ['running straight over the pavement', Facing.North],
  ['a turn that ends the run on the pavement', Facing.Northeast],
])('%s has no skid check', (_name, facing) => {
  const { options, commit } = fixture(3, facing);
  expect(options().find((o) => o.mode === MovementType.Run)).toMatchObject({
    evasion: 1,
    checks: [],
  });
  expect(
    commit(MovementType.Run).events.filter(
      (e) => e.type === GameEventType.PSRTriggered,
    ),
  ).toHaveLength(0);
});
