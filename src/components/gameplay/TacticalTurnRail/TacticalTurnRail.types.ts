/**
 * TacticalTurnRail prop types.
 *
 * Separated from the component so tests can import them without
 * pulling in React, which keeps the type surface clean.
 */

import type { IPhaseQueueProjection } from '@/hooks/gameplay';
import type {
  GamePhase,
  GameSide,
  MoraleLevel,
  SideRecord,
} from '@/types/gameplay/GameSessionCoreTypes';
import type { IUnitGameState } from '@/types/gameplay/GameSessionStateTypes';
import type { IGameUnit } from '@/types/gameplay/GameSessionUnitTypes';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';
import type { stayOrders } from '@/utils/gameplay/movement';

export type { IPhaseQueueProjection };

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
  /** The computer plays it for its side. */
  readonly playedBy?: 'computer';
  /** Prone units still act (stand attempt); the token flags the posture. */
  readonly prone?: boolean;
}

export interface PhaseAdvanceControlProps {
  /** The other player has the turn. Keep the action unavailable and announce who acts. */
  readonly waiting?: boolean;
  readonly label: string;
  readonly disabled: boolean;
  readonly disabledReason?: string;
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
  /** What decides the battle, and how a mission stands (`shownBattleGoal`). */
  readonly goal?: {
    readonly label: string;
    readonly detail: string;
    readonly standing?: string;
  };
  readonly passControl?: {
    readonly unitName: string;
    readonly disabled: boolean;
    readonly disabledReason?: string;
    /** Whether Hold Position does the same for this unit, or something else. */
    readonly stay: ReturnType<typeof stayOrders>;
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
  /** Only finished rosters may open a known loss for read-only inspection. */
  readonly onInspectDestroyed?: (unitId: string) => void;
  /** Optional drawer toggle for narrow viewports (mobile `record-sheet-drawer`). */
  readonly drawer?: {
    readonly isDrawerOpen: boolean;
    readonly onToggleDrawer: () => void;
  };
  readonly phaseAdvanceControl?: PhaseAdvanceControlProps;
  /** In-battle morale per side; rendered compactly beside the force groups. */
  readonly battleMorale?: Readonly<SideRecord<MoraleLevel>>;
  readonly className?: string;
}
