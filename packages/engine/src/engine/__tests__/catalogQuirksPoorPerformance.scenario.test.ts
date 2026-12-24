/**
 * Poor Performance on a catalog unit, against the same unit read without the
 * quirk. MegaMek 48fcb2f64 MoveStep.java:2494-2498.
 */
import { GamePhase, MovementType } from '@/types/gameplay';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachableEnvelope';
import { unitSystemStatus } from '@/utils/gameplay/unitOrders';

import { createMinimalGrid } from '../GameEngine.helpers';
import { catalogBattle, type CatalogUnitFile } from './catalogBattle';
import { ATLAS, plain, reach, unit } from './catalogQuirks.test-helpers';

const NAME = 'Icarus ICR-1X';

/** The attacker in the movement phase after standing still for a turn. */
function inMovement(file: CatalogUnitFile) {
  const battle = catalogBattle(file, 12, ATLAS);
  const { session, attacker } = battle;
  reach(battle, GamePhase.Movement);
  reach(battle, GamePhase.WeaponAttack);
  reach(battle, GamePhase.Movement);
  const state = () => session.getSession().currentState.units[attacker.id];
  const runReach = () =>
    Math.max(
      0,
      ...deriveReachableHexes(
        state(),
        MovementType.Run,
        createMinimalGrid(20),
        session.getMovementCapability(attacker.id)!,
      )
        .filter((hex) => hex.reachable)
        .map((hex) => hex.mpCost),
    );
  return { ...battle, state, runReach };
}

it('cannot run after standing still, and can after spending all its walk MP', () => {
  const battle = inMovement(unit(NAME));
  const { session, attacker, state } = battle;
  const { walkMP, runMP } = attacker;
  expect(runMP).toBeGreaterThan(walkMP);
  expect(battle.runReach()).toBe(walkMP);
  expect(unitSystemStatus(state()).join()).toContain('Poor Performance');

  // A run past the walk is refused.
  const { q, r } = state().position;
  session.applyMovement(
    attacker.id,
    { q, r: r - walkMP - 1 },
    state().facing,
    MovementType.Run,
  );
  expect(state().position).toEqual({ q, r });

  // A turn that spends the whole walk lets it run the next one.
  session.applyMovement(
    attacker.id,
    { q, r: r - walkMP },
    state().facing,
    MovementType.Walk,
  );
  expect(state().position).toEqual({ q, r: r - walkMP });
  reach(battle, GamePhase.WeaponAttack);
  reach(battle, GamePhase.Movement);
  expect(battle.runReach()).toBe(runMP);
});

it('runs from a standstill without the quirk', () => {
  const battle = inMovement(plain(NAME));
  expect(battle.runReach()).toBe(battle.attacker.runMP);
});
