/**
 * Physical Attack planning layout: usable physical actions come before the
 * locked weapon list, and the empty state gives one direction only.
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';
import type { IGameSession, IUnitGameState } from '@/types/gameplay';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.physicalAttackPlan';
import {
  Facing,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';

import { CombatPlanningPanel } from '../CombatPlanningPanel';
import { PhysicalAttackPlanningSection } from '../CombatPlanningPanel.sections';
import { lrm10 } from './lrm10.fixtures';

function unitState(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
): IUnitGameState {
  return {
    id,
    side,
    position,
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  };
}

function seed(
  enemyPosition: { q: number; r: number },
  combatState?: IUnitGameState['combatState'],
): ISelectedUnitProjection {
  const attackerState = {
    ...unitState('attacker', GameSide.Player, { q: 0, r: 0 }),
    combatState,
  };
  const unit = {
    id: 'attacker',
    name: 'Attacker',
    side: GameSide.Player,
    unitRef: 'attacker-ref',
    pilotRef: 'attacker-pilot',
    gunnery: 4,
    piloting: 5,
  };
  const session = {
    id: 'session',
    config: { optionalRules: [] },
    units: [
      unit,
      { ...unit, id: 'enemy', name: 'Enemy', side: GameSide.Opponent },
    ],
    events: [],
    currentState: {
      phase: GamePhase.PhysicalAttack,
      units: {
        attacker: attackerState,
        enemy: unitState('enemy', GameSide.Opponent, enemyPosition),
      },
    },
  } as unknown as IGameSession;
  useGameplayStore.setState({
    session,
    ui: { ...useGameplayStore.getState().ui, selectedUnitId: 'attacker' },
  });
  return { id: 'attacker', unit, state: attackerState };
}

function renderSection(selected: ISelectedUnitProjection): void {
  render(
    <PhysicalAttackPlanningSection
      className=""
      selected={selected}
      attackPlan={{
        targetUnitId: null,
        selectedWeapons: [],
        weaponModeError: null,
      }}
      weapons={[lrm10]}
    />,
  );
}

function precedes(first: HTMLElement, second: HTMLElement): boolean {
  return Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

describe('PhysicalAttackPlanningSection layout', () => {
  it('does not reopen a second movement panel for an already moved selection', () => {
    seed({ q: 0, r: 1 });
    const session = useGameplayStore.getState().session!;
    const state = session.currentState;
    useGameplayStore.setState({
      session: {
        ...session,
        currentState: {
          ...state,
          phase: GamePhase.Movement,
          units: {
            ...state.units,
            attacker: {
              ...state.units.attacker,
              movementThisTurn: MovementType.Walk,
              hexesMovedThisTurn: 1,
            },
          },
        },
      },
    });
    const { container } = render(<CombatPlanningPanel />);
    expect(container).toBeEmptyDOMElement();
  });

  beforeEach(() => {
    useGameplayStore.getState().reset();
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  it('puts Skip ahead of the locked weapons and gives one empty-state direction', () => {
    renderSection(seed({ q: 5, r: 0 }));

    const skip = screen.getByTestId('physical-attack-skip-button');
    const locked = screen.getByTestId('weapon-list-locked');
    expect(precedes(skip, locked)).toBe(true);
    expect(locked).toHaveAttribute('aria-disabled', 'true');
    expect(
      locked.closest('details')?.querySelector('summary'),
    ).toHaveTextContent('Weapons (Locked)');
    expect(screen.getByTestId('physical-attack-empty')).toHaveTextContent(
      'No valid melee targets in reach',
    );
    expect(screen.queryByText(/Tap a target below/)).not.toBeInTheDocument();
    expect(
      screen.getByTestId('physical-attack-phase-announcement'),
    ).toHaveTextContent('no eligible targets in reach');
  });

  it("tells a squad that a leg attack needs the 'Mech's own hex", () => {
    const squad = {
      kind: 'squad',
      state: { unitId: 'attacker', squadSize: 1, troopers: [] },
    } as unknown as IUnitGameState['combatState'];
    renderSection(seed({ q: 1, r: 0 }, squad));

    expect(screen.getByText(/in this squad's own hex/)).toBeInTheDocument();
    expect(screen.queryByText(/Tap a target below/)).not.toBeInTheDocument();
  });

  it('keeps the pick-a-target direction and target list ahead of the locked weapons when an enemy is adjacent', () => {
    renderSection(seed({ q: 1, r: 0 }));

    expect(screen.getByText(/Tap a target below/)).toBeInTheDocument();
    const targets = screen.getByTestId('physical-attack-target-list');
    expect(precedes(targets, screen.getByTestId('weapon-list-locked'))).toBe(
      true,
    );
    expect(
      screen.queryByTestId('physical-attack-empty'),
    ).not.toBeInTheDocument();
  });
});
