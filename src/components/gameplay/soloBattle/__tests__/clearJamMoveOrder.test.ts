/**
 * The battle screen offers a unit that clears a jam the moves the engine takes:
 * a walk, and no run or evade (MegaMek 48fcb2f64a1b MoveStep.java:2861-2869).
 */
import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { GamePhase, MovementType } from '@/types/gameplay';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachableEnvelope';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { MovementTraversalCommands } from '../../TacticalActionDock/commands/movementTraversalCommands';

const ARGUS = 'battlemechs/4-clan-invasion/advanced/Argus AGS-4D';

it('offers a unit clearing a jam a walk, and refuses a run in plain words', () => {
  const battle = catalogBattle(ARGUS, 4);
  const gun = battle.attacker.weapons.find(({ name }) => /rotary/i.test(name))!;
  battle.fire([gun.id], [1, 1], { [gun.id]: 'Burst6' });
  while (battle.session.getSession().currentState.phase !== GamePhase.Movement)
    battle.session.advancePhase();
  battle.session.giveUnitOrder('attacker', 'clear-jam');
  const session = battle.session.getSession();
  const unit = session.currentState.units.attacker;
  const raw = {
    walkMP: battle.attacker.walkMP,
    runMP: battle.attacker.runMP,
    jumpMP: 0,
  };
  const to = { q: unit.position.q, r: unit.position.r + 1 };
  const grid = createRecoveredGridFromSession(session);
  const capability = resolveRuntimeMovementCapability(unit, raw)!;
  // The planner on the battle screen asks this same check before it locks in.
  const check = (movementType: MovementType.Walk | MovementType.Run) =>
    validateCommittedMovement({
      grid,
      unit: { ...unit, facing: 3 },
      to,
      facing: 3,
      movementType,
      capability,
    }).valid;

  expect(check(MovementType.Walk)).toBe(true);
  expect(check(MovementType.Run)).toBe(false);
  expect(
    deriveReachableHexes(unit, MovementType.Run, grid, raw).filter(
      ({ reachable }) => reachable,
    ),
  ).toEqual([]);

  const [evade] = MovementTraversalCommands;
  const availability = evade.availability({
    phase: GamePhase.Movement,
    activeUnitId: 'attacker',
    canAct: true,
    movementCapability: resolveRuntimeMovementCapability(unit, raw),
  } as never);
  expect(availability).toMatchObject({
    available: false,
    reason: expect.stringContaining('clearing a jam'),
  });
});
