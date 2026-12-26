/**
 * The battle screen offers a unit that clears a jam the moves the engine takes:
 * a walk, and no run or evade (MegaMek 48fcb2f64a1b MoveStep.java:2861-2869).
 */
import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { GamePhase, MovementType } from '@/types/gameplay';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { MovementTraversalCommands } from '../../TacticalActionDock/commands/movementTraversalCommands';
import {
  previewMoveOrder,
  reachableDestinations,
} from '../soloBattleBoard.model';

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
  const capabilities = new Map([['attacker', raw]]);
  const to = { q: unit.position.q, r: unit.position.r + 1 };
  const preview = (type: MovementType.Walk | MovementType.Run) =>
    previewMoveOrder(
      session,
      capabilities,
      'attacker',
      to,
      unit.facing,
      type,
      createRecoveredGridFromSession(session),
      true,
    );

  expect(preview(MovementType.Walk).kind).toBe('accepted');
  expect(preview(MovementType.Run).kind).toBe('refused');
  expect(
    reachableDestinations(
      session,
      capabilities,
      'attacker',
      MovementType.Run,
      createRecoveredGridFromSession(session),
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
