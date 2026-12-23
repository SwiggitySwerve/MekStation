import { Facing } from '@/types/gameplay';

import {
  overlayUnitStates,
  tacticalMapCombatSession,
} from '../tactical-map.combat-scenarios.core';
import { createTacticalMapUnitStateFromToken } from '../tactical-map.fixture-helpers';
import {
  tacticalMapCombatState,
  tacticalMapTokens,
} from '../tactical-map.fixtures';

describe('tactical map scenario placement', () => {
  it('places an untwisted attacker facing the direction on the board', () => {
    const unit = tacticalMapCombatSession().currentState.units.attacker;
    expect(unit.facing).toBe(Facing.Northeast);
    expect(unit.secondaryFacing).toBe(unit.facing);
  });

  it('keeps an explicit torso facing from the board token', () => {
    const token = { ...tacticalMapTokens[0], secondaryFacing: Facing.North };
    const unit = createTacticalMapUnitStateFromToken(token);
    const placed = overlayUnitStates(
      { attacker: { ...unit, secondaryFacing: Facing.Northeast } },
      { attacker: unit },
    );
    expect(placed.attacker.secondaryFacing).toBe(Facing.North);
  });

  it('resolves a relative twist without inheriting the initial north facing', () => {
    const unit = tacticalMapCombatState.units.attacker;
    const placed = overlayUnitStates(
      { attacker: { ...unit, secondaryFacing: Facing.North } },
      { attacker: { ...unit, torsoTwist: 'left' } },
    );
    expect(placed.attacker.secondaryFacing).toBe(Facing.Southeast);
  });
});
