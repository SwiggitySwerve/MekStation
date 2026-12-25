/**
 * Physical attack planning under fog of war: the target list, selection,
 * inline preview and intent arrow read only units the viewer sees, in both the
 * early and the ordinary melee window, and a concealed adjacent enemy (and
 * any pod it carries) never surfaces. Rejected-order notices belong to the
 * attacker they were raised for.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/GameEngine';
import type { IGameSession, IUnitGameState } from '@/types/gameplay';

import { buildPhysicalAttackOptionsByTargetId } from '@/lib/battle-session/planning/physicalAttackOptions';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.combatFlows';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';

import { PhysicalAttackPanel } from '../PhysicalAttackPanel';

const ATTACKER = 'attacker';
const SPOTTER = 'spotter';
const VISIBLE = 'visible-enemy';
const CONCEALED = 'concealed-enemy';

function unitState(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  extra: Record<string, unknown> = {},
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
    ...extra,
  } as IUnitGameState;
}

function rosterUnit(id: string, name: string, side: GameSide) {
  return {
    id,
    name,
    side,
    unitRef: `${id}-ref`,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  };
}

enum MeleeWindow {
  Early = 'early',
  Ordinary = 'ordinary',
}

/**
 * Attacker at the origin with no sensor range, so it sees nothing itself.
 * A friendly spotter (range 2) sees the enemy east of the attacker but not
 * the one west of it. Both enemies are adjacent to the attacker.
 */
function buildSession(
  fogOfWar: boolean,
  window: MeleeWindow = MeleeWindow.Ordinary,
): IGameSession {
  const turnEvents =
    window === MeleeWindow.Early
      ? [
          {
            id: 'phase-1',
            type: GameEventType.PhaseChanged,
            sequence: 1,
            payload: {
              fromPhase: GamePhase.Movement,
              toPhase: GamePhase.PhysicalAttack,
            },
          },
        ]
      : [];
  return {
    id: 'session',
    config: { optionalRules: [], fogOfWar },
    units: [
      rosterUnit(ATTACKER, 'Attacker', GameSide.Player),
      rosterUnit(SPOTTER, 'Spotter', GameSide.Player),
      rosterUnit(VISIBLE, 'Visible Atlas', GameSide.Opponent),
      rosterUnit(CONCEALED, 'Concealed Locust', GameSide.Opponent),
    ],
    events: [],
    currentState: {
      phase: GamePhase.PhysicalAttack,
      ...(window === MeleeWindow.Early ? { sequencedTurns: true } : {}),
      turnEvents,
      units: {
        [ATTACKER]: unitState(
          ATTACKER,
          GameSide.Player,
          { q: 0, r: 0 },
          {
            sensorRange: 0,
          },
        ),
        [SPOTTER]: unitState(
          SPOTTER,
          GameSide.Player,
          { q: 3, r: 0 },
          {
            sensorRange: 2,
          },
        ),
        [VISIBLE]: unitState(VISIBLE, GameSide.Opponent, { q: 1, r: 0 }),
        [CONCEALED]: unitState(
          CONCEALED,
          GameSide.Opponent,
          { q: -1, r: 0 },
          {
            iNarcPods: [{ teamId: GameSide.Player, podType: 'homing' }],
          },
        ),
      },
    },
  } as unknown as IGameSession;
}

function seed(session: IGameSession, selectedUnitId = ATTACKER): void {
  useGameplayStore.setState({
    session,
    ui: { ...useGameplayStore.getState().ui, selectedUnitId },
  });
}

function targetTestIds(): string[] {
  return Array.from(
    document.querySelectorAll('[data-testid^="physical-attack-target-"]'),
  )
    .map((node) => node.getAttribute('data-testid') ?? '')
    .filter((id) => id !== 'physical-attack-target-list');
}

describe('PhysicalAttackPanel fog of war', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  it.each([MeleeWindow.Ordinary, MeleeWindow.Early])(
    'lists the visible adjacent enemy but never the concealed one or its pod (%s melee)',
    (window) => {
      seed(buildSession(true, window));
      render(<PhysicalAttackPanel />);

      expect(
        screen.getByTestId(`physical-attack-target-${VISIBLE}`),
      ).toHaveTextContent('Visible Atlas');
      expect(targetTestIds().some((id) => id.includes(CONCEALED))).toBe(false);
      expect(screen.queryByText(/Concealed Locust/)).not.toBeInTheDocument();
      expect(
        screen.getByTestId('physical-attack-phase-announcement'),
      ).toHaveTextContent('1 target in reach');
    },
  );

  it.each([MeleeWindow.Ordinary, MeleeWindow.Early])(
    'shows no options, forecast or intent for a concealed target already in the plan (%s melee)',
    (window) => {
      seed(buildSession(true, window));
      usePhysicalAttackPlanStore.setState({
        physicalAttackPlan: {
          ...usePhysicalAttackPlanStore.getState().physicalAttackPlan,
          targetUnitId: CONCEALED,
          attackType: 'punch',
          limb: 'leftArm',
        },
      });
      const onIntentChange = jest.fn();
      render(<PhysicalAttackPanel onIntentChange={onIntentChange} />);

      expect(
        screen.queryByTestId('physical-attack-preview'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('physical-forecast-confirm-button'),
      ).not.toBeInTheDocument();
      expect(
        document.querySelector(
          '[data-testid^="physical-attack-option-"]:not([data-testid="physical-attack-option-list"])',
        ),
      ).toBeNull();
      expect(
        screen.queryByTestId('physical-attack-inarc-pod-select'),
      ).not.toBeInTheDocument();
      expect(onIntentChange).not.toHaveBeenCalledWith(
        expect.objectContaining({ to: { q: -1, r: 0 } }),
      );
    },
  );

  it('keeps the visible target selectable with options and a forecast', () => {
    seed(buildSession(true));
    usePhysicalAttackPlanStore.setState({
      physicalAttackPlan: {
        ...usePhysicalAttackPlanStore.getState().physicalAttackPlan,
        targetUnitId: VISIBLE,
        attackType: 'punch',
        // The visible enemy stands on the right, past the left arm's arc.
        limb: 'rightArm',
      },
    });
    render(<PhysicalAttackPanel />);

    expect(
      screen.getByTestId('physical-attack-option-punch-rightArm'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('physical-attack-preview')).toHaveTextContent(
      'Visible Atlas',
    );
  });

  it('lists every adjacent enemy and pod when fog is off', () => {
    seed(buildSession(false));
    render(<PhysicalAttackPanel />);

    const ids = targetTestIds();
    expect(ids).toContain(`physical-attack-target-${VISIBLE}`);
    expect(ids).toContain(`physical-attack-target-${CONCEALED}`);
    expect(ids.filter((id) => id.includes(CONCEALED)).length).toBe(2);
  });
});

describe('buildPhysicalAttackOptionsByTargetId fog of war', () => {
  it('omits targets the viewer predicate hides and keeps the rest', () => {
    const session = buildSession(true);
    const byTarget = buildPhysicalAttackOptionsByTargetId({
      currentState: session.currentState,
      unitBindings: session.units,
      selectedUnitId: ATTACKER,
      combatGrid: null,
      isTargetHidden: (unitId) => unitId === CONCEALED,
    });

    expect(Object.keys(byTarget)).toEqual([VISIBLE]);
  });

  it('keeps every enemy when no predicate is given (full information)', () => {
    const session = buildSession(false);
    const byTarget = buildPhysicalAttackOptionsByTargetId({
      currentState: session.currentState,
      unitBindings: session.units,
      selectedUnitId: ATTACKER,
      combatGrid: null,
    });

    expect(Object.keys(byTarget).sort()).toEqual([CONCEALED, VISIBLE].sort());
  });
});

describe('PhysicalAttackPanel rejected-order notices', () => {
  it('drops a not-declared notice raised for one attacker when another attacker becomes active', () => {
    const session = buildSession(false);
    const fakeInteractive = {
      getSession: () => session,
      getGrid: () => null,
      getUnitWeapons: () => [],
    } as unknown as InteractiveSession;
    useGameplayStore.setState({ interactiveSession: fakeInteractive });
    seed(session);
    const lockedSession = {
      ...session,
      events: [
        {
          id: 'locked-1',
          type: GameEventType.PhysicalAttackLocked,
          sequence: 1,
          payload: { unitId: ATTACKER },
        },
      ],
    } as unknown as IGameSession;
    usePhysicalAttackPlanStore.setState({
      commitPhysicalAttack: () => lockedSession,
      physicalAttackPlan: {
        ...usePhysicalAttackPlanStore.getState().physicalAttackPlan,
        targetUnitId: VISIBLE,
        attackType: 'punch',
        // The visible enemy stands on the right, past the left arm's arc.
        limb: 'rightArm',
      },
    });
    render(<PhysicalAttackPanel />);

    fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));
    expect(
      screen.getByTestId('physical-attack-not-declared'),
    ).toBeInTheDocument();

    act(() => {
      useGameplayStore.setState({
        ui: { ...useGameplayStore.getState().ui, selectedUnitId: SPOTTER },
      });
    });
    expect(
      screen.queryByTestId('physical-attack-not-declared'),
    ).not.toBeInTheDocument();
  });

  beforeEach(() => {
    useGameplayStore.getState().reset();
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  it('drops a refusal raised for one attacker when another attacker becomes active', () => {
    const session = buildSession(false);
    const fakeInteractive = {
      getSession: () => session,
      getGrid: () => null,
      getUnitWeapons: () => [],
    } as unknown as InteractiveSession;
    useGameplayStore.setState({ interactiveSession: fakeInteractive });
    seed(session);
    usePhysicalAttackPlanStore.setState({
      commitPhysicalAttack: () => null,
      physicalAttackPlan: {
        ...usePhysicalAttackPlanStore.getState().physicalAttackPlan,
        targetUnitId: VISIBLE,
        attackType: 'punch',
        // The visible enemy stands on the right, past the left arm's arc.
        limb: 'rightArm',
      },
    });
    render(<PhysicalAttackPanel />);

    fireEvent.click(screen.getByTestId('physical-forecast-confirm-button'));
    expect(screen.getByTestId('physical-attack-refusal')).toBeInTheDocument();

    act(() => {
      useGameplayStore.setState({
        ui: { ...useGameplayStore.getState().ui, selectedUnitId: SPOTTER },
      });
    });
    expect(
      screen.queryByTestId('physical-attack-refusal'),
    ).not.toBeInTheDocument();
  });
});

describe('brushing off an iNARC pod', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  it('lets the player declare it from the row preview', () => {
    const session = buildSession(false);
    const units = session.currentState.units;
    seed({
      ...session,
      currentState: {
        ...session.currentState,
        units: {
          ...units,
          [VISIBLE]: {
            ...units[VISIBLE],
            iNarcPods: [{ teamId: GameSide.Player, podType: 'homing' }],
          },
        },
      },
    });
    render(<PhysicalAttackPanel />);
    const pod = targetTestIds().find((id) => id.includes('inarc-pod'));

    fireEvent.click(screen.getByTestId(String(pod)));
    fireEvent.click(
      screen.getAllByRole('button', { name: /^Show Brush.*preview$/i })[0],
    );

    expect(
      screen.getByTestId('physical-forecast-confirm-button'),
    ).toBeEnabled();
  });
});
