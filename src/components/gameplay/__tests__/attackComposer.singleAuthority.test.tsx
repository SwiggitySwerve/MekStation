/**
 * Single Attack Authority (change `attack-phase-intent-composer`, phase 4,
 * design D9): while the composer is active no second surface can mutate
 * `attackPlan` or commit declarations —
 *
 *  - the command registry drops `weapon.fire-volley` / `weapon.clear-attacks`
 *    and reroutes `weapon.declare-attack` into composer state (context menus
 *    mirror the registry, so menus inherit the same routing);
 *  - the rerouted declare command commits a `composer-focus-target` action
 *    whose handler focuses the working target — never a declaration;
 *  - the composer owns the weapon phase and CombatPlanningPanel stays hidden.
 */

import { act, render } from '@testing-library/react';
import React from 'react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase, type ITacticalCommandContext } from '@/types/gameplay';

import { CombatPlanningPanel } from '../CombatPlanningPanel';
import { buildWeaponAttackCommands } from '../TacticalActionDock/commands/weaponAttackCommands';
import { buildCommandRegistry } from '../TacticalActionDock/useCommandRegistry';

function ctx(
  overrides: Partial<ITacticalCommandContext> = {},
): ITacticalCommandContext {
  return {
    activeUnitId: 'a1',
    selectedUnitId: 'a1',
    targetUnitId: 't1',
    hoveredHex: null,
    phase: GamePhase.WeaponAttack,
    canAct: true,
    ...overrides,
  } as ITacticalCommandContext;
}

describe('Single Attack Authority (D9)', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    useGameplayStore.getState().clearAttackIntent();
  });

  it('registry drops fire/clear and reroutes declare into the composer while active', () => {
    const composerCommands = buildWeaponAttackCommands(
      ctx({ attackComposerActive: true }),
    );
    expect(composerCommands.map((command) => command.id)).toEqual([
      'weapon.declare-attack',
    ]);

    const commit = composerCommands[0].commit(
      ctx({ attackComposerActive: true }),
    );
    expect(commit.actionId).toBe('composer-focus-target');
    expect(commit.payload).toMatchObject({ targetUnitId: 't1' });

    // Legacy (composer inactive) keeps the full family — regression guard.
    expect(buildWeaponAttackCommands(ctx()).map((c) => c.id)).toEqual([
      'weapon.declare-attack',
      'weapon.fire-volley',
      'weapon.clear-attacks',
    ]);
  });

  it('registry withholds the immediate torso twist while the composer drafts the twist', () => {
    const composerIds = buildCommandRegistry(
      ctx({ attackComposerActive: true }),
      'combat',
    ).map((command) => command.id);
    expect(composerIds).not.toContain('facing.torso-twist');

    // Legacy (composer inactive) keeps the dock twist — regression guard.
    expect(
      buildCommandRegistry(ctx(), 'combat').map((command) => command.id),
    ).toContain('facing.torso-twist');
  });

  it('composer-focus-target action focuses the working target and never touches attackPlan', () => {
    const before = useGameplayStore.getState().attackPlan;
    // handleAction ignores every action until a session is loaded.
    act(() => {
      useGameplayStore.setState({
        session: {
          currentState: { phase: GamePhase.WeaponAttack, units: {} },
          units: [],
        } as never,
      });
    });
    act(() =>
      useGameplayStore
        .getState()
        .handleAction('composer-focus-target', { targetUnitId: 't1' }),
    );
    const after = useGameplayStore.getState();
    expect(after.attackIntent.focusedTargetId).toBe('t1');
    expect(after.attackIntent.assignments).toEqual([]);
    expect(after.attackPlan).toEqual(before);
  });

  it('CombatPlanningPanel renders nothing during the weapon-attack phase', () => {
    // Force a weapon-attack session shell + a selected unit so the panel
    // reaches its phase switch (not the early no-selection null).
    act(() => {
      useGameplayStore.setState({
        session: {
          currentState: {
            phase: GamePhase.WeaponAttack,
            units: { a1: { position: { q: 0, r: 0 } } },
          },
          units: [{ id: 'a1', name: 'Attacker' }],
        } as never,
        ui: {
          ...useGameplayStore.getState().ui,
          selectedUnitId: 'a1',
        },
      });
    });

    const { container } = render(<CombatPlanningPanel weapons={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
