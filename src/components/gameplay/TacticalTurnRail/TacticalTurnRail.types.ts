/**
 * TacticalTurnRail prop types.
 *
 * Separated from the component so tests and stories can import them without
 * pulling in React, which keeps the type surface clean.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 *   "Tactical Turn Order Rail" ADDED requirement
 *   "Phase Progression Controls" ADDED requirement
 */

import type { ReactNode } from 'react';

import type { IPhaseQueueProjection, IPhaseBlocker } from '@/hooks/gameplay';
import type {
  GamePhase,
  GameSide,
  MoraleLevel,
} from '@/types/gameplay/GameSessionCoreTypes';
import type { IUnitGameState } from '@/types/gameplay/GameSessionStateTypes';
import type { IGameUnit } from '@/types/gameplay/GameSessionUnitTypes';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

export type { IPhaseQueueProjection, IPhaseBlocker };

/**
 * Classification of a unit's current activation status within the rail.
 *
 * Drives the visual treatment (color, icon, opacity) of a rail token.
 */
export type UnitRailStatus =
  | 'active' // it is this unit's turn RIGHT NOW
  | 'upcoming' // the phase queue still waits on it (Pending)
  | 'completed' // the phase queue no longer waits on it (Moved / Done)
  | 'standby' // phase has no per-unit activations, or progress is unknown
  | 'skipped' // shutdown/ejected/unconscious — cannot act this phase
  | 'destroyed' // unit is dead
  | 'withdrawn'; // retreated or withdrawing

/**
 * Per-unit data the rail renders.
 */
export interface IRailUnit {
  readonly id: string;
  readonly name: string;
  /**
   * Shortest part of the name no other rail unit shares; the grid cell shows
   * it while `name` stays in the accessible name and tooltip.
   */
  readonly shortName?: string;
  readonly side: GameSide | null;
  readonly status: UnitRailStatus;
  /** True when this is the currently-active unit (same as status === 'active'
   *  but explicit for clarity in template expressions). */
  readonly isActive: boolean;
  /** Prone units still act (stand attempt); the token flags the posture. */
  readonly prone?: boolean;
}

export interface PhaseAdvanceControlProps {
  readonly label: string;
  readonly disabled: boolean;
  readonly disabledReason?: string;
  readonly blockerReasons: readonly string[];
  /**
   * Keyboard shortcut that already triggers this command (e.g. `Enter`).
   * Shown as a hint and exposed as `aria-keyshortcuts` only when supplied,
   * so the rail never advertises a key nothing listens for.
   */
  readonly hotkey?: string;
  readonly onAdvance: () => void;
}

/**
 * Props for `TacticalTurnRail`.
 */
export interface TacticalTurnRailProps {
  /** The floating board already owns the phase and action controls. */
  readonly rosterOnly?: boolean;
  /** Projection of the current phase's activation queue. */
  readonly projection: IPhaseQueueProjection;
  /** All game units (for name / unitRef lookup). */
  readonly gameUnits: readonly IGameUnit[];
  /** Current per-unit states (for status derivation). */
  readonly unitStates: Record<string, IUnitGameState>;
  /** Current shell rendering mode. */
  readonly shellMode: ShellMode;
  /** Side controlled by the current player, used for viewer-relative labels. */
  readonly playerSide: GameSide;
  /** Current turn number (displayed in the header). */
  readonly turn: number;
  /** Current phase (displayed in the header). */
  readonly phase: GamePhase;
  readonly stageLabel?: string;
  readonly phaseHelp?: string;
  /** What decides the battle (`battleGoal`). */
  readonly goal?: { readonly label: string; readonly detail: string };
  readonly passControl?: {
    readonly unitName: string;
    readonly disabled: boolean;
    readonly disabledReason?: string;
    readonly onPass: () => void;
  };
  /**
   * True when fog hides the unit from the viewer right now (the map token's
   * rule). Its token then shows turn order only, no live posture or condition.
   */
  readonly isHiddenFromViewer: (unitId: string) => boolean;
  /** Currently selected unit id (drives map highlight — NOT activeUnit). */
  readonly selectedUnitId: string | null;
  /**
   * Called when the player clicks a rail token.
   * Per Wave 7.0 Gate 4: MUST call `setSelectedUnit` only — NEVER
   * `setActiveUnit`.  The caller is responsible for wiring this to the
   * correct store action.
   */
  readonly onUnitSelect: (unitId: string) => void;
  /** Optional drawer toggle for narrow viewports (mobile `record-sheet-drawer`). */
  readonly drawer?: {
    readonly isDrawerOpen: boolean;
    readonly onToggleDrawer: () => void;
  };
  readonly phaseAdvanceControl?: PhaseAdvanceControlProps;
  /** In-battle morale per side; rendered compactly beside the force groups. */
  readonly battleMorale?: Readonly<Record<GameSide, MoraleLevel>>;
  /**
   * Host wrapper for the morale readout, used to mount it in the named
   * `morale-band` ShellSlot while it renders inside the rail.
   */
  readonly wrapMorale?: (morale: ReactNode) => ReactNode;
  readonly className?: string;
}
