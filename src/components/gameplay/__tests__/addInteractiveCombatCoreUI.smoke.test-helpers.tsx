/**
 * Per-change smoke test for `add-interactive-combat-core-ui`.
 *
 * Covers the four integration scenarios:
 *   12.1 Clicking two different tokens in sequence swaps the action
 *        panel content.
 *   12.2 Emitting a phase change advances the phase tracker.
 *   12.3 Emitting a damage event adds an event log entry.
 *   12.4 Resizing the viewport below 1024px collapses the action
 *        panel into a drawer.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { PhysicalAttackIntent } from '@/components/gameplay/PhysicalAttackPanel';
import type { IGmTacticalInterventionSurface } from '@/components/gameplay/TacticalActionDock';
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

import {
  createDemoHeatSinks,
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoSession,
  createDemoUnitSpas,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import {
  GameplayLayout,
  type GameplayLayoutProps,
} from '@/components/gameplay/GameplayLayout';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.combatFlows';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameSession,
  type IHexGrid,
  type IWeaponStatus,
} from '@/types/gameplay';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** Apply both dimensions in the same resize, as the browser does. */
export function resizeBattle(width: number, height: number): void {
  act(() => {
    Object.defineProperties(window, {
      innerWidth: { configurable: true, writable: true, value: width },
      innerHeight: { configurable: true, writable: true, value: height },
    });
    window.dispatchEvent(new Event('resize'));
  });
}

/**
 * Convenience wrapper: renders `<GameplayLayout>` with demo data
 * and overridable selection. Keeps each scenario terse while
 * exercising the same prop surface the real page uses.
 */
function renderLayout(
  opts: {
    session?: IGameSession;
    selectedUnitId?: string | null;
    onUnitSelect?: (id: string | null) => void;
    physicalAttackIntent?: PhysicalAttackIntent | null;
    validTargetIds?: readonly string[];
    unitWeapons?: Record<string, readonly IWeaponStatus[]>;
    interactiveSession?: InteractiveSession;
    resolveMovementHover?: GameplayLayoutProps['resolveMovementHover'];
    shellMode?: ShellMode;
    gmIntervention?: IGmTacticalInterventionSurface;
  } = {},
) {
  const session = opts.session ?? createDemoSession();
  const selectedUnitId = opts.selectedUnitId ?? null;
  const onUnitSelect = opts.onUnitSelect ?? jest.fn();
  const unitWeapons = opts.unitWeapons ?? createDemoWeapons();

  return {
    session,
    onUnitSelect,
    ...render(
      <GameplayLayout
        session={session}
        selectedUnitId={selectedUnitId}
        onUnitSelect={onUnitSelect}
        onAction={jest.fn()}
        isPlayerTurn={true}
        unitWeapons={unitWeapons}
        maxArmor={createDemoMaxArmor()}
        maxStructure={createDemoMaxStructure()}
        pilotNames={createDemoPilotNames()}
        heatSinks={createDemoHeatSinks()}
        unitSpas={createDemoUnitSpas()}
        physicalAttackIntent={opts.physicalAttackIntent}
        validTargetIds={opts.validTargetIds}
        interactiveSession={opts.interactiveSession}
        resolveMovementHover={opts.resolveMovementHover}
        shellMode={opts.shellMode}
        gmIntervention={opts.gmIntervention}
        playerSide={GameSide.Player}
      />,
    ),
  };
}

function createInteractiveSessionStub(
  session: IGameSession,
  gridOverride?: IHexGrid,
): InteractiveSession {
  const grid = gridOverride ?? createMinimalGrid(session.config.mapRadius);

  return {
    getGrid: () => grid,
    getMovementCapability: () => ({ walkMP: 4, runMP: 6, jumpMP: 0 }),
    declareWithdrawal: jest.fn(),
    concede: jest.fn(),
    isGameOver: () => false,
    getSession: () => session,
  } as unknown as InteractiveSession;
}

/** The same battle in the sequenced turns that new battles use. */
function sequenced(session: IGameSession): IGameSession {
  return {
    ...session,
    currentState: { ...session.currentState, sequencedTurns: true },
  };
}

/**
 * Every battle opens in the one screen: new ones in sequenced turns, and saves
 * from before them in six phases without `sequencedTurns`.
 */
const BATTLE_KINDS: readonly (readonly [
  string,
  (session: IGameSession) => IGameSession,
])[] = [
  ['a sequenced battle', sequenced],
  ['an old save', (session) => session],
];

/**
 * Open a unit's sheet as the player does: from the turn order, or without an id
 * from the acting unit's own button. The turn order needs the session in the
 * store, as on the game page.
 */
function openUnitSheet(unitId?: string): HTMLElement {
  const panel = screen.getByTestId('compact-panel');
  if (unitId) {
    fireEvent.click(screen.getByTestId('compact-status'));
    fireEvent.click(screen.getByTestId(`rail-unit-${unitId}`));
  }
  if (panel.dataset.battlePanel !== 'unit') {
    // An ally in the turn order only takes the camera; its button is next.
    if (unitId)
      expect(panel.closest('[data-battle-root]')).toHaveAttribute(
        'data-focus-unit',
        unitId,
      );
    // A phone has the button in the team list.
    if (!screen.queryByTestId('compact-unit'))
      fireEvent.click(screen.getByTestId('compact-focus'));
    fireEvent.click(screen.getByTestId('compact-unit'));
  }
  expect(panel).toHaveAttribute('data-battle-panel', 'unit');
  return panel;
}

function createSmallLaser(): IWeaponStatus {
  return {
    id: 'small-laser',
    name: 'Small Laser',
    location: 'right_arm',
    destroyed: false,
    firedThisTurn: false,
    heat: 1,
    damage: 3,
    ranges: { short: 1, medium: 2, long: 3 },
  };
}

function createWeaponPhaseSession(targetQ: number): IGameSession {
  const session = createDemoSession();

  return {
    ...session,
    currentState: {
      ...session.currentState,
      phase: GamePhase.WeaponAttack,
      units: {
        ...session.currentState.units,
        'unit-player-1': {
          ...session.currentState.units['unit-player-1'],
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        'unit-opponent-1': {
          ...session.currentState.units['unit-opponent-1'],
          position: { q: targetQ, r: 0 },
        },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 12.1 — Token selection swaps action panel content
// ---------------------------------------------------------------------------

export {
  BATTLE_KINDS,
  GameEventType,
  GamePhase,
  GameSide,
  GameplayLayout,
  act,
  createDemoHeatSinks,
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoSession,
  createDemoUnitSpas,
  createDemoWeapons,
  createInteractiveSessionStub,
  createMinimalGrid,
  createSmallLaser,
  createWeaponPhaseSession,
  fireEvent,
  openUnitSheet,
  renderLayout,
  screen,
  sequenced,
  usePhysicalAttackPlanStore,
};

export type { IDamageAppliedPayload, IGameEvent, IGameSession };
