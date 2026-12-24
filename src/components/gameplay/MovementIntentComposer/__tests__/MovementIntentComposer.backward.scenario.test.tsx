/**
 * The player's own battle: an Atlas AS7-D (walk 3) is told to walk backwards,
 * sent to a hex behind it, and still faces its enemy after Lock In.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import {
  catalogBattle,
  type ICatalogBattle,
} from '@/engine/__tests__/catalogBattle';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  Facing,
  GameEventType,
  GamePhase,
  type IHexCoordinate,
  type IMovementDeclaredPayload,
  type ITacticalCommandContext,
} from '@/types/gameplay';

import { useGameMovementPlanning } from '../../battleMovement/useGameMovementPlanning';
import { MovementIntentComposer } from '../MovementIntentComposer';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
type Planning = ReturnType<typeof useGameMovementPlanning>;

/** The map's planning hook and the order panel, as the battle screen joins them. */
function Orders({
  battle,
  onPlan,
}: {
  readonly battle: ICatalogBattle;
  readonly onPlan: (plan: Planning) => void;
}): React.ReactElement {
  const session = useGameplayStore((state) => state.session)!;
  const unit = session.currentState.units.attacker;
  const plan = useGameMovementPlanning({
    session,
    interactiveSession: battle.session,
    phase: GamePhase.Movement,
    selectedUnitId: 'attacker',
    handleInteractiveHexClick: jest.fn(),
  });
  onPlan(plan);
  const commandContext: ITacticalCommandContext = {
    activeUnitId: unit.id,
    selectedUnitId: unit.id,
    targetUnitId: null,
    hoveredHex: null,
    phase: GamePhase.Movement,
    canAct: true,
    activeUnitProne: false,
    activeUnitHullDown: false,
    activeUnitHeat: 0,
    movementCapability: plan.capability,
  };
  return (
    <MovementIntentComposer
      context={{
        active: plan.composerActive,
        budgetOptions: plan.budgetOptions,
        finalFacing: plan.finalFacing,
        capability: plan.capability,
        unit,
        commandContext,
        startHex: unit.position,
        startFacing: unit.facing,
        movementHeatProfile: 'mek',
        session,
      }}
    />
  );
}

function open() {
  const battle = catalogBattle(ATLAS, 3);
  do battle.session.advancePhase();
  while (battle.session.getSession().currentState.phase !== GamePhase.Movement);
  const session = battle.session.getSession();
  useGameplayStore.getState().reset();
  useGameplayStore.setState((state) => ({
    session,
    interactiveSession: battle.session,
    ui: { ...state.ui, selectedUnitId: 'attacker' },
  }));
  let plan!: Planning;
  render(<Orders battle={battle} onPlan={(next) => (plan = next)} />);
  const { position } = session.currentState.units.attacker;
  const behind = (hexes: number): IHexCoordinate => ({
    q: position.q,
    r: position.r + hexes,
  });
  return { battle, plan: () => plan, behind };
}

const toggle = () => screen.getByRole('button', { name: 'Walk Backwards' });
const modes = (plan: Planning) =>
  plan.budgetOptions?.filter((b) => b.affordable).map((b) => b.mode);

describe('ordering a walk backwards', () => {
  it('backs the unit away without turning it', () => {
    const { battle, plan, behind } = open();
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(plan().finalFacing).toBe(Facing.North);

    act(() => plan().handleHexClick(behind(3)));
    expect(plan().finalFacing).toBe(Facing.North);
    expect(modes(plan())).toEqual(['walk']);

    fireEvent.click(screen.getByTestId('budget-option-walk'));
    fireEvent.click(screen.getByTestId('movement-lock-in-btn'));
    const { events, currentState } = battle.session.getSession();
    const declared = events.findLast(
      ({ type }) => type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    expect(declared).toMatchObject({
      unitId: 'attacker',
      to: behind(3),
      facing: Facing.North,
      backward: true,
      mpUsed: 3,
    });
    expect(currentState.units.attacker.movedBackwardThisTurn).toBe(true);
    expect(useGameplayStore.getState().movementIntent.backward).toBeUndefined();
  });

  it('ends on the facing picked on the map', () => {
    const { battle, plan, behind } = open();
    fireEvent.click(toggle());
    act(() => plan().handleHexClick(behind(2)));
    act(() => plan().handleFacingSelect(Facing.Northwest));
    expect(plan().finalFacing).toBe(Facing.Northwest);
    fireEvent.click(screen.getByTestId('budget-option-walk'));
    fireEvent.click(screen.getByTestId('movement-lock-in-btn'));
    expect(battle.session.getSession().currentState.units.attacker).toEqual(
      expect.objectContaining({
        position: behind(2),
        facing: Facing.Northwest,
      }),
    );
  });

  it('backs out one hex and walks on as one move', () => {
    const { battle, plan, behind } = open();
    fireEvent.click(toggle());
    act(() => plan().handleHexClick(behind(1)));
    fireEvent.click(toggle());
    // The backward leg stays and the unit still faces its enemy.
    expect(plan().composedLegs).toHaveLength(1);
    expect(plan().finalFacing).toBe(Facing.North);

    const next = { q: behind(0).q + 1, r: behind(0).r };
    act(() => plan().handleHexClick(next));
    expect(plan().composedLegs).toHaveLength(2);
    expect(plan().finalFacing).toBe(Facing.Northeast);
    expect(modes(plan())).toEqual(['walk']);

    fireEvent.click(screen.getByTestId('budget-option-walk'));
    fireEvent.click(screen.getByTestId('movement-lock-in-btn'));
    const declared = battle.session
      .getSession()
      .events.findLast(({ type }) => type === GameEventType.MovementDeclared)
      ?.payload as IMovementDeclaredPayload;
    expect(declared).toMatchObject({
      to: next,
      facing: Facing.Northeast,
      backwardHexes: [1],
      mpUsed: 3,
      hexesMoved: 1,
    });
  });
});
