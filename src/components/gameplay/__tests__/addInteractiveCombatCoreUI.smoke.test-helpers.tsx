/**
 * Per-change smoke test for `add-interactive-combat-core-ui`: selection swaps
 * by prop, attack rings and intent on the map, a damage event's log entry and
 * the record-sheet drawer on a narrow first render.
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
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.physicalAttackPlan';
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

type LayoutOptions = {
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
};

/** Demo data and inert handlers; call once to keep them stable across renders. */
function createLayoutProps() {
  return {
    onUnitSelect: jest.fn(),
    onAction: jest.fn(),
    isPlayerTurn: true,
    unitWeapons: createDemoWeapons(),
    maxArmor: createDemoMaxArmor(),
    maxStructure: createDemoMaxStructure(),
    pilotNames: createDemoPilotNames(),
    heatSinks: createDemoHeatSinks(),
    unitSpas: createDemoUnitSpas(),
    playerSide: GameSide.Player,
  };
}

/** `<GameplayLayout>` with demo data, for a first render or a rerender. */
function layoutElement(opts: LayoutOptions & { session: IGameSession }) {
  const demo = createLayoutProps();
  return (
    <GameplayLayout
      {...demo}
      session={opts.session}
      selectedUnitId={opts.selectedUnitId ?? null}
      onUnitSelect={opts.onUnitSelect ?? demo.onUnitSelect}
      unitWeapons={opts.unitWeapons ?? demo.unitWeapons}
      physicalAttackIntent={opts.physicalAttackIntent}
      validTargetIds={opts.validTargetIds}
      interactiveSession={opts.interactiveSession}
      resolveMovementHover={opts.resolveMovementHover}
      shellMode={opts.shellMode}
      gmIntervention={opts.gmIntervention}
    />
  );
}

/**
 * Convenience wrapper: renders `<GameplayLayout>` with demo data
 * and overridable selection. Keeps each scenario terse while
 * exercising the same prop surface the real page uses.
 */
function renderLayout(opts: LayoutOptions = {}) {
  const session = opts.session ?? createDemoSession();
  const onUnitSelect = opts.onUnitSelect ?? jest.fn();

  return {
    session,
    onUnitSelect,
    ...render(layoutElement({ ...opts, session, onUnitSelect })),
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

/** Render below the `lg:` breakpoint for the tests of the calling describe. */
function registerNarrowViewport(): void {
  /**
   * jsdom's default matchMedia mock (defined in jest.setup.js)
   * answers `matches: false` for every query — i.e., desktop. We
   * can't redefine the property (not configurable), so instead we
   * re-wire the existing jest.fn() implementation for this block
   * and restore it afterward. That keeps the global mock in place
   * for the rest of the suite.
   */
  const mmFn = window.matchMedia as jest.Mock;
  const originalImpl = mmFn.getMockImplementation();
  const originalInnerWidth = window.innerWidth;

  beforeEach(() => {
    mmFn.mockImplementation((query: string) => ({
      matches: /max-width:\s*1023/.test(query),
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));
    // innerWidth is read on initial state (SSR-safe fallback path);
    // push it below the breakpoint so the first render is narrow.
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 800,
    });
  });

  afterEach(() => {
    if (originalImpl) {
      mmFn.mockImplementation(originalImpl);
    } else {
      mmFn.mockReset();
    }
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: originalInnerWidth,
    });
  });
}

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
  createLayoutProps,
  createMinimalGrid,
  createSmallLaser,
  createWeaponPhaseSession,
  fireEvent,
  layoutElement,
  openUnitSheet,
  renderLayout,
  screen,
  sequenced,
  usePhysicalAttackPlanStore,
  registerNarrowViewport,
};

export type { IDamageAppliedPayload, IGameEvent, IGameSession };
