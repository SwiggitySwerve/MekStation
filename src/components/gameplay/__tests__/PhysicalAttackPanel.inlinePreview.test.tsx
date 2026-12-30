/**
 * The local battle's physical orders have no popup. A staged attack (a dock
 * command or hotkey, or a row's preview control) shows its forecast inline in
 * the Orders area and sends nothing. Only a Declare the player presses sends,
 * and the same draft is never sent twice against the same session.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/GameEngine';
import type { IGameSession } from '@/types/gameplay';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.physicalAttackPlan';
import { GamePhase, GameSide } from '@/types/gameplay';
import { createPhysicalAttackLockedEvent } from '@/utils/gameplay/gameEvents/statusPhysical';

import { PhysicalAttackPanel } from '../PhysicalAttackPanel';
import { rosterUnit, unitState } from './PhysicalAttackPanel.test-helpers';

const ATTACKER = 'attacker';
const TARGET = 'target';

function buildSession(attackerAbilities?: readonly string[]): IGameSession {
  return {
    id: 'inline-preview-session',
    config: { optionalRules: [], fogOfWar: false },
    units: [
      rosterUnit(ATTACKER, 'Attacker', GameSide.Player),
      rosterUnit(TARGET, 'Target Atlas', GameSide.Opponent),
    ],
    events: [],
    currentState: {
      phase: GamePhase.PhysicalAttack,
      turn: 1,
      turnEvents: [],
      units: {
        [ATTACKER]: unitState(
          ATTACKER,
          GameSide.Player,
          { q: 0, r: 0 },
          attackerAbilities ? { abilities: attackerAbilities } : {},
        ),
        // Directly ahead of the north-facing attacker.
        [TARGET]: unitState(TARGET, GameSide.Opponent, { q: 0, r: -1 }),
      },
    },
  } as unknown as IGameSession;
}

function seed(session: IGameSession = buildSession()): jest.Mock {
  const commitPhysicalAttack = jest.fn().mockReturnValue(null);
  useGameplayStore.setState({
    session,
    interactiveSession: {
      getSession: () => session,
      getGrid: () => null,
      getUnitWeapons: () => [],
      getUnitTonnage: () => 50,
      completePhysicalAttack: jest.fn(),
    } as unknown as InteractiveSession,
    ui: { ...useGameplayStore.getState().ui, selectedUnitId: ATTACKER },
  });
  usePhysicalAttackPlanStore.setState({ commitPhysicalAttack });
  return commitPhysicalAttack;
}

function plan() {
  return usePhysicalAttackPlanStore.getState().physicalAttackPlan;
}

function pickTarget(): void {
  fireEvent.click(screen.getByTestId(`physical-attack-target-${TARGET}`));
}

/** First row the rules allow, as `<attackType>-<limb|body>`. */
function firstEligibleRowKey(): string {
  const button = document.querySelector<HTMLButtonElement>(
    '[data-testid^="physical-attack-preview-toggle-"]:not(:disabled)',
  );
  expect(button).not.toBeNull();
  return button!
    .getAttribute('data-testid')!
    .replace('physical-attack-preview-toggle-', '');
}

const originalCommit =
  usePhysicalAttackPlanStore.getState().commitPhysicalAttack;

describe('PhysicalAttackPanel inline preview', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    usePhysicalAttackPlanStore.setState({
      commitPhysicalAttack: originalCommit,
    });
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  it('never renders a dialog: a staged command previews inline and sends nothing', () => {
    const commit = seed();
    render(<PhysicalAttackPanel />);
    expect(screen.queryByTestId('physical-attack-preview')).toBeNull();

    // The dock command and its hotkey stage through this store action.
    act(() => {
      usePhysicalAttackPlanStore
        .getState()
        .stagePhysicalAttackCommand(TARGET, 'punch', 'rightArm');
    });

    const preview = screen.getByTestId('physical-attack-preview');
    expect(preview).toHaveAccessibleName('Physical attack preview');
    expect(preview).not.toHaveAttribute('aria-modal');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('physical-attack-panel')).toContainElement(
      preview,
    );
    expect(preview).toHaveTextContent('Target Atlas');
    expect(preview).not.toHaveTextContent('Fall on miss');
    expect(
      within(preview).getByTestId('physical-forecast-tn'),
    ).toHaveTextContent(/TN \d+\+/);
    expect(commit).not.toHaveBeenCalled();
  });

  it('shows the risk of a missed kick with the damage at confirmation', () => {
    seed();
    render(<PhysicalAttackPanel />);
    pickTarget();
    const kick = screen.getByTestId(
      'physical-attack-preview-toggle-kick-leftLeg',
    );
    expect(kick).toHaveTextContent('Fall on miss');
    fireEvent.click(kick);
    expect(screen.queryByText('Choose an attack.')).toBeNull();
    const damage = screen.getByTestId('physical-forecast-damage-section');
    expect(damage).toHaveTextContent('Fall on miss');
    expect(damage).toHaveTextContent('Damage on hit');
    const hit = screen.getByTestId('physical-forecast-damage').parentElement!;
    expect(hit).toHaveTextContent('Damage on hit');
    expect(hit).not.toHaveTextContent('Fall on miss');
    expect(hit.nextElementSibling).toHaveTextContent('Fall on miss');
  });

  it('keeps the miss warning for a kick shortcut without a specified leg', () => {
    seed();
    render(<PhysicalAttackPanel />);
    act(() => {
      usePhysicalAttackPlanStore
        .getState()
        .stagePhysicalAttackCommand(TARGET, 'kick');
    });
    expect(screen.getByTestId('physical-attack-preview')).toHaveTextContent(
      'Fall on miss',
    );
  });

  it('opens and closes a row preview without sending, and names the region it controls', () => {
    const commit = seed();
    render(<PhysicalAttackPanel />);
    pickTarget();
    const row = firstEligibleRowKey();
    const toggle = screen.getByTestId(`physical-attack-preview-toggle-${row}`);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    const preview = screen.getByTestId('physical-attack-preview');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', preview.id);
    expect(plan().attackType).not.toBeNull();

    fireEvent.click(toggle);
    expect(screen.queryByTestId('physical-attack-preview')).toBeNull();
    expect(plan()).toMatchObject({ targetUnitId: TARGET, attackType: null });
    expect(commit).not.toHaveBeenCalled();
  });

  it('closes the preview on Escape and returns focus to the row control', () => {
    const commit = seed();
    render(<PhysicalAttackPanel />);
    pickTarget();
    const row = firstEligibleRowKey();
    const toggle = screen.getByTestId(`physical-attack-preview-toggle-${row}`);
    fireEvent.click(toggle);

    const close = screen.getByTestId('physical-forecast-back-button');
    close.focus();
    fireEvent.keyDown(close, { key: 'Escape' });

    expect(screen.queryByTestId('physical-attack-preview')).toBeNull();
    expect(toggle).toHaveFocus();
    expect(commit).not.toHaveBeenCalled();
  });

  it('confirms the chosen row exactly once', () => {
    const commit = seed();
    render(<PhysicalAttackPanel />);
    pickTarget();
    const row = firstEligibleRowKey();
    const declare = screen.getByTestId(`physical-attack-preview-toggle-${row}`);
    const [attackType, limb] = row.split(/-(?=[^-]+$)/);
    commit.mockImplementation(() => {
      expect(plan()).toMatchObject({
        targetUnitId: TARGET,
        attackType,
        limb: limb === 'body' ? null : limb,
      });
      return null;
    });

    fireEvent.click(declare);
    expect(commit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({ attackerId: ATTACKER }),
    );

    // A second press of the same order against the same session is dropped.
    fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('physical-attack-refusal')).toBeInTheDocument();
  });

  it('allows a fresh attempt after the player clears a refused preview and selects the row again', () => {
    const commit = seed();
    render(<PhysicalAttackPanel />);
    pickTarget();
    const row = firstEligibleRowKey();
    const declare = () =>
      screen.getByTestId(`physical-attack-preview-toggle-${row}`);
    fireEvent.click(declare());
    fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));
    expect(commit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('physical-forecast-back-button'));
    expect(screen.queryByTestId('physical-attack-preview')).toBeNull();
    fireEvent.click(declare());
    fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));
    expect(commit).toHaveBeenCalledTimes(2);
  });

  it('sends the previewed order from the preview Declare, once', () => {
    const commit = seed();
    usePhysicalAttackPlanStore
      .getState()
      .stagePhysicalAttackCommand(TARGET, 'kick', 'rightLeg');
    render(<PhysicalAttackPanel />);
    expect(commit).not.toHaveBeenCalled();

    const declare = screen.getByTestId('physical-forecast-confirm-button');
    fireEvent.click(declare);
    fireEvent.click(declare);

    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('accepts the same order again once the session has moved on', () => {
    const session = buildSession();
    const commit = seed(session);
    const moved = {
      ...session,
      events: [
        createPhysicalAttackLockedEvent(
          session.id,
          1,
          session.currentState.turn,
          'another-unit',
        ),
      ],
    };
    commit.mockReturnValueOnce(moved).mockReturnValue(null);
    usePhysicalAttackPlanStore
      .getState()
      .stagePhysicalAttackCommand(TARGET, 'kick', 'rightLeg');
    render(<PhysicalAttackPanel />);

    fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));
    expect(useGameplayStore.getState().session).toBe(moved);
    fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));

    expect(commit).toHaveBeenCalledTimes(2);
  });

  it('routes a Zweihander pilot through the preview before anything is sent', () => {
    const commit = seed(buildSession(['zweihander']));
    render(<PhysicalAttackPanel />);
    pickTarget();
    const declare = screen.getByTestId(
      'physical-attack-preview-toggle-punch-rightArm',
    );
    expect(declare).toBeEnabled();

    fireEvent.click(declare);
    expect(commit).not.toHaveBeenCalled();
    const toggle = screen.getByTestId('physical-forecast-zweihander-toggle');
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);
    expect(plan().twoHandedZweihander).toBe(true);
    commit.mockImplementation(() => {
      expect(plan().twoHandedZweihander).toBe(true);
      return null;
    });
    fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));

    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('clears the preview when the player skips', () => {
    const commit = seed();
    usePhysicalAttackPlanStore
      .getState()
      .stagePhysicalAttackCommand(TARGET, 'kick', 'rightLeg');
    render(<PhysicalAttackPanel />);
    expect(screen.getByTestId('physical-attack-preview')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('physical-attack-skip-button'));

    expect(screen.queryByTestId('physical-attack-preview')).toBeNull();
    expect(commit).not.toHaveBeenCalled();
  });
});
